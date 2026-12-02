import { z } from 'zod';

const booleanString = z
  .enum(['true', 'false', '1', '0'])
  .transform((value) => value === 'true' || value === '1');

const positiveInt = z.coerce.number().int().positive();

/** Unset or empty (docker compose passes `${VAR:-}` as "") both mean "not configured". */
const optionalString = <T extends z.ZodType>(schema: T) =>
  z.preprocess((value) => (value === '' ? undefined : value), schema.optional());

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

    /**
     * Prometheus metrics at GET /metrics on their own port, so they are never reachable through
     * the public /api proxy. Keep this port private (scraped from inside the network only).
     */
    METRICS_ENABLED: booleanString.default(true),
    METRICS_PORT: positiveInt.default(9464),

    /** Error tracking (Sentry). Off unless set. Read early by instrument.ts, validated here. */
    SENTRY_DSN: optionalString(z.url('SENTRY_DSN must be a URL')),
    SENTRY_ENVIRONMENT: optionalString(z.string()),
    SENTRY_RELEASE: optionalString(z.string()),
  })
  .refine((env) => env.SESSION_MAX_LIFETIME_DAYS >= env.REFRESH_TOKEN_TTL_DAYS, {
    path: ['SESSION_MAX_LIFETIME_DAYS'],
    message: 'SESSION_MAX_LIFETIME_DAYS must be greater than or equal to REFRESH_TOKEN_TTL_DAYS',
  })
  .refine((env) => !env.METRICS_ENABLED || env.METRICS_PORT !== env.PORT, {
    path: ['METRICS_PORT'],
    message: 'METRICS_PORT must differ from PORT (metrics must not be served on the public port)',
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

/**
 * Settings that are valid but unsafe in production. Logged as warnings at startup: plain-HTTP
 * local runs of the production build (docker compose) legitimately use some of them.
 */
export function productionWarnings(
  env: Pick<Env, 'NODE_ENV' | 'COOKIE_SECURE' | 'SWAGGER_ENABLED'>,
): string[] {
  if (env.NODE_ENV !== 'production') return [];
  const warnings: string[] = [];
  if (!env.COOKIE_SECURE) {
    warnings.push(
      'COOKIE_SECURE is false: session cookies are also sent over plain HTTP. ' +
        'Serve the app over HTTPS and leave COOKIE_SECURE unset (or true).',
    );
  }
  if (env.SWAGGER_ENABLED) {
    warnings.push('SWAGGER_ENABLED is true: the API docs at /api/docs are publicly reachable.');
  }
  return warnings;
}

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
