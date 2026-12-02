import * as Sentry from '@sentry/node';
import type { Breadcrumb, ErrorEvent } from '@sentry/node';

/** Headers that carry credentials or session tokens. Never sent to Sentry. */
const SENSITIVE_HEADERS = new Set(['cookie', 'set-cookie', 'authorization', 'x-api-key']);

/**
 * Error tracking. Called by instrument.ts before Nest and Express are loaded, so the SDK can hook
 * into them. Does nothing unless SENTRY_DSN is set. Returns whether Sentry was started.
 *
 * Reads process.env directly: it runs before the validated config exists. The same variables are
 * validated by env.schema.ts right after, so a malformed DSN still stops the app at startup.
 */
export function initSentry(env: NodeJS.ProcessEnv = process.env): boolean {
  const dsn = env.SENTRY_DSN?.trim();
  if (!dsn) return false;

  Sentry.init({
    dsn,
    environment: env.SENTRY_ENVIRONMENT || env.NODE_ENV || 'development',
    release: env.SENTRY_RELEASE || undefined,
    // Errors only: no performance tracing (no traces sample rate).
    // The SDK collects bodies, cookies and more by default: an auth API must send none of it.
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpHeaders: { request: { deny: [...SENSITIVE_HEADERS] }, response: false },
      httpBodies: [],
      urlQueryParams: false,
      databaseQueryData: false,
    },
    beforeSend: scrubEvent,
    beforeBreadcrumb: scrubBreadcrumb,
  });
  return true;
}

/**
 * Last line of defence before an event leaves the server: request bodies (passwords), cookies,
 * credentials headers and query strings are removed, whatever the SDK collected.
 */
export function scrubEvent(event: ErrorEvent): ErrorEvent {
  const request = event.request;
  if (request) {
    delete request.data;
    delete request.cookies;
    delete request.query_string;
    if (request.url) request.url = request.url.split('?')[0];
    if (request.headers) {
      for (const name of Object.keys(request.headers)) {
        if (SENSITIVE_HEADERS.has(name.toLowerCase())) delete request.headers[name];
      }
    }
  }
  if (event.user) event.user = event.user.id ? { id: event.user.id } : undefined;
  return event;
}

/**
 * Outgoing requests to the breached-password API carry 5 characters of the password's SHA-1 in
 * their URL (/range/ABCDE). Harmless by design (k-anonymity), but it has no place in Sentry.
 */
export function scrubBreadcrumb(breadcrumb: Breadcrumb): Breadcrumb {
  const url: unknown = breadcrumb.data?.url;
  if (typeof url === 'string' && url.includes('/range/')) {
    breadcrumb.data = {
      ...breadcrumb.data,
      url: url.replace(/\/range\/[^/?#]*/, '/range/[REDACTED]'),
    };
  }
  return breadcrumb;
}
