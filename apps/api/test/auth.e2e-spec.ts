import type { INestApplication } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type TestAgent from 'supertest/lib/agent';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';

const validUser = { email: 'Jane.Doe@Example.com', name: 'Jane Doe', password: 'Secr3t!pass' };

function getCookies(res: request.Response): string[] {
  const raw = res.headers['set-cookie'] as unknown;
  return Array.isArray(raw) ? raw : raw ? [raw as string] : [];
}

function findCookie(res: request.Response, name: string): string | undefined {
  return getCookies(res).find((c) => c.startsWith(`${name}=`));
}

describe('Auth (e2e)', () => {
  let app: INestApplication;
  let agent: TestAgent;

  // MongoDB (in-memory) and env vars are prepared in test/global-setup.ts.
  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    const nestApp = moduleRef.createNestApplication<NestExpressApplication>();
    configureApp(nestApp);
    await nestApp.init();
    app = nestApp;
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
      const firstRefresh = findCookie(signIn, 'refresh_token')!.split(';')[0];

      const rotated = await agent.post('/api/auth/refresh').expect(204);
      const secondRefresh = findCookie(rotated, 'refresh_token')!.split(';')[0];
      expect(secondRefresh).not.toBe(firstRefresh);

      // Replaying the old token (e.g. stolen) revokes the whole session...
      await request(app.getHttpServer())
        .post('/api/auth/refresh')
        .set('Cookie', firstRefresh)
        .expect(401);

      // ...so even the latest legitimate token stops working.
      await request(app.getHttpServer())
        .post('/api/auth/refresh')
        .set('Cookie', secondRefresh)
        .expect(401);
    });

    it('logout revokes the session and clears cookies', async () => {
      const signIn = await agent.post('/api/auth/signin').send(validUser).expect(200);
      const refreshCookie = findCookie(signIn, 'refresh_token')!.split(';')[0];

      const res = await agent.post('/api/auth/logout').expect(204);
      expect(findCookie(res, 'access_token')).toMatch(/Expires=Thu, 01 Jan 1970/);

      await agent.get('/api/users/me').expect(401);
      await request(app.getHttpServer())
        .post('/api/auth/refresh')
        .set('Cookie', refreshCookie)
        .expect(401);
    });
  });

  describe('GET /api/health', () => {
    it('reports MongoDB as up', async () => {
      const res = await agent.get('/api/health').expect(200);
      expect(res.body.status).toBe('ok');
    });
  });
});
