import { getModelToken } from '@nestjs/mongoose';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { Model } from 'mongoose';
import request from 'supertest';
import type TestAgent from 'supertest/lib/agent';
import { Session } from '../src/sessions/session.schema';
import { cookiePair, createTestApp, findCookie } from './utils';

const validUser = { email: 'Jane.Doe@Example.com', name: 'Jane Doe', password: 'Secr3t!pass' };

describe('Auth (e2e)', () => {
  let app: NestExpressApplication;
  let agent: TestAgent;
  let sessions: Model<Session>;

  // MongoDB (in-memory) and env vars are prepared in test/global-setup.ts.
  beforeAll(async () => {
    app = await createTestApp();
    sessions = app.get<Model<Session>>(getModelToken(Session.name));
  });

  afterAll(async () => {
    await app?.close();
  });

  beforeEach(() => {
    agent = request.agent(app.getHttpServer());
  });

  describe('POST /api/auth/signup', () => {
    it('creates the user, sets httpOnly cookies and never returns secrets', async () => {
      const res = await agent.post('/api/auth/signup').send(validUser).expect(201);

      expect(res.body).toEqual({
        id: expect.any(String),
        email: 'jane.doe@example.com',
        name: 'Jane Doe',
        createdAt: expect.any(String),
      });
      expect(JSON.stringify(res.body)).not.toMatch(/password/i);

      const access = findCookie(res, 'access_token');
      const refresh = findCookie(res, 'refresh_token');
      expect(access).toMatch(/HttpOnly/);
      expect(access).toMatch(/SameSite=Lax/);
      expect(refresh).toMatch(/HttpOnly/);
      expect(refresh).toMatch(/Path=\/api\/auth/);
    });

    it('rejects a duplicate email (case-insensitive) with 409', async () => {
      const res = await agent
        .post('/api/auth/signup')
        .send({ ...validUser, email: 'JANE.DOE@example.com' })
        .expect(409);
      expect(res.body.message).toBe('An account with this email already exists');
    });

    it.each([
      [{ email: 'invalid' }, 'email', 'Please enter a valid email address'],
      [{ name: 'Al' }, 'name', 'Name must be at least 3 characters'],
      [{ password: 'Sh0rt!' }, 'password', 'Password must be at least 8 characters long'],
      [{ password: '12345678!' }, 'password', 'Password must contain at least one letter'],
      [{ password: 'Password!' }, 'password', 'Password must contain at least one number'],
      [
        { password: 'Password1' },
        'password',
        'Password must contain at least one special character',
      ],
    ])('returns 400 with field errors for %p', async (override, field, message) => {
      const res = await agent
        .post('/api/auth/signup')
        .send({ ...validUser, email: 'other@example.com', ...override })
        .expect(400);
      expect(res.body.message).toBe('Validation failed');
      expect(res.body.errors[field]).toContain(message);
    });
  });

  describe('POST /api/auth/signin', () => {
    it('signs in with valid credentials', async () => {
      const res = await agent
        .post('/api/auth/signin')
        .send({ email: validUser.email, password: validUser.password })
        .expect(200);
      expect(res.body.email).toBe('jane.doe@example.com');
      expect(findCookie(res, 'access_token')).toBeDefined();
    });

    it.each([
      ['wrong password', { email: validUser.email, password: 'Wr0ng!pass' }],
      ['unknown email', { email: 'nobody@example.com', password: validUser.password }],
    ])('returns the same generic 401 for %s', async (_case, body) => {
      const res = await agent.post('/api/auth/signin').send(body).expect(401);
      expect(res.body.message).toBe('Invalid email or password');
      expect(findCookie(res, 'access_token')).toBeUndefined();
    });
  });

  describe('protected endpoint GET /api/users/me', () => {
    it('returns 401 without a session', async () => {
      await agent.get('/api/users/me').expect(401);
    });

    it('returns 401 for a forged token', async () => {
      await agent.get('/api/users/me').set('Cookie', 'access_token=forged.jwt.value').expect(401);
    });

    it('returns the current user with a valid session', async () => {
      await agent.post('/api/auth/signin').send(validUser).expect(200);
      const res = await agent.get('/api/users/me').expect(200);
      expect(res.body.email).toBe('jane.doe@example.com');
    });
  });

  describe('session lifecycle', () => {
    it('rotates refresh tokens and revokes the session when an old token is reused', async () => {
      const signIn = await agent.post('/api/auth/signin').send(validUser).expect(200);
      const firstRefresh = cookiePair(signIn, 'refresh_token');

      const rotated = await agent.post('/api/auth/refresh').expect(204);
      const secondRefresh = cookiePair(rotated, 'refresh_token');
      expect(secondRefresh).not.toBe(firstRefresh);

      // Past the concurrent-refresh grace window, the old token can only be a stolen copy.
      const sessionId = firstRefresh.split('=')[1].split('.')[0];
      await sessions.updateOne({ _id: sessionId }, { rotatedAt: new Date(Date.now() - 60_000) });

      // Replaying the old token revokes the whole session...
      await request(app.getHttpServer())
        .post('/api/auth/refresh')
        .set('Cookie', firstRefresh)
        .expect(401);

      // ...so the latest legitimate refresh token and the access token stop working too.
      await request(app.getHttpServer())
        .post('/api/auth/refresh')
        .set('Cookie', secondRefresh)
        .expect(401);
      await request(app.getHttpServer())
        .get('/api/users/me')
        .set('Cookie', cookiePair(rotated, 'access_token'))
        .expect(401);
    });

    it('survives two tabs refreshing at the same time', async () => {
      const signIn = await agent.post('/api/auth/signin').send(validUser).expect(200);
      const refreshCookie = cookiePair(signIn, 'refresh_token');

      const refreshFromTab = () =>
        request(app.getHttpServer()).post('/api/auth/refresh').set('Cookie', refreshCookie);
      const responses = await Promise.all([refreshFromTab(), refreshFromTab()]);

      // Both succeed with a working access token...
      for (const res of responses) {
        expect(res.status).toBe(204);
        await request(app.getHttpServer())
          .get('/api/users/me')
          .set('Cookie', cookiePair(res, 'access_token'))
          .expect(200);
      }

      // ...exactly one rotates the refresh token, and the session stays usable.
      const rotated = responses.filter((res) => findCookie(res, 'refresh_token'));
      expect(rotated).toHaveLength(1);
      await request(app.getHttpServer())
        .post('/api/auth/refresh')
        .set('Cookie', cookiePair(rotated[0], 'refresh_token'))
        .expect(204);
    });

    it('never extends a session past its absolute expiry', async () => {
      const signIn = await agent.post('/api/auth/signin').send(validUser).expect(200);
      const sessionId = cookiePair(signIn, 'refresh_token').split('=')[1].split('.')[0];
      const absoluteExpiresAt = new Date(Date.now() + 60 * 60 * 1000);
      absoluteExpiresAt.setMilliseconds(0);
      await sessions.updateOne({ _id: sessionId }, { absoluteExpiresAt });

      const res = await agent.post('/api/auth/refresh').expect(204);

      const expires = /Expires=([^;]+)/.exec(findCookie(res, 'refresh_token')!)![1];
      expect(new Date(expires).getTime()).toBe(absoluteExpiresAt.getTime());
    });

    it('logout revokes the session and clears cookies', async () => {
      const signIn = await agent.post('/api/auth/signin').send(validUser).expect(200);
      const refreshCookie = cookiePair(signIn, 'refresh_token');
      const accessCookie = cookiePair(signIn, 'access_token');

      const res = await agent.post('/api/auth/logout').expect(204);
      expect(findCookie(res, 'access_token')).toMatch(/Expires=Thu, 01 Jan 1970/);

      await agent.get('/api/users/me').expect(401);
      // A copied access token stops working immediately, not when it expires.
      await request(app.getHttpServer())
        .get('/api/users/me')
        .set('Cookie', accessCookie)
        .expect(401);
      await request(app.getHttpServer())
        .post('/api/auth/refresh')
        .set('Cookie', refreshCookie)
        .expect(401);
    });
  });

  describe('request body errors', () => {
    it('answers an oversized JSON body with 413, not 500', async () => {
      const res = await agent
        .post('/api/auth/signin')
        .set('Content-Type', 'application/json')
        .send(JSON.stringify({ email: 'a'.repeat(20_000), password: 'x' }))
        .expect(413);
      expect(res.body).toMatchObject({ statusCode: 413, message: 'Request body is too large' });
    });

    it('refuses a form body (JSON only) with 415, whatever its size', async () => {
      await agent
        .post('/api/auth/signin')
        .type('form')
        .send(`email=${'a'.repeat(20_000)}`)
        .expect(415);
    });

    it('answers malformed JSON with 400 and no parser internals', async () => {
      const res = await agent
        .post('/api/auth/signin')
        .set('Content-Type', 'application/json')
        .send('{bad')
        .expect(400);
      expect(res.body.message).toBe('Malformed JSON request body');
    });
  });

  describe('health', () => {
    it.each(['/api/health', '/api/health/ready'])('%s reports MongoDB as up', async (path) => {
      const res = await agent.get(path).expect(200);
      expect(res.body.status).toBe('ok');
      expect(res.body.info.mongodb.status).toBe('up');
    });

    it('/api/health/live checks no dependency', async () => {
      const res = await agent.get('/api/health/live').expect(200);
      expect(res.body).toMatchObject({ status: 'ok', info: {} });
    });
  });
});
