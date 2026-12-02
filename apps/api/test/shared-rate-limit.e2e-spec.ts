import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { MongoThrottlerStorage } from '../src/rate-limit/mongo-throttler.storage';
import { createTestApp } from './utils';

const credentials = { email: 'nobody@example.com', password: 'Wr0ng!pass' };

describe('Rate limits shared through MongoDB (e2e)', () => {
  describe('across API instances', () => {
    let first: NestExpressApplication;
    let second: NestExpressApplication;

    beforeAll(async () => {
      first = await createTestApp({ RATE_LIMIT_MAX: 3, TRUST_PROXY: 1 });
      second = await createTestApp({ RATE_LIMIT_MAX: 3, TRUST_PROXY: 1 });
    });
    afterAll(async () => {
      await first.close();
      await second.close();
    });

    const signInOn = (app: NestExpressApplication) =>
      request(app.getHttpServer())
        .post('/api/auth/signin')
        .set('X-Forwarded-For', '203.0.113.50')
        .send(credentials);

    it('counts requests to both instances against one limit', async () => {
      await signInOn(first).expect(401);
      await signInOn(second).expect(401);
      await signInOn(first).expect(401);
      await signInOn(second).expect(429);
      await signInOn(first).expect(429);
    });
  });

  describe('refresh has its own, looser limit', () => {
    let app: NestExpressApplication;

    beforeAll(async () => {
      app = await createTestApp({ RATE_LIMIT_MAX: 2, RATE_LIMIT_SESSION_MAX: 4, TRUST_PROXY: 1 });
    });
    afterAll(() => app.close());

    const from = (path: string, ip: string) =>
      request(app.getHttpServer()).post(path).set('X-Forwarded-For', ip);

    it('keeps refreshing after the sign-in limit is used up', async () => {
      const ip = '203.0.113.60';
      await from('/api/auth/signin', ip).send(credentials).expect(401);
      await from('/api/auth/signin', ip).send(credentials).expect(401);
      await from('/api/auth/signin', ip).send(credentials).expect(429);

      // Not blocked by the sign-in limit: 401 (no session), not 429.
      await from('/api/auth/refresh', ip).expect(401);
    });

    it('limits refresh too, on its own counter', async () => {
      const ip = '203.0.113.61';
      for (let i = 0; i < 4; i += 1) await from('/api/auth/refresh', ip).expect(401);
      const res = await from('/api/auth/refresh', ip).expect(429);
      expect(res.headers['retry-after-session']).toBeDefined();
    });
  });

  describe('MongoThrottlerStorage', () => {
    let app: NestExpressApplication;
    let storage: MongoThrottlerStorage;
    let n = 0;
    const key = () => `storage-test-${Date.now()}-${(n += 1)}`;

    beforeAll(async () => {
      app = await createTestApp();
      storage = app.get(MongoThrottlerStorage);
    });
    afterAll(() => app.close());

    it('counts hits in a window and blocks once over the limit', async () => {
      const k = key();
      const records = [];
      for (let i = 0; i < 3; i += 1) records.push(await storage.increment(k, 60_000, 2, 30_000));

      expect(records.map((r) => r.totalHits)).toEqual([1, 2, 3]);
      expect(records.map((r) => r.isBlocked)).toEqual([false, false, true]);
      expect(records[2].timeToBlockExpire).toBeGreaterThan(25);
      expect(records[0].timeToExpire).toBeGreaterThan(55);
      await expect(storage.blockedFor(k)).resolves.toBeGreaterThan(25);
    });

    it('starts a fresh window once the previous one has ended', async () => {
      const k = key();
      await storage.increment(k, 300, 5, 300);
      await storage.increment(k, 300, 5, 300);
      await new Promise((resolve) => setTimeout(resolve, 400));
      const record = await storage.increment(k, 300, 5, 300);
      expect(record.totalHits).toBe(1);
    });

    it('unblocks and resets the count once the block has ended', async () => {
      const k = key();
      await storage.increment(k, 60_000, 1, 300);
      const blocked = await storage.increment(k, 60_000, 1, 300);
      expect(blocked.isBlocked).toBe(true);

      await new Promise((resolve) => setTimeout(resolve, 400));
      const after = await storage.increment(k, 60_000, 1, 300);
      expect(after).toMatchObject({ isBlocked: false, totalHits: 1 });
      await expect(storage.blockedFor(k)).resolves.toBe(0);
    });

    it('never lets concurrent hits slip under the limit', async () => {
      const k = key();
      const records = await Promise.all(
        Array.from({ length: 20 }, () => storage.increment(k, 60_000, 5, 60_000)),
      );
      expect(records.filter((r) => !r.isBlocked)).toHaveLength(5);
    });

    it('reset() forgets a key', async () => {
      const k = key();
      await storage.increment(k, 60_000, 0, 60_000);
      await expect(storage.blockedFor(k)).resolves.toBeGreaterThan(0);
      await storage.reset(k);
      await expect(storage.blockedFor(k)).resolves.toBe(0);
    });
  });
});
