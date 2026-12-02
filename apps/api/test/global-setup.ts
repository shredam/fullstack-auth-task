import { MongoMemoryServer } from 'mongodb-memory-server';

declare global {
  var __MONGO__: MongoMemoryServer | undefined;
}

/**
 * Starts an in-memory MongoDB and sets the env vars before any test module is loaded
 * (ConfigModule validates the environment at import time).
 */
export default async function globalSetup(): Promise<void> {
  const mongo = await MongoMemoryServer.create();
  globalThis.__MONGO__ = mongo;

  Object.assign(process.env, {
    NODE_ENV: 'test',
    MONGODB_URI: mongo.getUri('auth-e2e'),
    JWT_ACCESS_SECRET: 'e2e-test-secret-that-is-long-enough-1234567890',
    RATE_LIMIT_MAX: '1000',
    LOG_LEVEL: process.env.E2E_LOG_LEVEL ?? 'silent',
    SWAGGER_ENABLED: 'false',
  });
}
