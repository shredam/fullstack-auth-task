# Full Stack Auth: NestJS + MongoDB + React

A production-minded sign up / sign in module.

- **API**: NestJS 11, MongoDB (Mongoose), argon2id, httpOnly cookie sessions with rotating refresh tokens, Swagger docs, structured logging, Prometheus metrics, optional Sentry error tracking, rate limiting shared across instances, per-account lockout, an audit log, breached-password checks, liveness/readiness probes.
- **Web**: React 19 + TypeScript + Vite + Tailwind CSS v4, react-hook-form, TanStack Query, React Router.
- **Shared**: one package with the zod validation rules used by **both** the API and the forms, so they cannot drift apart.

---

## Quick start (Docker, recommended)

Requires Docker.

```bash
cp .env.example .env    # then set JWT_ACCESS_SECRET (the command to generate one is in the file)
docker compose up --build
```

| URL                                    | What                                                                |
| -------------------------------------- | ------------------------------------------------------------------- |
| http://localhost:8080                  | Web app (nginx, proxies `/api` to the API)                          |
| http://localhost:8080/api/docs         | Swagger / OpenAPI docs (uncomment `SWAGGER_ENABLED=true` in `.env`) |
| http://localhost:8080/api/health/ready | Readiness (MongoDB ping); `/api/health/live` for liveness           |

> `JWT_ACCESS_SECRET` has no default: compose refuses to start without it, because a secret printed in the repository would let anyone forge sessions.

> `.env.example` sets `COOKIE_SECURE=false` because this stack is plain HTTP. **Delete that line in production**: cookies are then `Secure` (compose defaults to `true`), and the API logs a startup warning while an unsafe setting (insecure cookies, public Swagger) is active with `NODE_ENV=production`.

> The API port is deliberately not published: nginx is the only way in, because the API trusts nginx's `X-Forwarded-For` for rate limiting. A directly reachable API would let clients fake their IP.

### HTTPS

`docker-compose.tls.yml` makes nginx terminate TLS, redirect HTTP to HTTPS, send HSTS and turns on `Secure` cookies.

```bash
mkdir -p certs
openssl req -x509 -newkey rsa:2048 -nodes -days 30 -subj "/CN=localhost" \
  -addext "subjectAltName=DNS:localhost" -keyout certs/tls.key -out certs/tls.crt
docker compose -f docker-compose.yml -f docker-compose.tls.yml up --build
```

Then open https://localhost (accept the self-signed certificate). For a real host name, use a real certificate (for example from Let's Encrypt), set `CORS_ORIGIN=https://your.host` in `.env`, and point `TLS_CERT_DIR` at the certificate folder. HSTS (2 years, `includeSubDomains`) is sent for every host except `localhost`, because HSTS applies to all ports of a host and would break other local dev servers. Behind a load balancer that terminates TLS, use the plain `docker-compose.yml`, let the load balancer send HSTS, and set `TRUST_PROXY=2`.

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

| Script                 | Description                                                     |
| ---------------------- | --------------------------------------------------------------- |
| `npm run dev`          | Shared package (watch), API (watch) and web dev server together |
| `npm run build`        | Build all workspaces                                            |
| `npm test`             | Unit/component tests (shared, API, web)                         |
| `npm run test:e2e`     | API end-to-end tests against an in-memory MongoDB               |
| `npm run test:browser` | Playwright tests against the running Docker stack (see Testing) |
| `npm run lint`         | ESLint across the repo                                          |
| `npm run typecheck`    | TypeScript checks for all workspaces                            |
| `npm run format`       | Prettier                                                        |

A Husky pre-commit hook runs ESLint and Prettier on staged files. GitHub Actions (`.github/workflows/ci.yml`) runs format check, lint, typecheck, unit tests, e2e tests and build, then builds the Docker stack and runs the Playwright tests against it, on every push and PR.

## Project structure

```
.
├── apps/
│   ├── api/                  NestJS API
│   │   ├── src/
│   │   │   ├── auth/         sign up/in, refresh, logout, guard, cookies, lockout, breached passwords
│   │   │   ├── audit/        security audit log (audit_events collection)
│   │   │   ├── rate-limit/   MongoDB-backed throttler storage shared by all instances
│   │   │   ├── users/        user schema/service, protected GET /users/me
│   │   │   ├── sessions/     session schema (one per signed-in device)
│   │   │   ├── health/       liveness and readiness probes
│   │   │   ├── metrics/      Prometheus metrics (HTTP, security events, process), private scrape port
│   │   │   ├── observability/ Sentry error tracking with request data scrubbed
│   │   │   ├── config/       zod-validated environment (fails fast)
│   │   │   ├── common/       validation pipe, exception filter, CSRF / JSON-only middleware, swagger helper
│   │   │   ├── app.setup.ts  helmet, cookies, CSRF checks, CORS, prefix, Swagger (shared with e2e tests)
│   │   │   ├── instrument.ts error tracking, loaded before everything else
│   │   │   └── main.ts
│   │   └── test/             e2e tests (supertest + mongodb-memory-server)
│   └── web/                  React app
│       ├── nginx/            nginx configs: HTTP, HTTPS, shared locations, security headers
│       └── src/
│           ├── components/   UI primitives (TextField, PasswordField, Button...)
│           ├── features/auth pages, route guards, password strength meter, hooks
│           ├── features/app  application page
│           └── lib/          fetch wrapper (refresh-on-401), cross-tab auth channel, query client, form errors
├── packages/shared/          zod schemas, password rules, shared types
├── e2e/                      Playwright browser tests
├── docker-compose.yml        full stack over HTTP
├── docker-compose.tls.yml    HTTPS override
└── .github/workflows/ci.yml
```

## API

Base path: `/api`. Errors always have the shape `{ statusCode, message, errors?, path, timestamp }`, where `errors` is a `field -> messages[]` map for validation failures. Request bodies must be JSON (`415` otherwise), and state-changing requests from a foreign origin get `403`.

| Method | Path            | Auth           | Description                                                                                  |
| ------ | --------------- | -------------- | -------------------------------------------------------------------------------------------- |
| POST   | `/auth/signup`  | none           | Create account `{ email, name, password }`, sets session cookies. 201 / 400 / 409 / 429      |
| POST   | `/auth/signin`  | none           | `{ email, password }`, sets session cookies. 200 / 401 / 429 (rate limit or account lockout) |
| POST   | `/auth/refresh` | refresh cookie | Rotates tokens. 204 / 401 / 429                                                              |
| POST   | `/auth/logout`  | refresh cookie | Revokes the session, clears cookies. 204                                                     |
| GET    | `/users/me`     | access cookie  | **Protected**: returns the current user. 200 / 401                                           |
| GET    | `/health/live`  | none           | Liveness: the process is up (no dependency checked)                                          |
| GET    | `/health/ready` | none           | Readiness: MongoDB reachable. `/health` is an alias                                          |

### Validation rules (shared by API and web)

- **Email**: valid format, trimmed and lowercased (so `Jane@X.com` and `jane@x.com` are the same account).
- **Name**: 3 to 50 characters after trimming.
- **Password**: 8 to 128 characters, at least one letter, one number and one special character, and not in a known data breach. The strength meter only calls a password "Strong" at 12+ characters.

## Security decisions

- **Passwords** are hashed with **argon2id**. The hash is `select: false` in Mongoose and users are mapped to an explicit `PublicUser` DTO, so it can never be serialized by accident.
- **Breached passwords** are refused at sign-up using Have I Been Pwned's Pwned Passwords with k-anonymity: only the first 5 characters of the password's SHA-1 leave the server, responses are padded, and the match happens locally. If the service is slow or down, sign-up is allowed and a warning is logged (fail open).
- **No user enumeration on sign in**: unknown email and wrong password return the same `401 Invalid email or password`, and a dummy argon2 verification runs for unknown emails so response times match.
- **Sign up does reveal existing emails** (`409`), deliberately: without email verification there is no way to complete a sign-up for an existing address without telling the user. It is rate limited per IP. Email verification ("if this address is new, check your inbox") is the step that would close it.
- **Tokens never touch JavaScript**: both tokens are `httpOnly`, `SameSite=Lax` cookies (`Secure` in production).
  - Access token: JWT (HS256, algorithm pinned), 15 minutes.
  - Refresh token: an opaque random secret scoped to `Path=/api/auth`. Only its SHA-256 hash is stored in a `sessions` collection with a TTL index. It is **rotated on every refresh** with an atomic compare-and-swap, and replaying an old token revokes the session (theft detection). A token rotated in the last 30 seconds is accepted from concurrent requests (two tabs refreshing at once) and earns only a new access token, never a new refresh token. Sessions slide by 7 days on each refresh but never live past an absolute 30 days. Logout deletes the session server-side.
- **Immediate revocation**: protected routes check that the access token's session still exists **and belongs to the token's user** (one indexed lookup per request), so logout and theft detection take effect at once, and a token can never pair one user id with another user's session.
- **CSRF**: `SameSite=Lax` cookies are not enough on their own (an HTML form on another site can still post a sign-in and log the victim into the attacker's account). So the API also:
  - accepts **only JSON bodies** (`415` for form or text bodies), which a cross-site form cannot send without a CORS preflight;
  - rejects state-changing requests whose `Origin` is neither the API's own origin nor in `CORS_ORIGIN`, and requests marked `Sec-Fetch-Site: cross-site` (`403`).
- **Rate limiting** (per IP, stored in MongoDB so all API instances share the counters and restarts don't reset them):
  - sign in / sign up: 10 requests/min;
  - refresh / logout: 60 requests/min, on a separate counter, so a busy sign-in limit never logs anyone out.
- **Per-account lockout**: 10 failed sign-ins for one email within 15 minutes, from any number of IPs, lock sign-in for that email for 15 minutes (`429`). Unknown emails are counted the same way, so a lockout reveals nothing; a successful sign-in resets the count. (An attacker can deliberately lock a known account for 15 minutes; that is the usual trade-off, kept short.)
- **Audit log**: sign-ups, successful and failed sign-ins, lockouts, logouts and refresh-token reuse are written to an `audit_events` collection (user id, session id, attempted email, IP, user agent; never passwords or tokens), kept for 90 days by a TTL index. Writing an audit event can never fail the request; a failed write is logged as an error.
- **Hardening**: helmet, a 10 kb body limit (413 when exceeded), a CSP and other security headers on every page nginx serves, HSTS over HTTPS, an env schema that refuses to boot with a weak or missing JWT secret, Swagger off by default in production, log redaction of cookies, authorization headers and passwords, client request ids accepted only when well-formed, and error bodies that never echo query strings.
- **The web app** never treats "could not refresh" (offline, 429, 5xx) as "signed out": it shows an error with a retry. Signing in or out in one tab is mirrored in the other tabs (BroadcastChannel), and the session is re-checked when the user returns to a tab.

## Observability

- **Logs**: structured JSON (pino) with a request id on every line (`x-request-id`, echoed back), credentials redacted.
- **Metrics**: Prometheus format at `GET /metrics` on a **separate port** (`METRICS_PORT`, default `9464`), so they are never reachable through nginx or the public API. In compose, scrape `http://api:9464/metrics` from the same network; never publish that port.
  - `http_requests_total` and `http_request_duration_seconds` by method, **route template** (never the raw URL, so label cardinality stays bounded) and status, including requests rejected by the CSRF / JSON-only checks;
  - `auth_events_total{type}`: every audit event (`signin.failed`, `signin.locked`, `session.reuse_detected`...), handy for alerts on brute force or token theft;
  - Node.js process metrics (CPU, memory, event loop lag, GC).
- **Error tracking**: set `SENTRY_DSN` to send unhandled errors (500s, startup failures, crashes) to Sentry. Expected errors (4xx, health 503) are not sent. The SDK is configured to collect no request or response bodies, cookies, credential headers, query strings, database queries or user details, and a `beforeSend` hook strips them again as a last line of defence.

## Environment variables (API)

See [`apps/api/.env.example`](apps/api/.env.example). All are validated at startup.

| Variable                                                     | Default                       | Notes                                                                     |
| ------------------------------------------------------------ | ----------------------------- | ------------------------------------------------------------------------- |
| `MONGODB_URI`                                                | required                      | `mongodb://` or `mongodb+srv://`                                          |
| `JWT_ACCESS_SECRET`                                          | required                      | at least 32 characters                                                    |
| `JWT_ACCESS_TTL_SECONDS`                                     | `900`                         |                                                                           |
| `REFRESH_TOKEN_TTL_DAYS`                                     | `7`                           | sliding: extended on every refresh                                        |
| `SESSION_MAX_LIFETIME_DAYS`                                  | `30`                          | absolute cap, `>= REFRESH_TOKEN_TTL_DAYS`                                 |
| `REFRESH_TOKEN_REUSE_GRACE_SECONDS`                          | `30`                          | concurrent-refresh window (0 to 300)                                      |
| `CORS_ORIGIN`                                                | `http://localhost:5173`       | comma-separated; also the cross-site request allow-list                   |
| `COOKIE_SECURE`                                              | `true` in production          | `false` only for plain-HTTP local use (warns in production)               |
| `TRUST_PROXY`                                                | `false`                       | number of proxies in front (`true` = 1); only if they are the sole way in |
| `RATE_LIMIT_TTL_SECONDS` / `RATE_LIMIT_MAX`                  | `60` / `10`                   | per IP, sign in and sign up                                               |
| `RATE_LIMIT_SESSION_TTL_SECONDS` / `RATE_LIMIT_SESSION_MAX`  | `60` / `60`                   | per IP, refresh and logout                                                |
| `SIGNIN_LOCKOUT_MAX_FAILURES` / `SIGNIN_LOCKOUT_MINUTES`     | `10` / `15`                   | per account                                                               |
| `AUDIT_LOG_RETENTION_DAYS`                                   | `90`                          |                                                                           |
| `BREACHED_PASSWORD_CHECK`                                    | `true` (`false` in tests)     | fails open if the service is unreachable                                  |
| `BREACHED_PASSWORD_API_URL` / `BREACHED_PASSWORD_TIMEOUT_MS` | HIBP / `2000`                 |                                                                           |
| `LOG_LEVEL`                                                  | `info`                        | pino levels or `silent`                                                   |
| `SWAGGER_ENABLED`                                            | `true`, `false` in production | warns at startup if `true` in production                                  |
| `METRICS_ENABLED` / `METRICS_PORT`                           | `true` / `9464`               | private scrape port, must differ from `PORT`                              |
| `SENTRY_DSN`                                                 | unset (off)                   | error tracking                                                            |
| `SENTRY_ENVIRONMENT` / `SENTRY_RELEASE`                      | `NODE_ENV` / unset            |                                                                           |
| `PORT`, `NODE_ENV`                                           | `3000`, `development`         |                                                                           |

## Testing

- `packages/shared`: schema and password rule tests (Vitest).
- `apps/api` unit tests: `AuthService` (hashing, generic errors, breached passwords, lockout, audit events, compare-and-swap rotation, the concurrent-refresh grace window, reuse detection, absolute expiry, logout), the JWT guard (including a forged `sub`), the CSRF / JSON-only middleware, the breached-password client, the audit service, the exception filter, the body-parser error mapping, the validation pipe, `UsersService`, the env schema and production warnings, and the Sentry setup and scrubbing.
- `apps/api` e2e tests boot the real app with the production middleware stack against an in-memory MongoDB: validation, duplicates, cookie flags, the protected endpoint, refresh rotation and reuse, two tabs refreshing at once, logout, 413/415/malformed JSON, health probes, login CSRF (form, `text/plain`, foreign `Origin`, cross-site logout), a forged access token, cookies kept on a refresh server error, the audit trail, request ids, breached passwords (against a local stand-in for the HIBP API), per-account lockout across IPs, rate limits shared by two API instances, the separate refresh limit, spoofed `X-Forwarded-For`, the MongoDB throttler storage itself (windows, blocks, concurrency), and the metrics (route templates, CSRF rejections, security events, the private scrape port).
- `apps/web`: component tests (Vitest + Testing Library) for sign up and sign in, the strength meter, route guards (server-down and rate-limited states, return to the exact page), refresh-on-401 with a shared refresh request and a refresh that fails without signing out, cross-tab sign-in/sign-out, logout success and failure, redirect safety, the retry policy and form error mapping.
- `e2e` (Playwright, Chromium) against the full Docker stack through nginx: sign up / reload / log out / sign in, generic errors, duplicate email, client validation, return path, sign-out and sign-in mirrored across tabs, cookie flags, security headers, a login CSRF attempt from another origin, cross-origin reads, health probes.

```bash
docker compose up --build --wait     # with JWT_ACCESS_SECRET set; RATE_LIMIT_MAX=1000 avoids 429s
npx playwright install chromium      # once
npm run test:browser                 # E2E_BASE_URL defaults to http://localhost:8080
```

## AI usage

See [AI.md](AI.md).
