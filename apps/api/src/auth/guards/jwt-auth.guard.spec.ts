import { ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Model, Types } from 'mongoose';
import { Session } from '../../sessions/session.schema';
import { JwtAuthGuard } from './jwt-auth.guard';

describe('JwtAuthGuard', () => {
  const sid = new Types.ObjectId().toString();
  const jwtService = { verifyAsync: jest.fn() };
  const userId = new Types.ObjectId();
  const sessionModel = { findOne: jest.fn() };
  const guard = new JwtAuthGuard(
    jwtService as unknown as JwtService,
    sessionModel as unknown as Model<Session>,
  );

  const contextFor = (request: Record<string, unknown>) =>
    ({
      switchToHttp: () => ({ getRequest: () => request }),
    }) as unknown as ExecutionContext;
  /** findOne(...).select(...).lean().exec() resolving to the session (or null). */
  const sessionFound = (session: { userId: Types.ObjectId } | null) => {
    const query = {
      select: jest.fn().mockReturnThis(),
      lean: jest.fn().mockReturnThis(),
      exec: jest.fn().mockResolvedValue(session),
    };
    sessionModel.findOne.mockReturnValue(query);
    return query;
  };

  beforeEach(() => jest.clearAllMocks());

  it('rejects a request without an access token cookie', async () => {
    await expect(guard.canActivate(contextFor({ cookies: {} }))).rejects.toThrow(
      new UnauthorizedException('Authentication required'),
    );
    expect(jwtService.verifyAsync).not.toHaveBeenCalled();
  });

  it('rejects an invalid or expired token', async () => {
    jwtService.verifyAsync.mockRejectedValue(new Error('jwt expired'));
    await expect(
      guard.canActivate(contextFor({ cookies: { access_token: 'bad' } })),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('rejects a valid token whose session was revoked (logout, reuse detection)', async () => {
    jwtService.verifyAsync.mockResolvedValue({ sub: userId.toString(), sid });
    sessionFound(null);

    await expect(
      guard.canActivate(contextFor({ cookies: { access_token: 'valid' } })),
    ).rejects.toThrow(new UnauthorizedException('Invalid or expired session'));

    const [filter] = sessionModel.findOne.mock.calls[0];
    expect(filter._id).toBe(sid);
    expect(filter.expiresAt.$gt).toBeInstanceOf(Date);
  });

  it('rejects a token with a malformed session id without querying', async () => {
    jwtService.verifyAsync.mockResolvedValue({ sub: 'user-1', sid: 'not-an-id' });
    await expect(
      guard.canActivate(contextFor({ cookies: { access_token: 'valid' } })),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(sessionModel.findOne).not.toHaveBeenCalled();
  });

  it('rejects a token whose user does not own the session (forged sub)', async () => {
    jwtService.verifyAsync.mockResolvedValue({ sub: new Types.ObjectId().toString(), sid });
    sessionFound({ userId });

    await expect(
      guard.canActivate(contextFor({ cookies: { access_token: 'valid' } })),
    ).rejects.toThrow(new UnauthorizedException('Invalid or expired session'));
  });

  it('attaches the user for a valid token with an active session it owns', async () => {
    jwtService.verifyAsync.mockResolvedValue({ sub: userId.toString(), sid });
    const query = sessionFound({ userId });
    const request: Record<string, unknown> = { cookies: { access_token: 'valid' } };

    await expect(guard.canActivate(contextFor(request))).resolves.toBe(true);
    expect(request.user).toEqual({ userId: userId.toString(), sessionId: sid });
    expect(query.select).toHaveBeenCalledWith('userId');
  });
});
