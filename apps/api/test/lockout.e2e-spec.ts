import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { createTestApp } from './utils';

const password = 'Secr3t!pass';
const MAX_FAILURES = 3;

describe('Per-account sign-in lockout (e2e)', () => {
  let app: NestExpressApplication;
  let ip = 0;

  /** Every attempt from a different IP, as a distributed attack would be. */
  const signIn = (email: string, pw: string) =>
    request(app.getHttpServer())
      .post('/api/auth/signin')
      .set('X-Forwarded-For', `198.51.100.${(ip += 1)}`)
      .send({ email, password: pw });

  const signUp = (email: string) =>
    request(app.getHttpServer())
      .post('/api/auth/signup')
      .set('X-Forwarded-For', `192.0.2.${(ip += 1)}`)
      .send({ email, name: 'Test User', password })
      .expect(201);

  beforeAll(async () => {
    app = await createTestApp({ TRUST_PROXY: 1, SIGNIN_LOCKOUT_MAX_FAILURES: MAX_FAILURES });
  });
  afterAll(() => app.close());

  it('locks an account after repeated failures from many IPs, even for the right password', async () => {
    await signUp('victim@example.com');

    for (let i = 0; i < MAX_FAILURES; i += 1) {
      await signIn('victim@example.com', 'Wr0ng!pass').expect(401);
    }

    const locked = await signIn('victim@example.com', password).expect(429);
    expect(locked.body.message).toMatch(
      /Too many failed sign-in attempts .* Try again in 15 minutes/,
    );
  });

  it('does not affect other accounts', async () => {
    await signUp('bystander@example.com');
    await signIn('bystander@example.com', password).expect(200);
  });

  it('locks unknown emails the same way, so lockouts reveal nothing', async () => {
    for (let i = 0; i < MAX_FAILURES; i += 1) {
      await signIn('ghost@example.com', 'Wr0ng!pass').expect(401);
    }
    await signIn('ghost@example.com', 'Wr0ng!pass').expect(429);
  });

  it('resets the count after a successful sign-in', async () => {
    await signUp('forgetful@example.com');

    for (let i = 0; i < MAX_FAILURES - 1; i += 1) {
      await signIn('forgetful@example.com', 'Wr0ng!pass').expect(401);
    }
    await signIn('forgetful@example.com', password).expect(200);

    // A fresh budget of failures.
    for (let i = 0; i < MAX_FAILURES - 1; i += 1) {
      await signIn('forgetful@example.com', 'Wr0ng!pass').expect(401);
    }
    await signIn('forgetful@example.com', password).expect(200);
  });
});
