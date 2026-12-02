import { z } from 'zod';

const booleanString = z
  .enum(['true', 'false', '1', '0'])
  .transform((value) => value === 'true' || value === '1');

const positiveInt = z.coerce.number().int().positive();

export const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
    PORT: positiveInt.default(3000),

    MONGODB_URI: z.string().regex(/^mongodb(\+srv)?:\/\//, 'MONGODB_URI must be a MongoDB URI'),

    JWT_ACCESS_SECRET: z.string().min(32, 'JWT_ACCESS_SECRET must be at least 32 characters'),
    JWT_ACCESS_TTL_SECONDS: positiveInt.default(900),
    REFRESH_TOKEN_TTL_DAYS: positiveInt.default(7),
    /** How long a just-rotated refresh token is accepted from concurrent requests (other tabs). */
    REFRESH_TOKEN_REUSE_GRACE_SECONDS: z.coerce.number().int().min(0).max(300).default(30),
    /** Absolute session lifetime: refreshing never extends a session past this. */
    SESSION_MAX_LIFETIME_DAYS: positiveInt.default(30),

    CORS_ORIGIN: z
      .string()
      .default('http://localhost:5173')
      .transform((value) =>
        value
          .split(',')
          .map((origin) => origin.trim())
          .filter(Boolean),
      ),
    COOKIE_SECURE: booleanString.optional(),
    /**
     * Number of reverse proxies in front of the API whose X-Forwarded-For entries are trusted
     * ("true" = 1, "false" = 0). Used for the client IP in rate limiting and audit logs.
     */
    TRUST_PROXY: z
      .string()
      .regex(/^(true|false|\d+)$/, 'TRUST_PROXY must be true, false or a number of proxy hops')
      .default('false')
      .transform((value) => (value === 'true' ? 1 : value === 'false' ? 0 : Number(value))),

    /** Per IP, on sign in and sign up. */
    RATE_LIMIT_TTL_SECONDS: positiveInt.default(60),
    RATE_LIMIT_MAX: positiveInt.default(10),
    /** Per IP, on refresh and logout: every open tab refreshes, so this is looser. */
    RATE_LIMIT_SESSION_TTL_SECONDS: positiveInt.default(60),
    RATE_LIMIT_SESSION_MAX: positiveInt.default(60),
    /** Per account: failed sign-ins (from any IP) before the account is locked for a while. */
    SIGNIN_LOCKOUT_MAX_FAILURES: positiveInt.default(10),
    SIGNIN_LOCKOUT_MINUTES: positiveInt.default(15),

    AUDIT_LOG_RETENTION_DAYS: positiveInt.default(90),

    /** Rejects sign-up passwords found in known breaches (Have I Been Pwned, k-anonymity). */
    BREACHED_PASSWORD_CHECK: booleanString.optional(),
    BREACHED_PASSWORD_API_URL: z.url().default('https://api.pwnedpasswords.com'),
    BREACHED_PASSWORD_TIMEOUT_MS: positiveInt.default(2000),

    LOG_LEVEL: z
      .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
      .default('info'),
    SWAGGER_ENABLED: booleanString.optional(),
  })
  .refine((env) => env.SESSION_MAX_LIFETIME_DAYS >= env.REFRESH_TOKEN_TTL_DAYS, {
    path: ['SESSION_MAX_LIFETIME_DAYS'],
    message: 'SESSION_MAX_LIFETIME_DAYS must be greater than or equal to REFRESH_TOKEN_TTL_DAYS',
  })
  .transform((env) => ({
    ...env,
    COOKIE_SECURE: env.COOKIE_SECURE ?? env.NODE_ENV === 'production',
    // API docs are opt-in in production.
    SWAGGER_ENABLED: env.SWAGGER_ENABLED ?? env.NODE_ENV !== 'production',
    // Off in tests so they never call an external service.
    BREACHED_PASSWORD_CHECK: env.BREACHED_PASSWORD_CHECK ?? env.NODE_ENV !== 'test',
  }));

export type Env = z.infer<typeof envSchema>;

/** Used by ConfigModule: fail fast with a readable message on invalid configuration. */
export function validateEnv(config: Record<string, unknown>): Env {
  const result = envSchema.safeParse(config);
  if (!result.success) {
    const details = result.error.issues
      .map((issue) => `  - ${issue.path.join('.')}: ${issue.message}`)
      .join('\n');
    throw new Error(`Invalid environment configuration:\n${details}`);
  }
  return result.data;
}
