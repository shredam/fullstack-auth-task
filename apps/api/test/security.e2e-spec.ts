import { JwtService } from '@nestjs/jwt';
import { getModelToken } from '@nestjs/mongoose';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { type Model, Types } from 'mongoose';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { createHash } from 'node:crypto';
import request from 'supertest';
import { AuditEvent } from '../src/audit/audit-event.schema';
import { AuthService } from '../src/auth/auth.service';
import { cookiePair, createTestApp, findCookie, getCookies } from './utils';

const password = 'Secr3t!pass';
let counter = 0;
const uniqueEmail = (label: string) => `${label}-${Date.now()}-${(counter += 1)}@example.com`;

async function signUp(app: NestExpressApplication, email = uniqueEmail('user')) {
  const res = await request(app.getHttpServer())
    .post('/api/auth/signup')
    .send({ email, name: 'Test User', password })
    .expect(201);
  return { res, email, id: res.body.id as string };
}

/** True when the response tells the browser to delete the cookie. */
const clearsCookie = (res: request.Response, name: string) =>
  /Expires=Thu, 01 Jan 1970/.test(findCookie(res, name) ?? '');

describe('Security (e2e)', () => {
  let app: NestExpressApplication;

  beforeAll(async () => {
    app = await createTestApp();
  });
  afterAll(() => app.close());

  describe('cross-site requests (CSRF)', () => {
    it('refuses a sign-in posted by an HTML form on another site (login CSRF)', async () => {
      const { email } = await signUp(app);
      const res = await request(app.getHttpServer())
        .post('/api/auth/signin')
        .set('Origin', 'https://evil.example')
        .type('form')
        .send(`email=${encodeURIComponent(email)}&password=${encodeURIComponent(password)}`);

      expect([403, 415]).toContain(res.status);
      expect(getCookies(res)).toHaveLength(0);
    });

    it('refuses a form-encoded sign-in even without an Origin header', async () => {
      const { email } = await signUp(app);
      const res = await request(app.getHttpServer())
        .post('/api/auth/signin')
        .type('form')
        .send(`email=${encodeURIComponent(email)}&password=${encodeURIComponent(password)}`)
        .expect(415);
      expect(getCookies(res)).toHaveLength(0);
    });

    it('refuses a text/plain body (a form with enctype=text/plain)', async () => {
      const { email } = await signUp(app);
      await request(app.getHttpServer())
        .post('/api/auth/signin')
        .set('Content-Type', 'text/plain')
        .send(JSON.stringify({ email, password }))
        .expect(415);
    });

    it('refuses a JSON sign-in from a foreign origin', async () => {
      const { email } = await signUp(app);
      const res = await request(app.getHttpServer())
        .post('/api/auth/signin')
        .set('Origin', 'https://evil.example')
        .send({ email, password })
        .expect(403);
      expect(res.body.message).toBe('Cross-site request blocked');
      expect(getCookies(res)).toHaveLength(0);
    });

    it('refuses a cross-site logout, so another site cannot clear the cookies', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/auth/logout')
        .set('Sec-Fetch-Site', 'cross-site')
        .expect(403);
      expect(getCookies(res)).toHaveLength(0);
    });

    it('accepts requests from the allow-listed web origin and from the same origin', async () => {
      const { email } = await signUp(app);
      await request(app.getHttpServer())
        .post('/api/auth/signin')
        .set('Origin', 'http://localhost:5173')
        .send({ email, password })
        .expect(200);

      const server = request(app.getHttpServer());
      await server
        .post('/api/auth/signin')
        .set('Host', 'auth.example')
        .set('Origin', 'http://auth.example')
        .send({ email, password })
        .expect(200);
    });

    it('accepts a body-less POST with Content-Length: 0 (how browsers send refresh/logout)', async () => {
      await request(app.getHttpServer())
        .post('/api/auth/logout')
        .set('Content-Length', '0')
        .expect(204);
    });
  });

  describe('access token / session binding', () => {
    it('rejects a token that pairs one user id with another user session (forged sub)', async () => {
      const alice = await signUp(app);
      const bob = await signUp(app);
      const jwt = app.get(JwtService);
      const bobAccess = cookiePair(bob.res, 'access_token').split('=')[1];
      const { sid } = jwt.decode<{ sid: string }>(bobAccess);

      const forged = await jwt.signAsync({ sub: alice.id, sid });
      await request(app.getHttpServer())
        .get('/api/users/me')
        .set('Cookie', `access_token=${forged}`)
        .expect(401);

      // Bob's own token still works.
      const me = await request(app.getHttpServer())
        .get('/api/users/me')
        .set('Cookie', `access_token=${bobAccess}`)
        .expect(200);
      expect(me.body.id).toBe(bob.id);
    });
  });

  describe('refresh failures', () => {
    afterEach(() => jest.restoreAllMocks());

    it('keeps the session cookies when refresh fails with a server error', async () => {
      const { res: signUpRes } = await signUp(app);
      jest.spyOn(app.get(AuthService), 'refresh').mockRejectedValue(new Error('db unavailable'));

      const res = await request(app.getHttpServer())
        .post('/api/auth/refresh')
        .set('Cookie', cookiePair(signUpRes, 'refresh_token'))
        .expect(500);

      expect(res.body.message).toBe('Internal server error');
      expect(getCookies(res)).toHaveLength(0);
    });

    it('clears the session cookies when the refresh token is rejected', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/auth/refresh')
        .set('Cookie', 'refresh_token=garbage')
        .expect(401);
      expect(clearsCookie(res, 'access_token')).toBe(true);
      expect(clearsCookie(res, 'refresh_token')).toBe(true);
    });
  });

  describe('audit log', () => {
    it('records sign-up, failed and successful sign-ins, and logout', async () => {
      const audit = app.get<Model<AuditEvent>>(getModelToken(AuditEvent.name));
      const { email, id } = await signUp(app);
      const server = request(app.getHttpServer());

      await server.post('/api/auth/signin').send({ email, password: 'Wr0ng!pass' }).expect(401);
      const signIn = await server.post('/api/auth/signin').send({ email, password }).expect(200);
      await server
        .post('/api/auth/logout')
        .set('Cookie', cookiePair(signIn, 'refresh_token'))
        .expect(204);

      const events = await audit
        .find({ userId: new Types.ObjectId(id) })
        .sort({ createdAt: 1, _id: 1 })
        .lean();
      expect(events.map((e) => e.type)).toEqual([
        'user.signed_up',
        'signin.failed',
        'signin.succeeded',
        'session.logged_out',
      ]);
      expect(events[1].email).toBe(email);
      expect(events.every((e) => e.expiresAt > new Date())).toBe(true);
      expect(JSON.stringify(events)).not.toContain(password);
    });
  });

  describe('request ids', () => {
    it('keeps a well-formed client request id', async () => {
      const res = await request(app.getHttpServer())
        .get('/api/health/live')
        .set('X-Request-Id', 'trace-123.abc')
        .expect(200);
      expect(res.headers['x-request-id']).toBe('trace-123.abc');
    });

    it('replaces a malformed or oversized one', async () => {
      for (const bad of ['has spaces and "quotes"', 'x'.repeat(200)]) {
        const res = await request(app.getHttpServer())
          .get('/api/health/live')
          .set('X-Request-Id', bad)
          .expect(200);
        expect(res.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
      }
    });
  });

  describe('error bodies', () => {
    it('do not echo the query string', async () => {
      const res = await request(app.getHttpServer())
        .get('/api/users/me?token=secret-value')
        .expect(401);
      expect(res.body.path).toBe('/api/users/me');
    });
  });
});

describe('Breached passwords (e2e)', () => {
  const breached = 'P@ssw0rd123';
  const sha1 = createHash('sha1').update(breached).digest('hex').toUpperCase();
  let pwned: Server;
  let app: NestExpressApplication;

  beforeAll(async () => {
    // Stand-in for api.pwnedpasswords.com: knows exactly one breached password.
    pwned = createServer((req, res) => {
      const prefix = req.url?.split('/range/')[1];
      res.end(prefix === sha1.slice(0, 5) ? `${sha1.slice(5)}:42\r\nABCDEF:0` : 'ABCDEF:0');
    });
    await new Promise<void>((resolve) => pwned.listen(0, '127.0.0.1', resolve));
    const { port } = pwned.address() as AddressInfo;
    app = await createTestApp({
      BREACHED_PASSWORD_CHECK: true,
      BREACHED_PASSWORD_API_URL: `http://127.0.0.1:${port}`,
    });
  });

  afterAll(async () => {
    await app.close();
    await new Promise((resolve) => pwned.close(resolve));
  });

  it('rejects a breached password on sign-up as a password field error', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/auth/signup')
      .send({ email: uniqueEmail('breached'), name: 'Test User', password: breached })
      .expect(400);
    expect(res.body.errors.password[0]).toContain('data breach');
    expect(getCookies(res)).toHaveLength(0);
  });

  it('accepts a password that is not in the breach list', async () => {
    await signUp(app);
  });
});
