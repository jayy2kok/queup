# QueUp — Implementation Roadmap & TODO (`TODO.md`)

> **Workflow Rules (from [AGENTS.md](../AGENTS.md)):**
> - Work on `feature/*` or `bugfix/*` branches (never `main` / `master`).
> - Define `openapi.yaml` contract **before** implementing endpoints.
> - Generate backend DTOs/APIs (Maven OpenAPI generator) and frontend TypeScript clients from `openapi.yaml`.
> - Run lint, style, test, and Docker E2E verification gates before marking milestones complete.

---

## Milestone 0: Planning & Design Completion
- [x] Clarify requirements, NFRs, and non-goals (`docs/requirements.md`)
- [x] Finalize Option 1 Architecture & Decision Log (`docs/architecture.md`)
- [x] Document Data Model & Token Lifecycle (`docs/ERD.md`)
- [x] Define UI/UX Design System & Stitch Prompts (`docs/design.md`)
- [x] Finalize Testing Strategy & Verification Plan (`docs/architecture.md`)
- [x] Generate & review Stitch UI mockups from prompts in `docs/design.md` (10 screens exported in `mockups/`)

---

## Milestone 1: Contract-First OpenAPI & Repo Scaffolding
- [x] Author `openapi.yaml` (OpenAPI 3.1) covering:
  - Auth (`/auth/otp/request`, `/auth/otp/verify`, `GET`/`PUT` `/auth/me`, `/auth/logout`, `/auth/business/register`, `/auth/business/login`)
  - Public Directory & Shop (`/businesses`, `/businesses/{slug}`)
  - Queues & Tokens (`/queues/{id}/tokens`, `/tokens/{id}/rejoin`, `/tokens/{id}/leave`, staff `call-next`, `serve`, `skip`, `recall`, `walk-in`)
  - Appointments (`/businesses/{slug}/slots`, `/appointments`, `/appointments/{id}/check-in`)
  - Live SSE stream (`/queues/{id}/stream`, `/tv/{slug}/stream`)
  - Analytics (`/businesses/me/analytics/daily`)
- [x] Initialize `backend/` (Java 25, Spring Boot 4.x, Maven, Checkstyle Google Java Style, Flyway, OpenAPI Generator)
- [x] Initialize `frontend/` (React, TypeScript, Vite, ESLint/Airbnb, Prettier, `openapi-typescript` client gen, PWA manifest)
- [x] Create root `docker-compose.yml` (`postgres`, `api`, `web`) with health checks

> **Milestone 1 verification status:** openapi.yaml validated (YAML parse, `openapi-typescript`, OpenAPI Generator 7.28.0 `generate-sources` → BUILD SUCCESS). Frontend gate verified locally: `npm run lint`, `npx prettier --check .`, `npm run build`, `npm test` all pass. Docker Compose config is YAML-valid and every `${VAR}` resolves against `.env.example`.
>
> **Verification gates:**
> 1. ✅ Backend `mvn clean compile checkstyle:check test` — **PASSED on JDK 25** (`BUILD SUCCESS`, 0 Checkstyle violations, generated sources compiled under `backend/target/generated-sources/openapi`). Required one fix: added `io.swagger.core.v3:swagger-annotations-jakarta` (2.2.55) to `backend/pom.xml` because generated `@Tag`/`@Schema`/`@Operation` imports were not on the classpath.
> 2. ✅ Docker E2E (`docker-compose up -d --build`) — **PASSED** with the standalone `docker-compose` v5.7.0: `queup-db`, `queup-api`, `queup-web` all `healthy`; API responds at `http://localhost:8080/api/v1/actuator/health` (direct and via the nginx proxy at `http://localhost:5173`); Swagger UI renders the bundled contract at `http://localhost:8080/api/v1/swagger-ui.html`. Note: the `docker compose` subcommand plugin is not installed; `docker-compose` v5.7.0 works in its place.

---

## Milestone 2: Backend Core Implementation (Spring Boot 4.x)
- [x] Flyway migration `V1__init_schema.sql` matching `docs/ERD.md` (including `customer_profile`)
- [x] Foundation infrastructure (`5f62326`): JPA entities/repositories, entry-row locking, JWT/session security (`JwtService`, cookie+bearer filter, principals, BCrypt), `SseBroadcaster`, `TokenLifecycleEvent` publisher, notification dispatch seam, `ApiException` hierarchy + advice, appointment-config columns documented in `docs/ERD.md`
- [x] `auth` module: One-time OTP login, rate limiting, `customer_profile` upsert, 30-day `HttpOnly` cookie + Bearer JWT support (`/auth/me`, `/auth/logout`)
- [x] `business` module: Onboarding, QR slug generation, public directory search (+ `radiusKm` / distance ordering), geo-fence settings
- [x] `queue` module: Atomic daily token numbering (`SELECT ... FOR UPDATE`), Haversine geo-fence check, `callNext` / `serve` / `complete` / `skip` / `recall` / `walk-in` / `rejoin`, SSE broadcaster, one-active-token guard on joins, walk-ins, and appointment check-in
- [x] `appointment` module: Slot scheduling, booking, check-in conversion to `QUEUE_TOKEN`
- [x] `notification` module: `NotificationProvider` interface + `DevMockProvider` + SMS/WhatsApp adapter + deduplication via `notification_log`
- [x] `analytics` module: Daily served/skipped counts and average wait-time queries
- [x] Unit & Testcontainers PostgreSQL integration tests (concurrency, state transitions, skipped re-join, persistent cookie/JWT auth, geo-fencing, contract compliance)

> **Milestone 2 verification status:**
> - ✅ Backend gate on JDK 25: `mvn clean compile checkstyle:check test` → **BUILD SUCCESS**, `Tests run: 100, Failures: 0, Errors: 0, Skipped: 0`, 0 Checkstyle violations.
> - ✅ Docker E2E (`bash /tmp/queup-m2-e2e.sh`, real HTTP against the composed stack) → **PASS=61 FAIL=0**: business onboarding, queue create with appointment config, OTP login + session cookie, `/auth/me`, anonymous 401 JSON, join + post-commit `TURN_APPROACHING`, staff call/serve/complete, walk-in, skip + rejoin, slots/book/check-in (409 `ACTIVE_TOKEN_EXISTS` then `CHECKED_IN`), analytics, directory distance/radius, SSE queue + TV + auth-required 401.
> - **Note (SSE contract deviation):** the OpenAPI generator renders SSE operations as `ResponseEntity<TvSnapshot>` / `ResponseEntity<QueueSnapshot>`, which cannot carry an `SseEmitter`. The SSE endpoints are therefore separate `@RestController` classes (`QueueStreamController`, `StreamingController`) that do not implement the generated `*Api` interfaces; `QueuesController` deliberately does not implement `QueuesApi` either, to avoid an ambiguous mapping. Tracked in `docs/design.md` if the contract needs to change to a proper `text/event-stream` description.

---

## Milestone 3: Frontend PWA & TV Display (React + TypeScript)
- [x] Implement Civic Swiss Ticket CSS tokens & typography (`Space Grotesk`, `JetBrains Mono`, `Plus Jakarta Sans`)
- [x] Customer PWA: Shop Directory, QR Landing, One-Time OTP Login with conditional first-login name capture + `localStorage`/`HttpOnly` session, top-bar display-name editing (`PUT /auth/me`), 1-Tap Queue Join, Live Perforated Ticket (SSE + audio/web alerts + Re-join if Skipped), Appointment Booking
- [x] Business Dashboard: Queue Control Deck (`Call Next`, `Serve`, `Skip`, `Recall`, `+ Walk-in`), Appointment Check-in, Geo-fence & Queue Settings, Printable QR Poster, Daily Analytics
- [x] TV Display Mode (`/tv/:slug`): Fullscreen dark-mode board with masked PII and audio chime

> **Milestone 3 verification status:** All pages committed (`7bc6224` foundation, `839d21e` pages). The 1-Tap join, re-join, geo-fence, appointment booking, control deck, and daily analytics behaviours are exercised end-to-end by the Milestone 4 Playwright suite (8/8 green) and by Vitest/RTL component tests.
>
> **Post-M3 customer profile step:** the login flow was refined to verify OTP first and only then prompt first-time customers for a name, and `PUT /auth/me` + a top-bar edit-name modal were added so customers can change their display name without re-authenticating. Covered by `AuthControllerE2eTest` (`updateMe`) and `LoginPage.test.tsx`/`customer-otp.spec.ts`.

---

## Milestone 4: Verification & Quality Gates
- [x] Backend gate: `mvn clean compile checkstyle:check test`
- [x] Frontend gate: `npm run lint && npx prettier --check .`
- [x] Frontend component tests (Vitest + RTL: SSE snapshot, returning 1-tap join vs. OTP login, geo-fence error, `SKIPPED` re-join)
- [x] Full Docker Compose E2E verification (`docker compose up -d` + automated Playwright E2E covering Business onboarding, Customer OTP login once + 1-tap repeat join, Geo-fence block/allow, Staff Call/Skip/Recall, Skipped Re-join fresh token, Appointment check-in, TV Board PII masking, and Daily Analytics)

> **Milestone 4 verification status:**
> - ✅ Backend gate on JDK 25: `mvn clean compile checkstyle:check test` → BUILD SUCCESS, 0 Checkstyle violations (re-verified after OTP test tunables).
> - ✅ Frontend gate: `npm run lint` (0 problems), `npx prettier --check .` (all clean), `npm run build` (`tsc -b && vite build`) green, `npx vitest run` → 12/12.
> - ✅ E2E: `docker-compose -f docker-compose.yml -f docker-compose.e2e.yml up -d --build` then `cd frontend && npx playwright test` → **8/8 passed** (`analytics`, `appointment-checkin`, `customer-otp`, `geofence`, `onboarding`, `skipped-rejoin`, `staff-queue`, `tv-board`).
> - **Notes:** (1) The e2e overlay activates the `e2e` Spring profile and pins `QUEUP_OTP_DEV_CODE=000000`, relaxing the per-IP OTP budget (default `5`/10min) so a whole suite runs from one IP and the code is deterministic — the fixed code is honored **only** under a `dev`/`e2e` profile, so production stays secure. (2) E2E surfaced a real customer-auth bug (the HTTP client crashed on the OTP request's empty 202 body); fixed in `client.ts`. (3) `docker compose` (v2 plugin) is unavailable — the standalone `docker-compose` v5.x binary is used instead.

---

## Milestone 4.5: Production Deployment Prep (Vercel UI + Coolify API/DB + Tailscale SMS)
- [x] Save approved plan to `docs/plans/prod-deployment-plan.md` and index in `docs/README.md`
- [x] Backend prod hardening: configurable CORS (`QUEUP_CORS_ALLOWED_ORIGINS`), `prod` profile disabling Swagger/OpenAPI, `SameSite` cookie config, fail-fast JWT secret validation, SSE `X-Accel-Buffering: no`, JVM container memory limits, `docker-compose.yml` `QUEUP_JWT_SECRET` mapping
- [x] Generic `SmsTransport` seam + hidden Tailscale-only `AndroidSmsGatewayTransport` (`QUEUP_SMS_PROVIDER=android-gateway`)
- [x] Frontend cross-origin `VITE_API_BASE_URL` + customer Bearer fallback + `vercel.json` + `frontend/.env.example`
- [x] Temporary fixed-OTP opt-in for the pre-SMS-provider live phase (`QUEUP_OTP_ALLOW_DEV_CODE_IN_PROD`, default `false`; `222222` honored in `prod` only when explicitly opted in via `QUEUP_OTP_ALLOW_DEV_CODE_IN_PROD=true`)
- [x] Verify local Docker Compose dev+e2e stack, Playwright E2E, Antigravity code review, and Orca computer-use visual UI verification

---

## Milestone 4.6: Live Production Deployment & Verification (Vercel + Coolify)
- [x] Provision Coolify `queup` (`production`) PostgreSQL 17 (`queup-db`, private network, daily backup schedule) with Flyway migrations (`v2`)
- [x] Deploy Coolify `queup-api` (`https://queup-api.duckdns.org`, `SPRING_PROFILES_ACTIVE=prod`, CORS `https://queup.jm360.in,https://queup-ui.vercel.app`, `SameSite=None; Secure`, Swagger/OpenAPI locked down, temporary `222222` fixed OTP via `QUEUP_OTP_ALLOW_DEV_CODE_IN_PROD=true`, IP OTP limit `5/10min`)
- [x] Configure Coolify host DuckDNS updater (`/home/ubuntu/duckdns/duck.sh` cron) and verify Let's Encrypt TLS certificate on `queup-api.duckdns.org`
- [x] Deploy Vercel `queup` project (`https://queup-ui.vercel.app`) with `VITE_API_BASE_URL=https://queup-api.duckdns.org`
- [x] Attach custom domain `https://queup.jm360.in` (Cloudflare DNS-only CNAME `d1ed9f3c66354ad9.vercel-dns-017.com` → Vercel `queup`), add it to Coolify `QUEUP_CORS_ALLOWED_ORIGINS`, redeploy `queup-api`, and verify CORS (`200 OK`) + live UI (`2026-12-24`)
- [x] Run strict-TLS live E2E production verification (health `200 UP`, Swagger/OpenAPI `401`, CORS preflight, SPA routing, business onboarding & queue creation, `111111` rejection + `222222` login + Bearer persistence, queue join + live SSE, control deck transitions, TV board PII masking)
- [ ] Wire external SMS provider (or Tailscale `android-sms-gateway`) and remove `QUEUP_OTP_ALLOW_DEV_CODE_IN_PROD` / `QUEUP_OTP_DEV_CODE`

## Milestone 4.7: Customer Alert Enhancements (Web Push, OS Notifications, Vibration & Audio)
- [x] Save plan to `docs/plans/web-push-alerts.md` and index in `docs/README.md`
- [x] Add `/push/vapid-public-key` and `/push/subscriptions` (`POST`/`DELETE`) to `openapi.yaml` and regenerate Java/TS types
- [x] Add `V4__web_push_subscriptions.sql`, `PushController`, `WebPushService`, `HttpWebPushTransport`, and `WebPushAlertListener` (`TURN_APPROACHING`, `TOKEN_CALLED`, `TOKEN_RECALLED`, and `TokenSwapEvent` `SWAP_OFFER` / `SWAP_ACCEPTED`)
- [x] Register `/sw.js` with `push` and `notificationclick` handlers, upgrade `audio.ts` (compressor + harmonic overtones + `navigator.vibrate` + audio unlock), and add browser notification permission, Web Push subscription, approaching alert, repeating `CALLED` dismiss, and **Test** button on `LiveTicketPage`
- [x] Verify backend `mvn clean verify`, frontend lint/prettier/build/Vitest, and Docker Compose Playwright E2E

---

## Milestone 5: Future Mobile App (v2)
- [ ] Generate OpenAPI Dart client from `openapi.yaml`
- [ ] Scaffold Flutter mobile client (`flutter-expert`) and verify E2E on `Pixel_9a_jayraj`
