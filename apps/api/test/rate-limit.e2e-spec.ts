import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { createTestApp } from './utils';

const credentials = { email: 'nobody@example.com', password: 'Wr0ng!pass' };
const LIMIT = 3;

function signInAs(app: NestExpressApplication, forwardedFor: string) {
  return request(app.getHttpServer())
    .post('/api/auth/signin')
    .set('X-Forwarded-For', forwardedFor)
    .send(credentials);
}

describe('Rate limiting (e2e)', () => {
  describe('without a trusted proxy (API reachable directly)', () => {
    let app: NestExpressApplication;

    beforeAll(async () => {
      app = await createTestApp({ RATE_LIMIT_MAX: LIMIT, TRUST_PROXY: false });
    });
    afterAll(() => app.close());

    it('limits sign-in attempts and cannot be bypassed with a spoofed X-Forwarded-For', async () => {
      for (let i = 0; i < LIMIT; i += 1) {
        await signInAs(app, `198.51.100.${i}`).expect(401);
      }

      const res = await signInAs(app, '198.51.100.99').expect(429);
      expect(res.body.message).toBe('Too many attempts. Please wait a moment and try again.');
      expect(res.headers['retry-after']).toBeDefined();
    });
  });

  describe('behind a trusted proxy', () => {
    let app: NestExpressApplication;

    beforeAll(async () => {
      app = await createTestApp({ RATE_LIMIT_MAX: LIMIT, TRUST_PROXY: true });
    });
    afterAll(() => app.close());

    it('limits each client address forwarded by the proxy separately', async () => {
      for (let i = 0; i < LIMIT; i += 1) {
        await signInAs(app, '203.0.113.1').expect(401);
      }
      await signInAs(app, '203.0.113.1').expect(429);

      // A different client behind the same proxy is not affected.
      await signInAs(app, '203.0.113.2').expect(401);
    });

    it('uses the address the proxy saw, not one the client prepended', async () => {
      for (let i = 0; i < LIMIT; i += 1) {
        await signInAs(app, `10.0.0.${i}, 203.0.113.3`).expect(401);
      }
      await signInAs(app, '10.0.0.99, 203.0.113.3').expect(429);
    });
  });
});
