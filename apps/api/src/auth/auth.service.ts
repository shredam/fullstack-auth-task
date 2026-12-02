import type { PublicUser, SignInInput, SignUpInput } from '@app/shared';
import { Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { InjectModel } from '@nestjs/mongoose';
import * as argon2 from 'argon2';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { isValidObjectId, Model } from 'mongoose';
import { AppConfigService } from '../config/app-config.service';
import { UserDocument } from '../users/schemas/user.schema';
import { UsersService } from '../users/users.service';
import { AccessTokenPayload, IssuedTokens } from './auth.types';
import { Session } from './schemas/session.schema';

export interface ClientMeta {
  userAgent?: string;
  ip?: string;
}

export interface AuthResult {
  user: PublicUser;
  tokens: IssuedTokens;
}

const INVALID_CREDENTIALS = 'Invalid email or password';
const INVALID_SESSION = 'Invalid or expired session';
const DAY_MS = 24 * 60 * 60 * 1000;

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);
  /** Used to spend the same time verifying when the email is unknown (prevents user enumeration). */
  private dummyHash?: Promise<string>;

  constructor(
    private readonly usersService: UsersService,
    private readonly jwtService: JwtService,
    private readonly config: AppConfigService,
    @InjectModel(Session.name) private readonly sessionModel: Model<Session>,
  ) {}

  async signUp(input: SignUpInput, meta: ClientMeta): Promise<AuthResult> {
    const passwordHash = await argon2.hash(input.password, { type: argon2.argon2id });
    const user = await this.usersService.create({
      email: input.email,
      name: input.name,
      passwordHash,
    });
    this.logger.log({ userId: user.id }, 'User signed up');
    return this.startSession(user, meta);
  }

  async signIn(input: SignInInput, meta: ClientMeta): Promise<AuthResult> {
    const user = await this.usersService.findByEmailWithPassword(input.email);

    if (!user) {
      await argon2.verify(await this.getDummyHash(), input.password).catch(() => false);
      throw new UnauthorizedException(INVALID_CREDENTIALS);
    }

    const passwordValid = await argon2.verify(user.passwordHash, input.password);
    if (!passwordValid) {
      this.logger.warn({ userId: user.id }, 'Failed sign-in attempt');
      throw new UnauthorizedException(INVALID_CREDENTIALS);
    }

    this.logger.log({ userId: user.id }, 'User signed in');
    return this.startSession(user, meta);
  }

  /**
   * Rotates the refresh token. If a token that was already rotated is presented again
   * (a sign of theft), the whole session is revoked.
   */
  async refresh(rawRefreshToken: string | undefined, meta: ClientMeta): Promise<IssuedTokens> {
    const parsed = this.parseRefreshToken(rawRefreshToken);
    if (!parsed) throw new UnauthorizedException(INVALID_SESSION);

    const session = await this.sessionModel.findById(parsed.sessionId).exec();
    if (!session || session.expiresAt.getTime() <= Date.now()) {
      throw new UnauthorizedException(INVALID_SESSION);
    }

    if (!this.hashMatches(parsed.secret, session.tokenHash)) {
      await session.deleteOne();
      this.logger.warn(
        { userId: session.userId.toString(), sessionId: session.id },
        'Refresh token reuse detected, session revoked',
      );
      throw new UnauthorizedException(INVALID_SESSION);
    }

    const secret = this.generateSecret();
    session.tokenHash = this.hash(secret);
    session.expiresAt = this.refreshExpiry();
    session.userAgent = meta.userAgent;
    session.ip = meta.ip;
    await session.save();

    return this.buildTokens(
      session.userId.toString(),
      session.id as string,
      secret,
      session.expiresAt,
    );
  }

  async logout(rawRefreshToken: string | undefined): Promise<void> {
    const parsed = this.parseRefreshToken(rawRefreshToken);
    if (!parsed) return;

    const session = await this.sessionModel.findById(parsed.sessionId).exec();
    if (session && this.hashMatches(parsed.secret, session.tokenHash)) {
      await session.deleteOne();
    }
  }

  private async startSession(user: UserDocument, meta: ClientMeta): Promise<AuthResult> {
    const secret = this.generateSecret();
    const expiresAt = this.refreshExpiry();
    const session = await this.sessionModel.create({
      userId: user._id,
      tokenHash: this.hash(secret),
      expiresAt,
      userAgent: meta.userAgent,
      ip: meta.ip,
    });

    return {
      user: this.usersService.toPublic(user),
      tokens: await this.buildTokens(user.id as string, session.id as string, secret, expiresAt),
    };
  }

  private async buildTokens(
    userId: string,
    sessionId: string,
    secret: string,
    refreshTokenExpiresAt: Date,
  ): Promise<IssuedTokens> {
    const payload: AccessTokenPayload = { sub: userId, sid: sessionId };
    return {
      accessToken: await this.jwtService.signAsync(payload),
      // Opaque token: "<sessionId>.<random secret>". Only a hash of the secret is stored.
      refreshToken: `${sessionId}.${secret}`,
      refreshTokenExpiresAt,
    };
  }

  private parseRefreshToken(token: string | undefined) {
    if (!token) return null;
    const [sessionId, secret, ...rest] = token.split('.');
    if (rest.length || !secret || !isValidObjectId(sessionId)) return null;
    return { sessionId, secret };
  }

  private refreshExpiry(): Date {
    return new Date(Date.now() + this.config.get('REFRESH_TOKEN_TTL_DAYS') * DAY_MS);
  }

  private generateSecret(): string {
    return randomBytes(32).toString('base64url');
  }

  private hash(value: string): string {
    return createHash('sha256').update(value).digest('hex');
  }

  private hashMatches(secret: string, expectedHash: string): boolean {
    const actual = Buffer.from(this.hash(secret), 'hex');
    const expected = Buffer.from(expectedHash, 'hex');
    return actual.length === expected.length && timingSafeEqual(actual, expected);
  }

  private getDummyHash(): Promise<string> {
    this.dummyHash ??= argon2.hash(randomBytes(16).toString('hex'), { type: argon2.argon2id });
    return this.dummyHash;
  }
}
