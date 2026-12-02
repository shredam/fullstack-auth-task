# Full Stack Auth: NestJS + MongoDB + React

A production-minded sign up / sign in module.

- **API**: NestJS 11, MongoDB (Mongoose), argon2id, httpOnly cookie sessions with rotating refresh tokens, Swagger docs, structured logging, rate limiting, health check.
- **Web**: React 19 + TypeScript + Vite + Tailwind CSS v4, react-hook-form, TanStack Query, React Router.
- **Shared**: one package with the zod validation rules used by **both** the API and the forms, so they cannot drift apart.

---

## Quick start (Docker, recommended)

Requires Docker.

```bash
docker compose up --build
```

| URL                              | What                                       |
| -------------------------------- | ------------------------------------------ |
| http://localhost:8080            | Web app (nginx, proxies `/api` to the API) |
| http://localhost:8080/api/docs   | Swagger / OpenAPI docs                     |
| http://localhost:8080/api/health | Health check (MongoDB ping)                |

> The API port is deliberately not published: nginx is the only way in, because the API trusts nginx's `X-Forwarded-For` for rate limiting. A directly reachable API would let clients fake their IP.

> The compose file ships a local-only default `JWT_ACCESS_SECRET`. For anything beyond local evaluation, copy `.env.example` to `.env` and set a real secret.

## Local development

Requires Node.js 22+ and a MongoDB instance (for example `docker run -d -p 27017:27017 mongo:8`).

```bash
npm install
cp apps/api/.env.example apps/api/.env   # adjust if needed
npm run dev
```

- Web: http://localhost:5173 (Vite proxies `/api` to `http://localhost:3000`)
- API: http://localhost:3000/api, docs at http://localhost:3000/api/docs

## Scripts (run from the repo root)

| Script              | Description                                                     |
| ------------------- | --------------------------------------------------------------- |
| `npm run dev`       | Shared package (watch), API (watch) and web dev server together |
| `npm run build`     | Build all workspaces                                            |
| `npm test`          | Unit/component tests (shared, API, web)                         |
| `npm run test:e2e`  | API end-to-end tests against an in-memory MongoDB               |
| `npm run lint`      | ESLint across the repo                                          |
| `npm run typecheck` | TypeScript checks for all workspaces                            |
| `npm run format`    | Prettier                                                        |

A Husky pre-commit hook runs ESLint and Prettier on staged files. GitHub Actions (`.github/workflows/ci.yml`) runs format check, lint, typecheck, unit tests, e2e tests, build and a Docker image build on every push and PR.

## Project structure

```
.
├── apps/
│   ├── api/                  NestJS API
│   │   ├── src/
│   │   │   ├── auth/         sign up/in, refresh, logout, guard, sessions, cookies
│   │   │   ├── users/        user schema/service, protected GET /users/me
│   │   │   ├── health/       terminus health check
│   │   │   ├── config/       zod-validated environment (fails fast)
│   │   │   ├── common/       zod validation pipe, global exception filter, swagger helper
│   │   │   ├── app.setup.ts  helmet, cookies, CORS, prefix, Swagger (shared with e2e tests)
│   │   │   └── main.ts
│   │   └── test/             e2e tests (supertest + mongodb-memory-server)
│   └── web/                  React app
│       └── src/
│           ├── components/   UI primitives (TextField, PasswordField, Button...)
│           ├── features/auth pages, route guards, password strength meter, hooks
│           ├── features/app  application page
│           └── lib/          fetch wrapper (refresh-on-401), query client, form errors
├── packages/shared/          zod schemas, password rules, shared types
├── docker-compose.yml
└── .github/workflows/ci.yml
```

## API

Base path: `/api`. Errors always have the shape `{ statusCode, message, errors?, path, timestamp }`, where `errors` is a `field -> messages[]` map for validation failures.

| Method | Path            | Auth           | Description                                                                       |
| ------ | --------------- | -------------- | --------------------------------------------------------------------------------- |
| POST   | `/auth/signup`  | none           | Create account `{ email, name, password }`, sets session cookies. 201 / 400 / 409 |
| POST   | `/auth/signin`  | none           | `{ email, password }`, sets session cookies. 200 / 401                            |
| POST   | `/auth/refresh` | refresh cookie | Rotates tokens. 204 / 401                                                         |
| POST   | `/auth/logout`  | refresh cookie | Revokes the session, clears cookies. 204                                          |
| GET    | `/users/me`     | access cookie  | **Protected**: returns the current user. 200 / 401                                |
| GET    | `/health`       | none           | MongoDB health                                                                    |

### Validation rules (shared by API and web)

- **Email**: valid format, trimmed and lowercased (so `Jane@X.com` and `jane@x.com` are the same account).
- **Name**: 3 to 50 characters after trimming.
- **Password**: 8 to 128 characters, at least one letter, one number and one special character.

## Security decisions

- **Passwords** are hashed with **argon2id**. The hash is `select: false` in Mongoose and users are mapped to an explicit `PublicUser` DTO, so it can never be serialized by accident.
- **No user enumeration on sign in**: unknown email and wrong password return the same `401 Invalid email or password`, and a dummy argon2 verification runs for unknown emails so response times match. (Sign up must reveal duplicates with a 409; email verification would be the next step to close that.)
- **Tokens never touch JavaScript**: both tokens are `httpOnly`, `SameSite=Lax` cookies (`Secure` in production).
  - Access token: JWT (HS256, algorithm pinned), 15 minutes.
  - Refresh token: an opaque random secret scoped to `Path=/api/auth`. Only its SHA-256 hash is stored in a `sessions` collection with a TTL index. It is **rotated on every refresh** with an atomic compare-and-swap, and replaying an old token revokes the session (theft detection). A token rotated in the last 30 seconds is accepted from concurrent requests (two tabs refreshing at once) and earns only a new access token, never a new refresh token. Sessions slide by 7 days on each refresh but never live past an absolute 30 days. Logout deletes the session server-side.
- **CSRF**: SameSite=Lax cookies + JSON-only endpoints + a strict CORS allow-list. In production the web app and API share one origin through nginx.
- **Hardening**: helmet, a 10 kb body limit (413 when exceeded), rate limiting on `/auth/*` (10 requests/min per IP by default), a CSP and security headers on every page nginx serves, an env schema that refuses to boot with a weak or missing JWT secret, and log redaction of cookies, authorization headers and passwords.
- **Immediate revocation**: protected routes check that the access token's session still exists (one indexed lookup per request), so logout and theft detection take effect at once instead of when the 15-minute access token expires.

## Environment variables (API)

See [`apps/api/.env.example`](apps/api/.env.example). All are validated at startup.

| Variable                                    | Default                 | Notes                                       |
| ------------------------------------------- | ----------------------- | ------------------------------------------- |
| `MONGODB_URI`                               | required                | `mongodb://` or `mongodb+srv://`            |
| `JWT_ACCESS_SECRET`                         | required                | at least 32 characters                      |
| `JWT_ACCESS_TTL_SECONDS`                    | `900`                   |                                             |
| `REFRESH_TOKEN_TTL_DAYS`                    | `7`                     | sliding: extended on every refresh          |
| `SESSION_MAX_LIFETIME_DAYS`                 | `30`                    | absolute cap, `>= REFRESH_TOKEN_TTL_DAYS`   |
| `REFRESH_TOKEN_REUSE_GRACE_SECONDS`         | `30`                    | concurrent-refresh window (0 to 300)        |
| `CORS_ORIGIN`                               | `http://localhost:5173` | comma-separated list                        |
| `COOKIE_SECURE`                             | `true` in production    | set `false` only for plain-HTTP local use   |
| `TRUST_PROXY`                               | `false`                 | `true` only if the proxy is the sole way in |
| `RATE_LIMIT_TTL_SECONDS` / `RATE_LIMIT_MAX` | `60` / `10`             | applies to `/auth/*`                        |
| `LOG_LEVEL`                                 | `info`                  | pino levels or `silent`                     |
| `SWAGGER_ENABLED`                           | `true`                  |                                             |
| `PORT`, `NODE_ENV`                          | `3000`, `development`   |                                             |

## Testing

- `packages/shared`: schema and password rule tests (Vitest).
- `apps/api`: unit tests for `AuthService` (hashing, generic errors, compare-and-swap rotation, the concurrent-refresh grace window, reuse detection, absolute expiry, logout), the JWT guard, the exception filter, the body-parser error mapping, the validation pipe, `UsersService` and the env schema. E2e tests boot the real app with the production middleware stack against an in-memory MongoDB. They cover validation for every rule, case-insensitive duplicate emails, cookie flags, the protected endpoint, refresh rotation and reuse, two tabs refreshing at once, immediate revocation on logout, 413 and malformed JSON, rate limiting (including spoofed `X-Forwarded-For`) and health.
- `apps/web`: component tests (Vitest + Testing Library) for sign up and sign in (client validation, server, rate-limit and network errors), the strength meter, route guards (including the server-down state), refresh-on-401 with a shared refresh request, logout success and failure, the post-sign-in redirect, the retry policy and form error mapping.

## AI usage

See [AI.md](AI.md).
