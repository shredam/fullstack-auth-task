import * as Sentry from '@sentry/node';
import type { ErrorEvent } from '@sentry/node';
import { initSentry, scrubBreadcrumb, scrubEvent } from './sentry';

jest.mock('@sentry/node', () => ({ init: jest.fn() }));

describe('initSentry', () => {
  beforeEach(() => jest.clearAllMocks());

  it.each([undefined, '', '  '])('does nothing when SENTRY_DSN is %p', (dsn) => {
    expect(initSentry({ SENTRY_DSN: dsn })).toBe(false);
    expect(Sentry.init).not.toHaveBeenCalled();
  });

  it('starts Sentry without collecting bodies, cookies, query strings or user data', () => {
    expect(
      initSentry({ SENTRY_DSN: 'https://key@o0.ingest.sentry.io/1', NODE_ENV: 'production' }),
    ).toBe(true);

    const options = (Sentry.init as jest.Mock).mock.calls[0][0];
    expect(options).toMatchObject({
      dsn: 'https://key@o0.ingest.sentry.io/1',
      environment: 'production',
      dataCollection: {
        userInfo: false,
        cookies: false,
        httpBodies: [],
        urlQueryParams: false,
        databaseQueryData: false,
      },
      beforeSend: scrubEvent,
      beforeBreadcrumb: scrubBreadcrumb,
    });
    expect(options.dataCollection.httpHeaders.request.deny).toEqual(
      expect.arrayContaining(['cookie', 'authorization']),
    );
    expect(options.tracesSampleRate).toBeUndefined();
  });

  it('prefers SENTRY_ENVIRONMENT and passes SENTRY_RELEASE', () => {
    initSentry({
      SENTRY_DSN: 'https://key@o0.ingest.sentry.io/1',
      NODE_ENV: 'production',
      SENTRY_ENVIRONMENT: 'staging',
      SENTRY_RELEASE: '1.2.3',
    });
    expect((Sentry.init as jest.Mock).mock.calls[0][0]).toMatchObject({
      environment: 'staging',
      release: '1.2.3',
    });
  });
});

describe('scrubEvent', () => {
  it('removes passwords, cookies, credential headers, query strings and user details', () => {
    const event = scrubEvent({
      type: undefined,
      request: {
        url: 'https://app.test/api/auth/signin?email=a@example.com',
        method: 'POST',
        data: { email: 'a@example.com', password: 'Corr3ct-horse-battery!' },
        cookies: { access_token: 'jwt', refresh_token: 'secret' },
        query_string: 'email=a@example.com',
        headers: {
          Cookie: 'access_token=jwt',
          authorization: 'Bearer jwt',
          'user-agent': 'Mozilla/5.0',
        },
      },
      user: { id: 'u1', email: 'a@example.com', ip_address: '203.0.113.7' },
    } as ErrorEvent);

    expect(event.request).toEqual({
      url: 'https://app.test/api/auth/signin',
      method: 'POST',
      headers: { 'user-agent': 'Mozilla/5.0' },
    });
    expect(event.user).toEqual({ id: 'u1' });
    expect(JSON.stringify(event)).not.toMatch(/password|Corr3ct|secret|jwt|example\.com/);
  });

  it('leaves events without a request alone', () => {
    const event = { type: undefined, message: 'boom' } as ErrorEvent;
    expect(scrubEvent(event)).toEqual({ type: undefined, message: 'boom' });
  });
});

describe('scrubBreadcrumb', () => {
  it('redacts the password hash prefix sent to the breached-password API', () => {
    const crumb = scrubBreadcrumb({
      category: 'http',
      data: { url: 'https://api.pwnedpasswords.com/range/5BAA6', method: 'GET' },
    });
    expect(crumb.data).toEqual({
      url: 'https://api.pwnedpasswords.com/range/[REDACTED]',
      method: 'GET',
    });
  });

  it('keeps other breadcrumbs as they are', () => {
    const crumb = { category: 'http', data: { url: 'https://example.test/health' } };
    expect(scrubBreadcrumb({ ...crumb })).toEqual(crumb);
  });
});
