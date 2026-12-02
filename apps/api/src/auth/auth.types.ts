export const ACCESS_TOKEN_COOKIE = 'access_token';
export const REFRESH_TOKEN_COOKIE = 'refresh_token';
/** Refresh cookie is only sent to auth endpoints, never to the rest of the API. */
export const REFRESH_TOKEN_COOKIE_PATH = '/api/auth';

export interface AccessTokenPayload {
  sub: string;
  sid: string;
}

/** Attached to the request by JwtAuthGuard. */
export interface AuthenticatedUser {
  userId: string;
  sessionId: string;
}

export interface IssuedTokens {
  accessToken: string;
  /**
   * The new refresh token. Absent when only the access token was re-issued: a concurrent refresh
   * inside the reuse grace window, where the browser already holds the newer refresh cookie.
   */
  refresh?: { token: string; expiresAt: Date };
}
