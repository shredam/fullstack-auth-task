import { Module } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { MongooseModule } from '@nestjs/mongoose';
import { ThrottlerModule } from '@nestjs/throttler';
import { randomUUID } from 'node:crypto';
import { LoggerModule } from 'nestjs-pino';
import { AuthModule } from './auth/auth.module';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter';
import { AppConfigModule } from './config/app-config.module';
import { AppConfigService } from './config/app-config.service';
import { HealthModule } from './health/health.module';
import { MetricsModule } from './metrics/metrics.module';
import { MongoThrottlerStorage } from './rate-limit/mongo-throttler.storage';
import { CREDENTIALS_THROTTLER, SESSION_THROTTLER } from './rate-limit/throttlers';
import { RateLimitModule } from './rate-limit/rate-limit.module';
import { UsersModule } from './users/users.module';

const REQUEST_ID_PATTERN = /^[\w.-]{1,64}$/;

@Module({
  imports: [
    AppConfigModule,
    MetricsModule,
    LoggerModule.forRootAsync({
      inject: [AppConfigService],
      useFactory: (config: AppConfigService) => ({
        pinoHttp: {
          level: config.get('LOG_LEVEL'),
          genReqId: (req, res) => {
            // A client-supplied id is kept only if it looks like one, so it cannot forge or
            // flood log fields.
            const incoming = req.headers['x-request-id'];
            const id =
              typeof incoming === 'string' && REQUEST_ID_PATTERN.test(incoming)
                ? incoming
                : randomUUID();
            res.setHeader('x-request-id', id);
            return id;
          },
          // Never log credentials or session tokens.
          redact: {
            paths: [
              'req.headers.cookie',
              'req.headers.authorization',
              'res.headers["set-cookie"]',
              '*.password',
              '*.passwordHash',
            ],
            censor: '[REDACTED]',
          },
          autoLogging: { ignore: (req) => req.url?.startsWith('/api/health') ?? false },
          // Pretty logs locally, structured JSON logs everywhere else (log aggregators).
          transport:
            config.get('NODE_ENV') === 'development'
              ? { target: 'pino-pretty', options: { singleLine: true, colorize: true } }
              : undefined,
        },
      }),
    }),
    MongooseModule.forRootAsync({
      inject: [AppConfigService],
      useFactory: (config: AppConfigService) => ({
        uri: config.get('MONGODB_URI'),
        autoIndex: true,
        serverSelectionTimeoutMS: 5000,
      }),
    }),
    ThrottlerModule.forRootAsync({
      imports: [RateLimitModule],
      inject: [AppConfigService, MongoThrottlerStorage],
      useFactory: (config: AppConfigService, storage: MongoThrottlerStorage) => ({
        // Shared by every API instance (see MongoThrottlerStorage).
        storage,
        throttlers: [
          {
            // Sign in / sign up. Keeps the "default" name so 429s carry a plain Retry-After.
            name: CREDENTIALS_THROTTLER,
            ttl: config.get('RATE_LIMIT_TTL_SECONDS') * 1000,
            limit: config.get('RATE_LIMIT_MAX'),
          },
          {
            // Refresh / logout: every open tab refreshes, and users may share an IP (NAT).
            name: SESSION_THROTTLER,
            ttl: config.get('RATE_LIMIT_SESSION_TTL_SECONDS') * 1000,
            limit: config.get('RATE_LIMIT_SESSION_MAX'),
          },
        ],
        // Shown to users as is (the default is "ThrottlerException: Too Many Requests").
        errorMessage: 'Too many attempts. Please wait a moment and try again.',
      }),
    }),
    UsersModule,
    AuthModule,
    HealthModule,
  ],
  providers: [{ provide: APP_FILTER, useClass: AllExceptionsFilter }],
})
export class AppModule {}
