import { productionWarnings, validateEnv } from './env.schema';

const base = {
  MONGODB_URI: 'mongodb://localhost:27017/test',
  JWT_ACCESS_SECRET: 'x'.repeat(32),
};

describe('validateEnv', () => {
  it('applies defaults', () => {
    const env = validateEnv(base);
    expect(env).toMatchObject({
      NODE_ENV: 'development',
      PORT: 3000,
      REFRESH_TOKEN_TTL_DAYS: 7,
      REFRESH_TOKEN_REUSE_GRACE_SECONDS: 30,
      SESSION_MAX_LIFETIME_DAYS: 30,
      TRUST_PROXY: 0,
      COOKIE_SECURE: false,
      CORS_ORIGIN: ['http://localhost:5173'],
      RATE_LIMIT_MAX: 10,
      RATE_LIMIT_SESSION_MAX: 60,
      SIGNIN_LOCKOUT_MAX_FAILURES: 10,
      SIGNIN_LOCKOUT_MINUTES: 15,
      AUDIT_LOG_RETENTION_DAYS: 90,
      SWAGGER_ENABLED: true,
      BREACHED_PASSWORD_CHECK: true,
    });
  });

  it('defaults COOKIE_SECURE to true in production, unless overridden', () => {
    expect(validateEnv({ ...base, NODE_ENV: 'production' }).COOKIE_SECURE).toBe(true);
    expect(
      validateEnv({ ...base, NODE_ENV: 'production', COOKIE_SECURE: 'false' }).COOKIE_SECURE,
    ).toBe(false);
  });

  it('turns API docs off by default in production, unless enabled', () => {
    expect(validateEnv({ ...base, NODE_ENV: 'production' }).SWAGGER_ENABLED).toBe(false);
    expect(
      validateEnv({ ...base, NODE_ENV: 'production', SWAGGER_ENABLED: 'true' }).SWAGGER_ENABLED,
    ).toBe(true);
  });

  it('never calls the breached-password service from tests by default', () => {
    expect(validateEnv({ ...base, NODE_ENV: 'test' }).BREACHED_PASSWORD_CHECK).toBe(false);
    expect(validateEnv({ ...base, NODE_ENV: 'production' }).BREACHED_PASSWORD_CHECK).toBe(true);
  });

  it.each([
    ['false', 0],
    ['true', 1],
    ['0', 0],
    ['2', 2],
  ])('reads TRUST_PROXY=%p as %i proxy hops', (value, hops) => {
    expect(validateEnv({ ...base, TRUST_PROXY: value }).TRUST_PROXY).toBe(hops);
  });

  it('splits CORS_ORIGIN into a trimmed list', () => {
    expect(
      validateEnv({ ...base, CORS_ORIGIN: 'http://a.test, http://b.test,' }).CORS_ORIGIN,
    ).toEqual(['http://a.test', 'http://b.test']);
  });

  it.each([
    [{ JWT_ACCESS_SECRET: 'short' }, 'JWT_ACCESS_SECRET'],
    [{ JWT_ACCESS_SECRET: '' }, 'JWT_ACCESS_SECRET'],
    [{ MONGODB_URI: 'postgres://x' }, 'MONGODB_URI'],
    [{ TRUST_PROXY: 'yes' }, 'TRUST_PROXY'],
    [{ SIGNIN_LOCKOUT_MAX_FAILURES: '0' }, 'SIGNIN_LOCKOUT_MAX_FAILURES'],
    [{ BREACHED_PASSWORD_API_URL: 'not a url' }, 'BREACHED_PASSWORD_API_URL'],
    [{ REFRESH_TOKEN_TTL_DAYS: '14', SESSION_MAX_LIFETIME_DAYS: '7' }, 'SESSION_MAX_LIFETIME_DAYS'],
    [{ METRICS_PORT: '3000' }, 'METRICS_PORT'],
    [{ SENTRY_DSN: 'not a url' }, 'SENTRY_DSN'],
  ])('refuses to boot with invalid config %p', (override, variable) => {
    expect(() => validateEnv({ ...base, ...override })).toThrow(variable);
  });
});

describe('observability settings', () => {
  it('serves metrics on a private port by default, with error tracking off', () => {
    const env = validateEnv(base);
    expect(env).toMatchObject({ METRICS_ENABLED: true, METRICS_PORT: 9464 });
    expect(env.SENTRY_DSN).toBeUndefined();
  });

  it('treats an empty SENTRY_DSN (as docker compose passes an unset variable) as unset', () => {
    expect(validateEnv({ ...base, SENTRY_DSN: '' }).SENTRY_DSN).toBeUndefined();
  });

  it('allows the metrics port to equal PORT only when metrics are off', () => {
    expect(() =>
      validateEnv({ ...base, METRICS_ENABLED: 'false', METRICS_PORT: '3000' }),
    ).not.toThrow();
  });
});

describe('productionWarnings', () => {
  const production = { ...base, NODE_ENV: 'production' };

  it('is silent for a safe production config', () => {
    expect(productionWarnings(validateEnv(production))).toEqual([]);
  });

  it('warns about insecure cookies and public API docs in production', () => {
    const warnings = productionWarnings(
      validateEnv({ ...production, COOKIE_SECURE: 'false', SWAGGER_ENABLED: 'true' }),
    );
    expect(warnings).toHaveLength(2);
    expect(warnings.join()).toMatch(/COOKIE_SECURE/);
    expect(warnings.join()).toMatch(/SWAGGER_ENABLED/);
  });

  it('never warns outside production', () => {
    expect(productionWarnings(validateEnv({ ...base, COOKIE_SECURE: 'false' }))).toEqual([]);
  });
});
