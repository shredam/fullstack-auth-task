import { Injectable } from '@nestjs/common';
import type { CookieOptions, Response } from 'express';
import { AppConfigService } from '../config/app-config.service';
import {
  ACCESS_TOKEN_COOKIE,
  IssuedTokens,
  REFRESH_TOKEN_COOKIE,
  REFRESH_TOKEN_COOKIE_PATH,
} from './auth.types';

/**
 * Tokens live only in httpOnly cookies, so they are not readable by JavaScript (XSS).
 * SameSite=Lax plus a strict CORS allow-list protects the state-changing endpoints from CSRF.
 */
@Injectable()
export class AuthCookiesService {
  constructor(private readonly config: AppConfigService) {}

  set(res: Response, tokens: IssuedTokens): void {
    res.cookie(ACCESS_TOKEN_COOKIE, tokens.accessToken, {
      ...this.baseOptions(),
      path: '/',
      maxAge: this.config.get('JWT_ACCESS_TTL_SECONDS') * 1000,
    });
    // Left untouched when only the access token was re-issued (the browser has the newer one).
    if (!tokens.refresh) return;
    res.cookie(REFRESH_TOKEN_COOKIE, tokens.refresh.token, {
      ...this.baseOptions(),
      path: REFRESH_TOKEN_COOKIE_PATH,
      expires: tokens.refresh.expiresAt,
    });
  }

  clear(res: Response): void {
    res.clearCookie(ACCESS_TOKEN_COOKIE, { ...this.baseOptions(), path: '/' });
    res.clearCookie(REFRESH_TOKEN_COOKIE, {
      ...this.baseOptions(),
      path: REFRESH_TOKEN_COOKIE_PATH,
    });
  }

  private baseOptions(): CookieOptions {
    return {
      httpOnly: true,
      secure: this.config.get('COOKIE_SECURE'),
      sameSite: 'lax',
    };
  }
}
