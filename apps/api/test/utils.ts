import { ConfigService } from '@nestjs/config';
import { getModelToken } from '@nestjs/mongoose';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import type { Model } from 'mongoose';
import type request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { AppConfigService } from '../src/config/app-config.service';
import type { Env } from '../src/config/env.schema';
import { RateLimit } from '../src/rate-limit/rate-limit.schema';

/**
 * Boots the real app with the production middleware stack. `overrides` replace individual
 * validated config values (e.g. a low rate limit) for that app instance only.
 */
export async function createTestApp(overrides: Partial<Env> = {}): Promise<NestExpressApplication> {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(AppConfigService)
    .useFactory({
      factory: (configService: ConfigService<Env, true>) => {
        const config = new AppConfigService(configService);
        const original = config.get.bind(config);
        config.get = (<K extends keyof Env>(key: K): Env[K] =>
          key in overrides ? (overrides[key] as Env[K]) : original(key)) as AppConfigService['get'];
        return config;
      },
      inject: [ConfigService],
    })
    .compile();

  const app = moduleRef.createNestApplication<NestExpressApplication>({ bodyParser: false });
  configureApp(app);
  await app.init();
  // Rate-limit counters live in MongoDB, shared by every app in the e2e run: start clean.
  await app.get<Model<RateLimit>>(getModelToken(RateLimit.name)).deleteMany({});
  return app;
}

export function getCookies(res: request.Response): string[] {
  const raw = res.headers['set-cookie'] as unknown;
  return Array.isArray(raw) ? raw : raw ? [raw as string] : [];
}

export function findCookie(res: request.Response, name: string): string | undefined {
  return getCookies(res).find((c) => c.startsWith(`${name}=`));
}

/** "name=value" part of a Set-Cookie header, ready to send back in a Cookie header. */
export function cookiePair(res: request.Response, name: string): string {
  const cookie = findCookie(res, name);
  if (!cookie) throw new Error(`Expected a ${name} cookie`);
  return cookie.split(';')[0];
}
