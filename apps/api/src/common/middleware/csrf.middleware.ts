import { ForbiddenException, UnsupportedMediaTypeException } from '@nestjs/common';
import type { NextFunction, Request, RequestHandler, Response } from 'express';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Rejects state-changing requests that a browser sent from another site.
 *
 * SameSite=Lax cookies alone do not stop every cross-site POST: an HTML form on another site can
 * still sign the victim in to the attacker's account (login CSRF) or clear their cookies. Browsers
 * send `Origin` on every cross-origin POST, so it is compared with this API's own origin and the
 * configured allow-list. `Sec-Fetch-Site` covers the rare browser request that omits `Origin`.
 * Non-browser clients (curl, server-to-server) send neither header and are not affected.
 */
export function originCheck(allowedOrigins: readonly string[]): RequestHandler {
  const allowed = new Set(allowedOrigins);

  return (req: Request, _res: Response, next: NextFunction) => {
    if (SAFE_METHODS.has(req.method)) return next();

    const origin = req.get('origin');
    if (origin !== undefined) {
      const ownOrigin = `${req.protocol}://${req.get('host')}`;
      if (origin === ownOrigin || allowed.has(origin)) return next();
      return next(new ForbiddenException('Cross-site request blocked'));
    }

    if (req.get('sec-fetch-site') === 'cross-site') {
      return next(new ForbiddenException('Cross-site request blocked'));
    }
    next();
  };
}

/**
 * The API only speaks JSON. Refusing other body types (form posts, text/plain) closes the
 * "simple request" path that lets another site POST without a CORS preflight.
 */
export function requireJsonBody(req: Request, _res: Response, next: NextFunction): void {
  // Not `req.is` alone: it treats `Content-Length: 0` (a body-less fetch POST) as having a body.
  const length = req.headers['content-length'];
  const hasBody =
    req.headers['transfer-encoding'] !== undefined || (length !== undefined && Number(length) > 0);
  if (hasBody && !req.is('application/json')) {
    return next(new UnsupportedMediaTypeException('Content-Type must be application/json'));
  }
  next();
}
