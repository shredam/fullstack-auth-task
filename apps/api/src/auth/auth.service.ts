import type { PublicUser, SignInInput, SignUpInput } from '@app/shared';
import {
  BadRequestException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { InjectModel } from '@nestjs/mongoose';
import * as argon2 from 'argon2';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { isValidObjectId, Model } from 'mongoose';
import { AuditService } from '../audit/audit.service';
import { AppConfigService } from '../config/app-config.service';
import { Session, SessionDocument } from '../sessions/session.schema';
import { UserDocument } from '../users/schemas/user.schema';
import { UsersService } from '../users/users.service';
import { AccessTokenPayload, IssuedTokens } from './auth.types';
import { BreachedPasswordService } from './breached-password.service';
import { SigninLockoutService } from './signin-lockout.service';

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
const BREACHED_PASSWORD =
  'This password has appeared in a data breach. Please choose a different one.';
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
    private readonly audit: AuditService,
    private readonly lockout: SigninLockoutService,
    private readonly breachedPasswords: BreachedPasswordService,
    @InjectModel(Session.name) private readonly sessionModel: Model<Session>,
  ) {}

  async signUp(input: SignUpInput, meta: ClientMeta): Promise<AuthResult> {
    if (await this.breachedPasswords.isBreached(input.password)) {
      throw new BadRequestException({
        message: 'Validation failed',
        errors: { password: [BREACHED_PASSWORD] },
      });
    }

    const passwordHash = await argon2.hash(input.password, { type: argon2.argon2id });
    const user = await this.usersService.create({
      email: input.email,
      name: input.name,
      passwordHash,
    });
    this.logger.log({ userId: user.id }, 'User signed up');
    const result = await this.startSession(user, meta);
    await this.audit.record({ type: 'user.signed_up', userId: user.id as string, ...meta });
    return result;
  }

  async signIn(input: SignInInput, meta: ClientMeta): Promise<AuthResult> {
    const lockedFor = await this.lockout.lockedFor(input.email);
    if (lockedFor > 0) {
      await this.audit.record({ type: 'signin.locked', email: input.email, ...meta });
      const minutes = Math.ceil(lockedFor / 60);
      throw new HttpException(
        `Too many failed sign-in attempts for this account. Try again in ${minutes} minute${minutes === 1 ? '' : 's'}.`,
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const user = await this.usersService.findByEmailWithPassword(input.email);
    const passwordValid = user
      ? await argon2.verify(user.passwordHash, input.password)
      : await argon2.verify(await this.getDummyHash(), input.password).catch(() => false);

    if (!user || !passwordValid) {
      await this.lockout.recordFailure(input.email);
      this.logger.warn({ userId: user?.id }, 'Failed sign-in attempt');
      await this.audit.record({
        type: 'signin.failed',
        userId: user?.id as string | undefined,
        email: input.email,
        ...meta,
      });
      throw new UnauthorizedException(INVALID_CREDENTIALS);
    }

    await this.lockout.clear(input.email);
    this.logger.log({ userId: user.id }, 'User signed in');
    const result = await this.startSession(user, meta);
    await this.audit.record({ type: 'signin.succeeded', userId: user.id as string, ...meta });
    return result;
  }

  /**
   * Rotates the refresh token.
   *
   * - The rotation is an atomic compare-and-swap on the stored hash, so two concurrent requests
   *   can never both rotate the same token.
   * - A request that presents the token rotated out moments ago (a second tab refreshing at the
   *   same time) gets a new access token only: the browser shares cookies, so it already holds
   *   the newer refresh token.
   * - Any other old token is treated as theft and the whole session is revoked.
   */
  async refresh(rawRefreshToken: string | undefined, meta: ClientMeta): Promise<IssuedTokens> {
    const parsed = this.parseRefreshToken(rawRefreshToken);
    if (!parsed) throw new UnauthorizedException(INVALID_SESSION);

    let session = await this.findActiveSession(parsed.sessionId);

    if (this.hashMatches(parsed.secret, session.tokenHash)) {
      const rotated = await this.rotate(session, meta);
      if (rotated) return rotated;
      // Another request rotated this token between our read and our write.
      session = await this.findActiveSession(parsed.sessionId);
    }

    if (this.isWithinReuseGrace(session, parsed.secret)) {
      return { accessToken: await this.signAccessToken(session.userId.toString(), session.id) };
    }

    await session.deleteOne();
    this.logger.warn(
      { userId: session.userId.toString(), sessionId: session.id },
      'Refresh token reuse detected, session revoked',
    );
    await this.audit.record({
      type: 'session.reuse_detected',
      userId: session.userId.toString(),
      sessionId: session.id as string,
      ...meta,
    });
    throw new UnauthorizedException(INVALID_SESSION);
  }

  async logout(rawRefreshToken: string | undefined, meta: ClientMeta): Promise<void> {
    const parsed = this.parseRefreshToken(rawRefreshToken);
    if (!parsed) return;

    const session = await this.sessionModel.findById(parsed.sessionId).exec();
    if (!session) return;

    const ownsSession =
      this.hashMatches(parsed.secret, session.tokenHash) ||
      this.isWithinReuseGrace(session, parsed.secret);
    if (!ownsSession) return;

    await session.deleteOne();
    await this.audit.record({
      type: 'session.logged_out',
      userId: session.userId.toString(),
      sessionId: session.id as string,
      ...meta,
    });
  }

  private async startSession(user: UserDocument, meta: ClientMeta): Promise<AuthResult> {
    const secret = this.generateSecret();
    const absoluteExpiresAt = new Date(
      Date.now() + this.config.get('SESSION_MAX_LIFETIME_DAYS') * DAY_MS,
    );
    const expiresAt = this.slidingExpiry(absoluteExpiresAt);
    const session = await this.sessionModel.create({
      userId: user._id,
      tokenHash: this.hash(secret),
      expiresAt,
      absoluteExpiresAt,
      userAgent: meta.userAgent,
      ip: meta.ip,
    });

    return {
      user: this.usersService.toPublic(user),
      tokens: await this.buildTokens(user.id as string, session.id as string, secret, expiresAt),
    };
  }

  /** Returns the new tokens, or null when a concurrent request already rotated this token. */
  private async rotate(session: SessionDocument, meta: ClientMeta): Promise<IssuedTokens | null> {
    const secret = this.generateSecret();
    const absoluteExpiresAt =
      session.absoluteExpiresAt ??
      new Date(session.createdAt.getTime() + this.config.get('SESSION_MAX_LIFETIME_DAYS') * DAY_MS);
    const expiresAt = this.slidingExpiry(absoluteExpiresAt);

    const updated = await this.sessionModel
      .findOneAndUpdate(
        // Matching on the hash we read makes this a compare-and-swap.
        { _id: session._id, tokenHash: session.tokenHash },
        {
          $set: {
            tokenHash: this.hash(secret),
            previousTokenHash: session.tokenHash,
            rotatedAt: new Date(),
            expiresAt,
            absoluteExpiresAt,
            userAgent: meta.userAgent,
            ip: meta.ip,
          },
        },
        { new: true },
      )
      .exec();
    if (!updated) return null;

    return this.buildTokens(session.userId.toString(), session.id as string, secret, expiresAt);
  }

  private async findActiveSession(sessionId: string): Promise<SessionDocument> {
    const session = await this.sessionModel.findById(sessionId).exec();
    if (!session || session.expiresAt.getTime() <= Date.now()) {
      throw new UnauthorizedException(INVALID_SESSION);
    }
    return session;
  }

  private isWithinReuseGrace(session: SessionDocument, secret: string): boolean {
    const graceMs = this.config.get('REFRESH_TOKEN_REUSE_GRACE_SECONDS') * 1000;
    return (
      !!session.previousTokenHash &&
      !!session.rotatedAt &&
      Date.now() - session.rotatedAt.getTime() <= graceMs &&
      this.hashMatches(secret, session.previousTokenHash)
    );
  }

  private async buildTokens(
    userId: string,
    sessionId: string,
    secret: string,
    refreshTokenExpiresAt: Date,
  ): Promise<IssuedTokens> {
    return {
      accessToken: await this.signAccessToken(userId, sessionId),
      // Opaque token: "<sessionId>.<random secret>". Only a hash of the secret is stored.
      refresh: { token: `${sessionId}.${secret}`, expiresAt: refreshTokenExpiresAt },
    };
  }

  private signAccessToken(userId: string, sessionId: string): Promise<string> {
    const payload: AccessTokenPayload = { sub: userId, sid: sessionId };
    return this.jwtService.signAsync(payload);
  }

  private parseRefreshToken(token: string | undefined) {
    if (!token) return null;
    const [sessionId, secret, ...rest] = token.split('.');
    if (rest.length || !secret || !isValidObjectId(sessionId)) return null;
    return { sessionId, secret };
  }

  /** Now + refresh TTL, capped at the session's absolute expiry. */
  private slidingExpiry(absoluteExpiresAt: Date): Date {
    const sliding = Date.now() + this.config.get('REFRESH_TOKEN_TTL_DAYS') * DAY_MS;
    return new Date(Math.min(sliding, absoluteExpiresAt.getTime()));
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
