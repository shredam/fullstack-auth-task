import { ConflictException, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { getModelToken } from '@nestjs/mongoose';
import { Test } from '@nestjs/testing';
import * as argon2 from 'argon2';
import { createHash } from 'node:crypto';
import { Types } from 'mongoose';
import { AppConfigService } from '../config/app-config.service';
import { Session } from '../sessions/session.schema';
import { UsersService } from '../users/users.service';
import { AuthService } from './auth.service';

const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');
const DAY_MS = 24 * 60 * 60 * 1000;

const CONFIG: Record<string, number> = {
  REFRESH_TOKEN_TTL_DAYS: 7,
  SESSION_MAX_LIFETIME_DAYS: 30,
  REFRESH_TOKEN_REUSE_GRACE_SECONDS: 30,
};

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
  const sessionModel = { create: jest.fn(), findById: jest.fn(), findOneAndUpdate: jest.fn() };
  const jwtService = { signAsync: jest.fn().mockResolvedValue('access.jwt.token') };
  const config = { get: jest.fn((key: string) => CONFIG[key]) };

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
      expect(result.tokens.refresh!.token.startsWith(`${sessionId.toString()}.`)).toBe(true);

      const stored = sessionModel.create.mock.calls[0][0];
      const secret = result.tokens.refresh!.token.split('.')[1];
      expect(stored.tokenHash).toBe(sha256(secret));
    });

    it('gives the session a sliding expiry and a later absolute expiry', async () => {
      usersService.create.mockResolvedValue(userDoc);
      const before = Date.now();

      await service.signUp(
        { email: 'jane@example.com', name: 'Jane', password: 'Secr3t!pass' },
        {},
      );

      const { expiresAt, absoluteExpiresAt } = sessionModel.create.mock.calls[0][0];
      expect(expiresAt.getTime()).toBeGreaterThanOrEqual(before + 7 * DAY_MS);
      expect(expiresAt.getTime()).toBeLessThan(before + 8 * DAY_MS);
      expect(absoluteExpiresAt.getTime()).toBeGreaterThanOrEqual(before + 30 * DAY_MS);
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
    const current = 'current-secret';
    const previous = 'previous-secret';
    const token = (secret: string) => `${sessionId.toString()}.${secret}`;

    const makeSession = (overrides: Record<string, unknown> = {}) => ({
      _id: sessionId,
      id: sessionId.toString(),
      userId,
      tokenHash: sha256(current),
      previousTokenHash: undefined as string | undefined,
      rotatedAt: undefined as Date | undefined,
      expiresAt: new Date(Date.now() + DAY_MS),
      absoluteExpiresAt: new Date(Date.now() + 20 * DAY_MS),
      createdAt: new Date(Date.now() - DAY_MS),
      deleteOne: jest.fn(),
      ...overrides,
    });
    const findReturning = (...sessions: unknown[]) => {
      for (const session of sessions) {
        sessionModel.findById.mockReturnValueOnce({ exec: jest.fn().mockResolvedValue(session) });
      }
    };
    const casReturning = (doc: unknown) =>
      sessionModel.findOneAndUpdate.mockReturnValue({ exec: jest.fn().mockResolvedValue(doc) });
    const lastCasUpdate = () => sessionModel.findOneAndUpdate.mock.calls[0][1].$set;

    it('rotates the token with a compare-and-swap on the current hash', async () => {
      const session = makeSession();
      findReturning(session);
      casReturning({ ...session });

      const tokens = await service.refresh(token(current), {});

      const [filter] = sessionModel.findOneAndUpdate.mock.calls[0];
      expect(filter).toEqual({ _id: sessionId, tokenHash: sha256(current) });
      expect(lastCasUpdate().previousTokenHash).toBe(sha256(current));
      expect(lastCasUpdate().tokenHash).toBe(sha256(tokens.refresh!.token.split('.')[1]));
      expect(lastCasUpdate().rotatedAt).toBeInstanceOf(Date);
      expect(tokens.refresh!.token).not.toBe(token(current));
    });

    it('never extends the session past its absolute expiry', async () => {
      const absoluteExpiresAt = new Date(Date.now() + 2 * DAY_MS);
      const session = makeSession({ absoluteExpiresAt });
      findReturning(session);
      casReturning({ ...session });

      const tokens = await service.refresh(token(current), {});

      expect(lastCasUpdate().expiresAt).toEqual(absoluteExpiresAt);
      expect(tokens.refresh!.expiresAt).toEqual(absoluteExpiresAt);
    });

    it('derives the absolute expiry from createdAt for sessions created before it existed', async () => {
      const createdAt = new Date(Date.now() - 28 * DAY_MS);
      const session = makeSession({ absoluteExpiresAt: undefined, createdAt });
      findReturning(session);
      casReturning({ ...session });

      await service.refresh(token(current), {});

      expect(lastCasUpdate().expiresAt).toEqual(new Date(createdAt.getTime() + 30 * DAY_MS));
    });

    it('issues an access token only when it loses the rotation race to a concurrent request', async () => {
      const session = makeSession();
      const afterOtherRequest = makeSession({
        tokenHash: sha256('rotated-by-other-tab'),
        previousTokenHash: sha256(current),
        rotatedAt: new Date(),
      });
      findReturning(session, afterOtherRequest);
      casReturning(null);

      const tokens = await service.refresh(token(current), {});

      expect(tokens).toEqual({ accessToken: 'access.jwt.token' });
      expect(afterOtherRequest.deleteOne).not.toHaveBeenCalled();
    });

    it('accepts the just-rotated token inside the grace window without rotating again', async () => {
      const session = makeSession({
        previousTokenHash: sha256(previous),
        rotatedAt: new Date(Date.now() - 5_000),
      });
      findReturning(session);

      const tokens = await service.refresh(token(previous), {});

      expect(tokens.refresh).toBeUndefined();
      expect(tokens.accessToken).toBe('access.jwt.token');
      expect(sessionModel.findOneAndUpdate).not.toHaveBeenCalled();
      expect(session.deleteOne).not.toHaveBeenCalled();
    });

    it('revokes the session when the previous token is replayed after the grace window', async () => {
      const session = makeSession({
        previousTokenHash: sha256(previous),
        rotatedAt: new Date(Date.now() - 31_000),
      });
      findReturning(session);

      await expect(service.refresh(token(previous), {})).rejects.toBeInstanceOf(
        UnauthorizedException,
      );
      expect(session.deleteOne).toHaveBeenCalled();
    });

    it('revokes the session when an unknown (older) token is reused', async () => {
      const session = makeSession({
        previousTokenHash: sha256(previous),
        rotatedAt: new Date(),
      });
      findReturning(session);

      await expect(service.refresh(token('stale-secret'), {})).rejects.toBeInstanceOf(
        UnauthorizedException,
      );
      expect(session.deleteOne).toHaveBeenCalled();
    });

    it.each([undefined, '', 'garbage', 'not-an-id.secret', 'a.b.c'])(
      'rejects malformed token %p without hitting the database',
      async (raw) => {
        await expect(service.refresh(raw, {})).rejects.toBeInstanceOf(UnauthorizedException);
        expect(sessionModel.findById).not.toHaveBeenCalled();
      },
    );

    it.each([
      ['expired', makeSession({ expiresAt: new Date(Date.now() - 1) })],
      ['missing', null],
    ])('rejects %s sessions', async (_case, session) => {
      findReturning(session);
      await expect(service.refresh(token(current), {})).rejects.toBeInstanceOf(
        UnauthorizedException,
      );
      expect(sessionModel.findOneAndUpdate).not.toHaveBeenCalled();
    });
  });

  describe('logout', () => {
    const secret = 'current-secret';
    const makeSession = (overrides: Record<string, unknown> = {}) => ({
      tokenHash: sha256(secret),
      deleteOne: jest.fn(),
      ...overrides,
    });
    const findReturning = (session: unknown) =>
      sessionModel.findById.mockReturnValue({ exec: jest.fn().mockResolvedValue(session) });

    it('deletes the session for the current token', async () => {
      const session = makeSession();
      findReturning(session);
      await service.logout(`${sessionId.toString()}.${secret}`);
      expect(session.deleteOne).toHaveBeenCalled();
    });

    it('deletes the session for a token rotated moments ago', async () => {
      const session = makeSession({
        tokenHash: sha256('newer'),
        previousTokenHash: sha256(secret),
        rotatedAt: new Date(),
      });
      findReturning(session);
      await service.logout(`${sessionId.toString()}.${secret}`);
      expect(session.deleteOne).toHaveBeenCalled();
    });

    it('ignores a token that does not own the session', async () => {
      const session = makeSession();
      findReturning(session);
      await service.logout(`${sessionId.toString()}.someone-else`);
      expect(session.deleteOne).not.toHaveBeenCalled();
    });

    it('ignores malformed tokens', async () => {
      await service.logout('garbage');
      expect(sessionModel.findById).not.toHaveBeenCalled();
    });
  });
});
