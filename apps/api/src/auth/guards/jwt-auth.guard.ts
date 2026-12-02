import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { InjectModel } from '@nestjs/mongoose';
import type { Request } from 'express';
import { isValidObjectId, Model } from 'mongoose';
import { Session } from '../../sessions/session.schema';
import { ACCESS_TOKEN_COOKIE, AccessTokenPayload, AuthenticatedUser } from '../auth.types';

const INVALID_SESSION = 'Invalid or expired session';

/**
 * Protects routes by verifying the access token stored in the httpOnly cookie, and checking that
 * its session still exists and belongs to the token's user, so logout and token-theft revocation take effect immediately instead
 * of when the access token expires.
 */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly jwtService: JwtService,
    @InjectModel(Session.name) private readonly sessionModel: Model<Session>,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<Request & { user?: AuthenticatedUser }>();
    const token: unknown = request.cookies?.[ACCESS_TOKEN_COOKIE];
    if (typeof token !== 'string' || !token) {
      throw new UnauthorizedException('Authentication required');
    }

    let payload: AccessTokenPayload;
    try {
      payload = await this.jwtService.verifyAsync<AccessTokenPayload>(token);
    } catch {
      throw new UnauthorizedException(INVALID_SESSION);
    }

    if (!isValidObjectId(payload.sid) || !(await this.sessionBelongsTo(payload.sid, payload.sub))) {
      throw new UnauthorizedException(INVALID_SESSION);
    }

    request.user = { userId: payload.sub, sessionId: payload.sid };
    return true;
  }

  /**
   * The session must be live AND belong to the token's user: a token is never trusted to pair a
   * user id with someone else's session.
   */
  private async sessionBelongsTo(sessionId: string, userId: string): Promise<boolean> {
    const session = await this.sessionModel
      .findOne({ _id: sessionId, expiresAt: { $gt: new Date() } })
      .select('userId')
      .lean()
      .exec();
    return session !== null && session.userId.toString() === userId;
  }
}
