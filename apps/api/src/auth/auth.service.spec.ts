import { ConflictException, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { getModelToken } from '@nestjs/mongoose';
import { Test } from '@nestjs/testing';
import * as argon2 from 'argon2';
import { createHash } from 'node:crypto';
import { Types } from 'mongoose';
import { AppConfigService } from '../config/app-config.service';
import { UsersService } from '../users/users.service';
import { AuthService } from './auth.service';
import { Session } from './schemas/session.schema';

const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');

describe('AuthService', () => {
  let service: AuthService;
  const userId = new Types.ObjectId();
  const sessionId = new Types.ObjectId();

  const userDoc = {
    _id: userId,
    id: userId.toString(),
    email: 'jane@example.com',
    name: 'Jane',
    passwordHash: '',
    createdAt: new Date(),
  };

  const usersService = {
    create: jest.fn(),
    findByEmailWithPassword: jest.fn(),
    toPublic: jest.fn((u: typeof userDoc) => ({ id: u.id, email: u.email, name: u.name })),
  };
  const sessionModel = { create: jest.fn(), findById: jest.fn() };
  const jwtService = { signAsync: jest.fn().mockResolvedValue('access.jwt.token') };
  const config = { get: jest.fn().mockReturnValue(7) };

  beforeAll(async () => {
    userDoc.passwordHash = await argon2.hash('Secr3t!pass');
  });

  beforeEach(async () => {
    jest.clearAllMocks();
    sessionModel.create.mockResolvedValue({ id: sessionId.toString() });

    const moduleRef = await Test.createTestingModule({
      providers: [
        AuthService,
        { provide: UsersService, useValue: usersService },
        { provide: JwtService, useValue: jwtService },
        { provide: AppConfigService, useValue: config },
        { provide: getModelToken(Session.name), useValue: sessionModel },
      ],
    }).compile();

    service = moduleRef.get(AuthService);
  });

  describe('signUp', () => {
    it('stores an argon2id hash (never the plain password) and starts a session', async () => {
      usersService.create.mockResolvedValue(userDoc);

      const result = await service.signUp(
        { email: 'jane@example.com', name: 'Jane', password: 'Secr3t!pass' },
        {},
      );

      const { passwordHash } = usersService.create.mock.calls[0][0];
      expect(passwordHash).toMatch(/^\$argon2id\$/);
      expect(await argon2.verify(passwordHash, 'Secr3t!pass')).toBe(true);
      expect(result.tokens.accessToken).toBe('access.jwt.token');
      expect(result.tokens.refreshToken.startsWith(`${sessionId.toString()}.`)).toBe(true);

      const storedHash = sessionModel.create.mock.calls[0][0].tokenHash;
      const secret = result.tokens.refreshToken.split('.')[1];
      expect(storedHash).toBe(sha256(secret));
    });

    it('propagates duplicate-email conflicts', async () => {
      usersService.create.mockRejectedValue(new ConflictException());
      await expect(
        service.signUp({ email: 'jane@example.com', name: 'Jane', password: 'Secr3t!pass' }, {}),
      ).rejects.toBeInstanceOf(ConflictException);
    });
  });

  describe('signIn', () => {
    it('returns the user for valid credentials', async () => {
      usersService.findByEmailWithPassword.mockResolvedValue(userDoc);
      const result = await service.signIn({ email: userDoc.email, password: 'Secr3t!pass' }, {});
      expect(result.user.email).toBe(userDoc.email);
    });

    it.each([
      ['unknown email', null],
      ['wrong password', 'wrong'],
    ])('rejects %s with the same generic message', async (_case, variant) => {
      usersService.findByEmailWithPassword.mockResolvedValue(variant === null ? null : userDoc);
      await expect(
        service.signIn({ email: userDoc.email, password: 'Wr0ng!pass' }, {}),
      ).rejects.toThrow(new UnauthorizedException('Invalid email or password'));
      expect(sessionModel.create).not.toHaveBeenCalled();
    });
  });

  describe('refresh', () => {
    const secret = 'current-secret';
    const makeSession = () => ({
      id: sessionId.toString(),
      userId,
      tokenHash: sha256(secret),
      expiresAt: new Date(Date.now() + 60_000),
      save: jest.fn(),
      deleteOne: jest.fn(),
    });
    const findReturning = (session: unknown) =>
      sessionModel.findById.mockReturnValue({ exec: jest.fn().mockResolvedValue(session) });

    it('rotates the refresh token', async () => {
      const session = makeSession();
      findReturning(session);

      const tokens = await service.refresh(`${sessionId.toString()}.${secret}`, {});

      expect(session.save).toHaveBeenCalled();
      expect(session.tokenHash).not.toBe(sha256(secret));
      expect(tokens.refreshToken).not.toBe(`${sessionId.toString()}.${secret}`);
    });

    it('revokes the session when an old (rotated) token is reused', async () => {
      const session = makeSession();
      findReturning(session);

      await expect(
        service.refresh(`${sessionId.toString()}.stale-secret`, {}),
      ).rejects.toBeInstanceOf(UnauthorizedException);
      expect(session.deleteOne).toHaveBeenCalled();
    });

    it.each([undefined, '', 'garbage', 'not-an-id.secret', 'a.b.c'])(
      'rejects malformed token %p without hitting the database',
      async (token) => {
        await expect(service.refresh(token, {})).rejects.toBeInstanceOf(UnauthorizedException);
        expect(sessionModel.findById).not.toHaveBeenCalled();
      },
    );

    it('rejects expired sessions', async () => {
      findReturning({ ...makeSession(), expiresAt: new Date(Date.now() - 1) });
      await expect(service.refresh(`${sessionId.toString()}.${secret}`, {})).rejects.toBeInstanceOf(
        UnauthorizedException,
      );
    });
  });
});
