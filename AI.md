# AI usage

I built this with **Claude Code** (Claude Opus 5.5) as a pair programmer. The AI wrote most of the code; I owned the decisions, the scope and the review. This file records what was generated, what worked, and what had to be corrected.

## Workflow

1. **Analyse, ask, then plan.** My first prompt was to analyse the task PDF and _ask me questions before creating a plan_. The AI came back with a requirements breakdown and four multiple-choice decisions. I chose:
   - React + Vite + Tailwind (over MUI / Vue)
   - httpOnly cookie sessions with refresh tokens (over a bearer token in memory or a JWT in localStorage)
   - an npm-workspaces monorepo with a shared validation package (over two standalone folders)
   - bonus scope: tests, Swagger, CI, Docker + logging, health check, pre-commit hooks, password strength meter
2. **Written plan, approved before coding**: layout, endpoints, security model, test plan and verification steps.
3. **Build in vertical slices with a commit per slice**: tooling + shared package, then API + tests, then web + tests, then Docker/CI, then docs. Each slice was typechecked, linted and tested before committing.

## What was AI-generated

Essentially all code and config, then reviewed and verified by running it:

- Workspace tooling (TS configs, ESLint flat config, Prettier, Husky, lint-staged)
- Shared zod schemas and password rules
- NestJS modules: config validation, users, auth (service, controller, cookies, guard), health, exception filter, zod validation pipe, Swagger wiring
- React app: API client, hooks, route guards, pages, UI components, strength meter
- All tests, Dockerfiles, nginx config, compose file, CI workflow, README

## Prompts and approaches that worked

- **"Analyse the task and ask me before creating the plan."** This forced the trade-offs (auth storage, repo layout, scope) into explicit choices instead of silent defaults.
- **A single source of truth for validation.** Asking for one zod package consumed by the NestJS pipe, the React forms _and_ the Swagger docs (via zod 4's `z.toJSONSchema`) removed a whole class of front/back mismatch bugs.
- **Tests against the real middleware stack.** The e2e tests call the same `configureApp()` as `main.ts`, so helmet, cookies, the prefix and validation are tested as deployed, not a reduced test app.
- **Checking versions before writing code.** Having the AI query the npm registry for current versions and peer dependencies first caught several incompatibilities (below) before any code depended on them.

## What had to be corrected or decided differently

| Issue                           | What happened                                                                                                                                                 | Resolution                                                                                                                                                                                                   |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **NestJS 12 is ESM-only**       | The latest NestJS (12.x) ships `"type": "module"`. Jest, ts-jest and parts of the Nest ecosystem (nestjs-pino peers, etc.) don't support it smoothly yet.     | Chose the **stable NestJS 11 line** (CommonJS). Speed and a reliable test setup mattered more than the newest major.                                                                                         |
| **TypeScript 7 is "latest"**    | ts-jest supports `<7`, typescript-eslint `<6.1`, Nest CLI 11 bundles 5.9.                                                                                     | Pinned **TypeScript ~5.9** repo-wide.                                                                                                                                                                        |
| **Refresh token design**        | The plan initially had a second JWT secret for refresh tokens.                                                                                                | Switched to an **opaque random token** (`<sessionId>.<secret>`), storing only its SHA-256 in a sessions collection. That gives real revocation, rotation and reuse detection, and one less secret to manage. |
| **nestjs-zod vs a custom pipe** | The first plan considered `nestjs-zod`.                                                                                                                       | Wrote a ~20-line `ZodValidationPipe` plus a `zodToOpenApi` helper on zod's native JSON Schema export. Fewer dependencies, full control over the error shape.                                                 |
| **Swagger deep import**         | The generated helper imported `SchemaObject` from `@nestjs/swagger/dist/...`, which `nodenext` module resolution rejects (not in the package `exports`).      | Derived the type from `ApiBody`'s public signature instead.                                                                                                                                                  |
| **e2e env loading**             | The first e2e spec used dynamic `import()` after setting env vars. Under `nodenext` that is a real ESM import and needs file extensions, so typecheck failed. | Moved MongoDB startup and env setup to Jest **`globalSetup`** and used normal static imports.                                                                                                                |
| **ts-jest warning**             | `isolatedModules: false` with `nodenext` triggered TS151002.                                                                                                  | Enabled `isolatedModules`. Type checking stays with `tsc`.                                                                                                                                                   |
| **React Compiler lint**         | `eslint-plugin-react-hooks` flagged react-hook-form's `watch()` as unmemoizable.                                                                              | Replaced it with `useWatch({ control, name })`.                                                                                                                                                              |
| **Tooling hiccups**             | One batch of shell heredocs failed on quoting, and an `npm pkg set` run after `npm install -w` dropped freshly added dependencies.                            | Wrote files directly and re-ran the installs. Caught by checking `package.json` after each install.                                                                                                          |

## How the output was verified

Nothing was accepted on "looks right"; every step was run:

- Every slice: `lint`, `typecheck`, unit tests and e2e tests green before commit.
- `docker compose up --build`, then a curl smoke test through nginx: health, 400 field errors, 201 with cookies, protected `/users/me` returning 401 without a cookie and 200 with one, the generic 401 on a wrong password, Swagger, and the SPA fallback.
- A browser run of the full flow: validation messages, strength meter, sign up, welcome page, reload keeps the session, `document.cookie` is empty (tokens are httpOnly), logout, protected route redirect.
- API container logs show `[REDACTED]` in place of cookies, and never contain a token.

## Second review pass

A whole-repo review (not just a diff) found issues the first passes missed. Two were confirmed with a throwaway e2e test before fixing:

- **Login CSRF**: Nest registers a form-body parser by default, so a cross-site HTML form could sign a victim into the attacker's account despite `SameSite=Lax`. Now JSON-only bodies plus an `Origin` / `Sec-Fetch-Site` check.
- **Session binding**: the guard checked that the token's session existed but not that it belonged to the token's user. Combined with compose's printed default JWT secret, that was an account takeover. The guard now compares the session owner, and compose has no default secret.
- Also fixed: refresh cleared cookies on a 500; the web app treated a failed (429/5xx/offline) refresh as a sign-out; one per-IP limit shared by sign-in and refresh; no per-account limit; query strings echoed in errors; unvalidated client request ids; return path losing query/hash; no cross-tab sign-out; a misleading "Strong" label.
- Added: MongoDB-backed shared rate-limit storage, per-account lockout, an audit log, breached-password checks, liveness/readiness probes, an HTTPS compose override with HSTS, and Playwright tests against the Docker stack.
- Tests caught a bug in the new code itself: the audit schema's union-typed `type` field needed an explicit `type: String`, or the API would have crashed at boot.

## Where AI output needed the most scrutiny

- **Security details**: timing-safe comparison of the refresh token hash, the dummy hash for unknown emails, pinning the JWT algorithm, and log redaction paths. These are easy to get subtly wrong, so each one is covered by a test.
- **Version drift**: the AI's defaults lag behind the registry. Always check `npm view <pkg> version peerDependencies` before committing to a stack.
