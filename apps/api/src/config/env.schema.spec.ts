import { validateEnv } from './env.schema';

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
      TRUST_PROXY: false,
      COOKIE_SECURE: false,
      CORS_ORIGIN: ['http://localhost:5173'],
    });
  });

  it('defaults COOKIE_SECURE to true in production, unless overridden', () => {
    expect(validateEnv({ ...base, NODE_ENV: 'production' }).COOKIE_SECURE).toBe(true);
    expect(
      validateEnv({ ...base, NODE_ENV: 'production', COOKIE_SECURE: 'false' }).COOKIE_SECURE,
    ).toBe(false);
  });

  it('splits CORS_ORIGIN into a trimmed list', () => {
    expect(
      validateEnv({ ...base, CORS_ORIGIN: 'http://a.test, http://b.test,' }).CORS_ORIGIN,
    ).toEqual(['http://a.test', 'http://b.test']);
  });

  it.each([
    [{ JWT_ACCESS_SECRET: 'short' }, 'JWT_ACCESS_SECRET'],
    [{ MONGODB_URI: 'postgres://x' }, 'MONGODB_URI'],
    [{ TRUST_PROXY: 'yes' }, 'TRUST_PROXY'],
    [{ REFRESH_TOKEN_TTL_DAYS: '14', SESSION_MAX_LIFETIME_DAYS: '7' }, 'SESSION_MAX_LIFETIME_DAYS'],
  ])('refuses to boot with invalid config %p', (override, variable) => {
    expect(() => validateEnv({ ...base, ...override })).toThrow(variable);
  });
});
