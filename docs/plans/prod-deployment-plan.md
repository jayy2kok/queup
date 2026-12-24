# Production Deployment Plan — QueUp (Vercel UI + Coolify Backend & PostgreSQL)

## Goal Description

Deploy QueUp to production with:
- **Frontend (`frontend/`)** deployed to **Vercel** (`https://<app>.vercel.app`), serving the React 19 + TypeScript + Vite PWA.
- **Backend (`backend/`)** deployed to **Coolify** as a standalone Dockerfile Application (`backend/Dockerfile` built from repo root) behind Coolify's reverse proxy (`https://api.<coolify-domain>`).
- **Database** deployed to **Coolify** as a **Managed PostgreSQL 17** service on Coolify's private network, with Flyway running `V1__init_schema.sql` automatically on API boot.
- **Production Hardening & Generic Pluggable SMS Transport**:
  - Cross-site auth (`*.vercel.app` -> Coolify domain) using `SameSite=None; Secure` cookies **plus** a cross-origin customer Bearer token fallback so auth and SSE work reliably even on Safari/iOS and strict browsers that block third-party cookies.
  - Configurable CORS allowlist in Spring Security.
  - Startup JWT secret enforcement & disabled Swagger/OpenAPI endpoints under a `prod` Spring profile.
  - **Generic `SmsTransport` Interface**: Decouples `SmsProvider` (`channel = "sms"`) from any specific vendor (Twilio, MSG91, Vonage, AWS SNS, etc.) so any future SMS provider can be plugged in later without touching the main application.
  - **Test-phase Phone SMS Gateway (`capcom6/android-sms-gateway`)**: Implemented as a **package-private, property-gated** `SmsTransport` inside `com.queup.notification`—completely hidden from the rest of the application—and strictly restricted to **Tailscale** addresses (`100.64.0.0/10`, `fd7a:115c:a1e0::/48`, or `*.ts.net`).

---

## Architecture & Topology

```mermaid
flowchart LR
    subgraph Clients["Client Browsers & TV Displays"]
        PWA["Customer PWA & Business Dashboard\n(https://<app>.vercel.app)"]
        TV["TV Display (/tv/:slug)\n(https://<app>.vercel.app)"]
    end

    subgraph Vercel["Vercel Edge / Static CDN"]
        VSTATIC["Static Vite Build + SPA Fallback\n(/index.html, /assets/*, /sw.js)"]
    end

    subgraph Coolify["Coolify Server (Private Docker Network)"]
        PROXY["Coolify Reverse Proxy (Traefik/Caddy)\nTLS Termination + SSE No-Buffer"]
        API["queup-api (Spring Boot 4.2 / Java 25)\nPort 8080 · Context /api/v1 · Profile: prod"]
        DB[("Managed PostgreSQL 17\nACID State + Flyway + Automated Backups")]
    end

    subgraph TestPhase["Test Phase (Private Tailscale Only)"]
        PHONE["Your Android Phone\ncapcom6/android-sms-gateway :8080\n(100.64.0.0/10 / *.ts.net)"]
    end

    FUTURE["Future SMS Provider\n(Any SmsTransport bean:\nTwilio, MSG91, SNS, etc.)"]

    PWA & TV -->|"1. HTTPS Static Assets"| VSTATIC
    PWA -->|"2. Direct HTTPS REST + SSE\n(CORS + Bearer JWT + Cookie)"| PROXY
    TV -->|"3. Direct HTTPS Public SSE\n(CORS)"| PROXY
    PROXY -->|"HTTP :8080\n(X-Forwarded-*)"| API
    API -->|"JDBC :5432\n(Private Network)"| DB
    API -.->|"Tailnet HTTP Basic Auth\n(QUEUP_SMS_PROVIDER=android-gateway)"| PHONE
    API -.->|"Future SmsTransport\n(QUEUP_SMS_PROVIDER=<vendor>)"| FUTURE
```

### Why Direct API Calls Instead of Vercel Rewrites?
QueUp relies on long-lived Server-Sent Events (`/api/v1/queues/{id}/stream` and `/api/v1/tv/{slug}/stream`). Vercel edge/serverless rewrites enforce proxy timeouts (10–60s) and can buffer streaming responses, causing continuous disconnects. Pointing the Vercel build directly at `https://api.<coolify-domain>` via `VITE_API_BASE_URL` keeps SSE streams persistent with 15-second server heartbeats.

### Why Customer Bearer Fallback Alongside `SameSite=None; Secure`?
Because `*.vercel.app` and your Coolify API domain are **cross-site** (different eTLD+1), modern browsers (Safari/iOS ITP, Brave, Chrome Incognito) frequently block third-party `SameSite=None` cookies.
- `AuthController#verifyOtp` already returns `accessToken` in the JSON body (`AuthResponse`).
- `QueUpAuthenticationFilter` already authenticates `Authorization: Bearer <jwt>` for `CUSTOMER` tokens ahead of cookies.
- `frontend/src/lib/sse.ts` already includes `openTokenStream` (`fetch` + `ReadableStream` + `Last-Event-ID` with `Authorization: Bearer`).

When `VITE_API_BASE_URL` is non-empty (Vercel production), the frontend stores the customer `accessToken` in `localStorage` (`queup.customerToken`), sends it via `Authorization: Bearer`, and passes it to `useQueueStream`. When `VITE_API_BASE_URL` is empty (local Vite dev / Docker Compose Nginx), it preserves the existing pure `HttpOnly` cookie flow unchanged.

### How `android-sms-gateway` Stays Hidden, Tailscale-Only & Vendor-Neutral
1. **Generic Seam (`SmsTransport`) + Hidden Implementation**:
   - `OtpService` and `TurnAlertListener` / `TurnAlertDeliveryService` only call `NotificationDispatcher.send(NotificationOutbound)`—they remain 100% unaware of SMS transports.
   - `SmsProvider` (`channel() = "sms"`) formats the message via `NotificationMessageFormatter` and routes to whichever `SmsTransport` bean matches `queup.notification.sms.provider` (`QUEUP_SMS_PROVIDER`).
   - `AndroidSmsGatewayTransport` is **package-private** inside `com.queup.notification` (`class AndroidSmsGatewayTransport implements SmsTransport`) and gated by `@ConditionalOnProperty(name = "queup.notification.sms.provider", havingValue = "android-gateway")`.
   - Unless `QUEUP_SMS_PROVIDER=android-gateway` is explicitly set, the bean is **never created in the Spring context**, and `SmsProvider` fails loudly with an explicit "no SMS transport configured" error (matching the existing M2 contract) until you plug in your chosen production `SmsTransport` bean (Twilio, MSG91, AWS SNS, etc.).
   - Because `notification_log.channel` always records `"sms"`, switching providers later requires zero DB migrations, zero frontend changes, and zero changes to `OtpService` or `TurnAlertListener`.
2. **Enforced Tailscale-Only Activation**:
   - At bean startup, `AndroidSmsGatewayTransport` parses `queup.notification.android-sms-gateway.base-url` and **refuses to start (`IllegalStateException`)** unless the host is:
     - Inside the Tailscale CGNAT IPv4 range **`100.64.0.0/10`** (`100.64.0.0` – `100.127.255.255`), OR
     - Inside the Tailscale IPv6 ULA prefix **`fd7a:115c:a1e0::/48`**, OR
     - A **`*.ts.net`** MagicDNS hostname whose DNS resolution (`InetAddress.getAllByName`) resolves **exclusively** to `100.64.0.0/10` or `fd7a:115c:a1e0::/48` addresses.
   - Any public IP, arbitrary domain, `localhost`, or LAN IP (`192.168.x.x`, `10.x.x.x`) is rejected, and `*.ts.net` DNS resolution is re-verified before each send.

---

## User Review Required

> [!IMPORTANT]
> **Tailscale Connectivity from Coolify Container to Your Phone**
> For `queup-api` inside Coolify to reach `http://<phone-tailscale-ip>:8080/messages`:
> 1. Your Coolify VPS must be connected to the same Tailnet as your Android phone (with **Local Server** enabled in the `capcom6/android-sms-gateway` app).
> 2. If `queup-api` runs on Coolify's standard Docker bridge network, verify the container can reach the phone's `100.x.y.z:8080` IP (Linux `net.ipv4.ip_forward=1` and Docker `FORWARD` chain allowing traffic to `tailscale0`, or attaching a lightweight Tailscale sidecar). Do not expose port `8080` publicly.

> [!WARNING]
> **Vercel Preview Deployments & CORS**
> Each Vercel PR creates a unique `https://<branch>-<hash>.vercel.app` preview URL. Restrict `QUEUP_CORS_ALLOWED_ORIGINS` in Coolify to your exact production origin (`https://<app>.vercel.app`), or use explicit origin patterns if you want preview builds to hit a staging API. Never point Vercel Preview deployments at the production database/API if real customer data is present.

---

## Proposed Changes

### 1. Backend — CORS, Cross-Site Cookies & Production Hardening

#### [MODIFY] application.yml
Add configurable properties with safe local defaults so existing dev/test/Docker behavior is unchanged:
```yaml
queup:
  cors:
    # Comma-separated allowed origins (empty = CORS disabled for same-origin proxy setups).
    allowed-origins: ${QUEUP_CORS_ALLOWED_ORIGINS:}
  api-docs:
    # Controls SecurityConfig permitAll for Swagger/OpenAPI endpoints.
    enabled: ${QUEUP_API_DOCS_ENABLED:true}
  session-cookie:
    name: ${QUEUP_COOKIE_NAME:queup_session}
    secure: ${QUEUP_COOKIE_SECURE:false}
    same-site: ${QUEUP_COOKIE_SAME_SITE:Lax}
  notification:
    default-channel: ${QUEUP_NOTIFICATION_CHANNEL:dev}
    sms:
      # Active SmsTransport bean id (e.g., none, android-gateway, or a future vendor id).
      provider: ${QUEUP_SMS_PROVIDER:none}
    android-sms-gateway:
      # Must be a Tailscale address (100.64.0.0/10, fd7a:115c:a1e0::/48, or *.ts.net).
      base-url: ${QUEUP_ANDROID_SMS_GATEWAY_URL:}
      username: ${QUEUP_ANDROID_SMS_GATEWAY_USERNAME:}
      password: ${QUEUP_ANDROID_SMS_GATEWAY_PASSWORD:}
```

#### [NEW] application-prod.yml
Production profile (`SPRING_PROFILES_ACTIVE=prod`) enforcing secure defaults:
```yaml
springdoc:
  api-docs:
    enabled: false
  swagger-ui:
    enabled: false

queup:
  api-docs:
    enabled: false
  session-cookie:
    secure: true
    same-site: ${QUEUP_COOKIE_SAME_SITE:None}

logging:
  level:
    com.queup: INFO
```

#### [MODIFY] SecurityConfig.java
- Inject `@Value("${queup.cors.allowed-origins:}") List<String> allowedOrigins` and `@Value("${queup.api-docs.enabled:true}") boolean apiDocsEnabled`.
- Enable `.cors(Customizer.withDefaults())` in `securityFilterChain` and define a `CorsConfigurationSource` bean:
  - When `allowedOrigins` (trimmed, non-blank) is non-empty, register `/**` with `allowedOriginPatterns`, `allowCredentials = true`, `allowedMethods = ["GET", "POST", "PATCH", "PUT", "DELETE", "OPTIONS"]`, `allowedHeaders = ["Authorization", "Content-Type", "Accept", "Last-Event-ID"]`, `maxAge = 3600L`.
  - When empty, register no allowed origins (same-origin default).
- Guard `/v3/api-docs/**`, `/swagger-ui.html`, `/swagger-ui/**`, `/openapi.yaml` behind `if (apiDocsEnabled)` so they are locked down in production.

#### [MODIFY] SessionCookieService.java
- Inject `@Value("${queup.session-cookie.same-site:Lax}") String sameSite`.
- Validate `sameSite` (`Strict`, `Lax`, `None`); fail fast with `IllegalStateException` if `None` is configured with `secure=false` (rejected by browsers).
- Use `.sameSite(sameSite)` in both `create(String value)` and `clear()`.

#### [MODIFY] JwtService.java
- Inject `org.springframework.core.env.Environment` and validate:
  - `jwtSecret` byte length is `>= 32` bytes (fail fast at startup instead of at runtime signing).
  - When `prod` profile is active, reject blank secrets or known local defaults (`queup-dev-secret-0123456789abcdefghijklmnopqrstuv`, `dev-only-secret-change-me`).

#### [MODIFY] QueueStreamController.java & StreamingController.java
- Inject `HttpServletResponse` in `streamQueue` / `streamTvBoard` and set `X-Accel-Buffering: no` and `Cache-Control: no-cache, no-transform` so Coolify's reverse proxy forwards SSE frames immediately without buffering.

#### [MODIFY] backend/Dockerfile
- Update `ENTRYPOINT` to `["sh", "-c", "exec java -XX:MaxRAMPercentage=75.0 ${JAVA_OPTS:-} -jar /app/app.jar"]` so the JVM respects container cgroup memory limits on Coolify.

#### [MODIFY] docker-compose.yml
- Fix line 57 (`JWT_SECRET: ${JWT_SECRET}` -> `QUEUP_JWT_SECRET: ${JWT_SECRET}`) so local Docker Compose passes the `.env` JWT secret into `queup.security.jwt-secret`.

---

### 2. Backend — Generic `SmsTransport` Interface & Hidden Tailscale Phone Gateway

#### [NEW] SmsTransport.java
Generic vendor-agnostic SMS transport interface:
```java
package com.queup.notification;

/**
 * Pluggable vendor transport behind {@link SmsProvider}.
 *
 * <p>Implementations register a {@link #providerId()} (selected via
 * {@code queup.notification.sms.provider}) and deliver an already-formatted SMS body, returning a
 * provider reference id for {@code notification_log.provider_ref}.
 */
public interface SmsTransport {

  /** Unique provider identifier (e.g., {@code android-gateway}, {@code twilio}, {@code sns}). */
  String providerId();

  /** Sends an SMS message and returns the provider's message reference id. */
  String sendSms(String recipientPhone, String messageBody);
}
```

#### [NEW] NotificationMessageFormatter.java
Package-private helper inside `com.queup.notification` converting `NotificationOutbound` (`OTP`, `TURN_APPROACHING`, `TOKEN_CALLED`) into concise SMS text:
- `OTP`: `"Your QueUp verification code is <code>. Valid for 5 minutes."`
- `TURN_APPROACHING`: `"QueUp: Token <tokenCode> is coming up (<position> ahead)."`
- `TOKEN_CALLED`: `"QueUp: Token <tokenCode> is now being called at the counter."`

#### [MODIFY] SmsProvider.java
- Inject `List<SmsTransport> transports`, `NotificationMessageFormatter`, and `@Value("${queup.notification.sms.provider:none}") String configuredProvider`.
- Index `transports` by `SmsTransport::providerId`.
- On `send(NotificationOutbound outbound)`:
  - Look up `transportsById.get(configuredProvider)`.
  - If missing (e.g. `none` or unknown provider), log and throw `IllegalStateException("No SMS transport configured for provider '" + configuredProvider + "'")` (failing loudly rather than silently dropping alerts).
  - Otherwise format the message and delegate to `transport.sendSms(outbound.recipient(), message)`.

#### [NEW] AndroidSmsGatewayTransport.java
- **Package-private** `@Component` inside `com.queup.notification` (hidden from the main application).
- Activated **only** when `queup.notification.sms.provider=android-gateway` (`@ConditionalOnProperty(name = "queup.notification.sms.provider", havingValue = "android-gateway")`).
- Implements `SmsTransport` with `providerId() = "android-gateway"`.
- **Tailscale Guardrail**:
  - Validates `queup.notification.android-sms-gateway.base-url` at startup and before sending:
    - Rejects blank URLs, non-`http`/`https` schemes, `localhost`, LAN ranges (`192.168.x.x`, `10.x.x.x`, `172.16-31.x.x`), and public IPs/domains.
    - Allows **only** `100.64.0.0/10`, `fd7a:115c:a1e0::/48`, or `*.ts.net` resolving exclusively to Tailscale IPs.
- Calls `capcom6/android-sms-gateway` Local Server REST API (`POST {baseUrl}/messages`) via `java.net.http.HttpClient` (5s connect / 10s request timeouts) with HTTP Basic Auth (`username:password`) and JSON body:
  ```json
  {
    "textMessage": { "text": "<rendered-message>" },
    "phoneNumbers": ["<recipient-e164>"]
  }
  ```
- Parses the returned JSON `"id"` as `providerRef` (stored in `notification_log.provider_ref`).

*(Note: `WhatsAppProvider.java` stays untouched as a placeholder until a WhatsApp vendor is chosen.)*

---

### 3. Frontend & Vercel Configuration

#### [MODIFY] client.ts
- Read optional `VITE_API_BASE_URL` (trimmed of trailing slashes, default `''`):
  ```ts
  const API_ORIGIN = (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/+$/, '');
  const API_BASE_PATH = '/api/v1';

  export function buildApiUrl(path: string): string {
    const normalizedPath = path.startsWith('/') ? path : `/${path}`;
    return `${API_ORIGIN}${API_BASE_PATH}${normalizedPath}`;
  }

  export function isCrossOriginApi(): boolean {
    return API_ORIGIN.length > 0;
  }
  ```
- Add `getCustomerToken()` / `setCustomerToken(token: string | null)` under `queup.customerToken` in `localStorage`.
- In `apiFetch`:
  - Use `buildApiUrl(path)`.
  - Use `credentials: isCrossOriginApi() ? 'include' : 'same-origin'`.
  - When `!headers.has('Authorization')` and `isCrossOriginApi()`, attach `Authorization: Bearer ${customerToken}` if `getCustomerToken()` is present.

#### [MODIFY] useCustomerAuth.ts
- When `isCrossOriginApi()` is true:
  - On `verifyOtp` success (`login`), call `setCustomerToken(auth.accessToken)`.
  - On `bootstrap` `fetchMe()` failure (401/expired), call `setCustomerToken(null)`.
  - On `logoutNow`, call `setCustomerToken(null)`.
- When `isCrossOriginApi()` is false (local dev / Docker Compose Nginx), `customerToken` is never written to `localStorage`, preserving the pure `HttpOnly` cookie behavior.

#### [MODIFY] useQueueStream.ts, useTvStream.ts, sse.ts, and LiveTicketPage.tsx
- Update `useQueueStream.ts` and `useTvStream.ts` to build stream URLs with `buildApiUrl(...)`.
- In `sse.ts`:
  - `openEventSourceStream`: pass `{ withCredentials: isCrossOriginApi() }` when `options.withCredentials` is requested.
  - `openTokenStream`: pass `credentials: isCrossOriginApi() ? 'include' : 'same-origin'`.
- In `LiveTicketPage.tsx`: pass `isCrossOriginApi() ? getCustomerToken() : undefined` to both `useQueueStream(token?.queueId ?? null, ...)` and the `token.status` `connectSse` call inside `LiveTicket`.

#### [NEW] frontend/.env.example
Document `VITE_API_BASE_URL` for local vs Vercel builds:
```env
# Leave empty for local Vite proxy (/api -> localhost:8080) or same-origin Nginx.
# Set to your Coolify backend origin in Vercel (no trailing slash, no /api/v1):
# VITE_API_BASE_URL=https://api.yourdomain.com
```

#### [NEW] vercel.json
Place at repository root so Vercel builds `frontend/` cleanly while keeping `openapi.yaml` accessible for `npm run generate:api`:
```json
{
  "$schema": "https://openapi.vercel.sh/vercel.json",
  "installCommand": "npm --prefix frontend ci",
  "buildCommand": "npm --prefix frontend run generate:api && npm --prefix frontend run build",
  "outputDirectory": "frontend/dist",
  "headers": [
    {
      "source": "/assets/(.*)",
      "headers": [
        { "key": "Cache-Control", "value": "public, max-age=31536000, immutable" }
      ]
    },
    {
      "source": "/(sw\\.js|manifest\\.webmanifest|index\\.html)",
      "headers": [
        { "key": "Cache-Control", "value": "no-cache" }
      ]
    }
  ],
  "rewrites": [
    { "source": "/(.*)", "destination": "/index.html" }
  ]
}
```

---

### 4. Living Documentation & Environment Templates

#### [MODIFY] .env.example
Document the new `QUEUP_*` variables (`SPRING_PROFILES_ACTIVE`, `QUEUP_JWT_SECRET`, `QUEUP_CORS_ALLOWED_ORIGINS`, `QUEUP_COOKIE_SECURE`, `QUEUP_COOKIE_SAME_SITE`, `QUEUP_API_DOCS_ENABLED`, `QUEUP_NOTIFICATION_CHANNEL`, `QUEUP_SMS_PROVIDER`, `QUEUP_ANDROID_SMS_GATEWAY_*`).

#### [MODIFY] docs/architecture.md & docs/TODO.md
Add a **Production Deployment Architecture (Vercel + Coolify)** section with the Mermaid topology diagram, cross-site auth notes, `SmsTransport` extensibility note, and update `docs/TODO.md` with the deployment milestone items.

---

## Coolify & Vercel Provisioning Runbook (Post-Merge Execution Steps)

1. **Coolify — Managed PostgreSQL 17**:
   - Create a PostgreSQL 17 database resource in the same Coolify Project/Environment (`queup-db`).
   - Do **not** make port `5432` public; note the internal service hostname (`DB_HOST`), port (`5432`), database (`queup`), username, and strong password.
   - Enable Coolify scheduled backups.

2. **Coolify — Backend API Application (`queup-api`)**:
   - Connect Git repository.
   - **Build Pack**: `Dockerfile`
   - **Base Directory**: `/` (repo root, required for `openapi.yaml`)
   - **Dockerfile Location**: `/backend/Dockerfile`
   - **Port Exposes**: `8080`
   - **Healthcheck**: HTTP `GET /api/v1/actuator/health` (port `8080`, start period `45s`).
   - **Domain**: `https://api.<your-coolify-domain>` (HTTPS enabled).
   - **Common Production Environment Variables**:
     - `SPRING_PROFILES_ACTIVE=prod`
     - `DB_HOST=<coolify-postgres-internal-host>`
     - `DB_PORT=5432`
     - `DB_NAME=queup`
     - `DB_USER=<postgres-user>`
     - `DB_PASSWORD=<postgres-password>`
     - `QUEUP_JWT_SECRET=<random-48+-char-secret>`
     - `QUEUP_CORS_ALLOWED_ORIGINS=https://<your-app>.vercel.app`
     - `QUEUP_COOKIE_SAME_SITE=None` (`application-prod.yml` sets `secure: true` automatically)
     - `QUEUP_API_DOCS_ENABLED=false`
     - `QUEUP_NOTIFICATION_CHANNEL=sms`

   - **Initial Live Phase — Temporary Fixed-OTP Opt-In (pre-SMS-provider)**:
     - For the very first live run, before any SMS provider is wired, keep OTP delivery on the dev mock channel and let customers use a documented fixed code. The property defaults to `false` and the `prod` profile never enables it, so the override is active **only** when explicitly set:
       - `QUEUP_OTP_ALLOW_DEV_CODE_IN_PROD=true`
       - `QUEUP_OTP_DEV_CODE=222222`
       - `QUEUP_NOTIFICATION_CHANNEL=dev`
     - `OtpService` logs a clear `WARN` while the override is active and validates that the fixed code is exactly six digits. This phase is **temporary**: flip it off with a single env-var change (unset `QUEUP_OTP_ALLOW_DEV_CODE_IN_PROD` and `QUEUP_OTP_DEV_CODE`) and set `QUEUP_NOTIFICATION_CHANNEL=sms` the moment real SMS delivery is live, then continue with the Test Phase below.

   - **Test Phase — Your Phone via Tailscale + `capcom6/android-sms-gateway`**:
     - Join the Coolify VPS to your Tailnet (`tailscale up`) and confirm `queup-api` container can reach `http://<phone-tailscale-ip>:8080/` (with Local Server enabled in the Android SMS Gateway app).
     - Set in Coolify:
       - `QUEUP_SMS_PROVIDER=android-gateway`
       - `QUEUP_ANDROID_SMS_GATEWAY_URL=http://<phone-tailscale-ip>:8080`
       - `QUEUP_ANDROID_SMS_GATEWAY_USERNAME=<app-local-server-user>`
       - `QUEUP_ANDROID_SMS_GATEWAY_PASSWORD=<app-local-server-pass>`

   - **Post-Test Phase — Switching to Any Future SMS Provider**:
     - Implement a new `SmsTransport` bean (e.g., `providerId() = "<vendor>"`), deploy, set `QUEUP_SMS_PROVIDER=<vendor>` + that provider's env vars, and remove `QUEUP_ANDROID_SMS_GATEWAY_*`.

3. **Vercel — Frontend Project (`queup-ui`)**:
   - Import the Git repository with **Root Directory** = `.` (repo root, driven by `vercel.json`).
   - Add **Environment Variable** (Production):
     - `VITE_API_BASE_URL=https://api.<your-coolify-domain>`
   - Deploy and confirm the production URL matches `QUEUP_CORS_ALLOWED_ORIGINS` in Coolify (no trailing slash).

---

## Verification Plan

### Automated Tests (Local Pre-Push)
1. **Backend Gate (Checkstyle + Unit + Testcontainers Integration Tests)**:
   ```powershell
   cd backend; mvn clean verify
   ```
   - Verifies Checkstyle Google Java Style, OpenAPI generation, `JwtService` prod secret guard, `SecurityConfig` CORS & API-docs toggle, `SessionCookieService` `SameSite` validation, `SmsProvider` routing to `SmsTransport` (failing cleanly when `none`), and `AndroidSmsGatewayTransport` Tailscale-only address validation (rejecting public/LAN/localhost URLs, accepting `100.64.0.0/10`, `fd7a:115c:a1e0::/48`, and `*.ts.net` resolving to Tailscale IPs) + `/messages` payload/response handling.
2. **Frontend Gate (OpenAPI Typegen + ESLint + Prettier + TypeScript Build + Vitest)**:
   ```powershell
   cd frontend; npm run generate:api; npm run lint; npx prettier --check .; npm run build; npm test
   ```
   - Add Vitest coverage for `buildApiUrl`, `isCrossOriginApi`, cross-origin `Authorization: Bearer` customer token persistence/clearing, and `useQueueStream` token forwarding.
3. **Local Docker Compose E2E (Same-Origin Regression Check)**:
   ```powershell
   docker-compose -f docker-compose.yml -f docker-compose.e2e.yml up -d --build
   cd frontend; npx playwright test
   ```
   - Confirms same-origin mode (`VITE_API_BASE_URL` unset) still passes all 8 Playwright E2E specs.

### Manual Production Verification (After Coolify + Vercel Deploy)
1. **Coolify DB & API Health**:
   - Confirm Flyway `V1__init_schema.sql` applied cleanly in Coolify logs and `GET https://api.<coolify-domain>/api/v1/actuator/health` returns `{"status":"UP"}`.
   - Confirm `GET https://api.<coolify-domain>/api/v1/swagger-ui.html` and `/api/v1/v3/api-docs` are blocked/unavailable in `prod`.
2. **CORS & SPA Routing**:
   - Open `https://<app>.vercel.app/dashboard` directly (hard refresh) -> renders React app (no 404).
   - Check DevTools Network tab -> API calls go to `https://api.<coolify-domain>/api/v1/...` with `200`/`201` and valid `Access-Control-Allow-Origin` headers.
3. **Tailscale Phone SMS Gateway Verification**:
   - With `QUEUP_SMS_PROVIDER=android-gateway`, verify customer OTP login delivers a real SMS from your phone via Tailscale (`notification_log` records `channel=sms`, `provider_ref=<message-id>`), join a queue, and verify live SSE + turn-approaching SMS.
   - Verify setting a non-Tailscale URL with `QUEUP_SMS_PROVIDER=android-gateway` causes startup failure.

---

## Live Deployment Status (Completed `2026-12-14`, Custom Domain Updated `2026-12-24`)

- **Vercel (`queup`)**: Deployed from `master` (`dfa14c5`) at `https://queup-ui.vercel.app` (with `VITE_API_BASE_URL=https://queup-api.duckdns.org` in Production).
- **Custom Domain (`2026-12-24`)**: `https://queup.jm360.in` mapped via Cloudflare DNS-only CNAME `d1ed9f3c66354ad9.vercel-dns-017.com` → Vercel project `queup` (`queup-ui.vercel.app`).
- **Coolify (`queup` / `production`)**:
  - `queup-db`: PostgreSQL `17.12` (`postgres:17-alpine`), private network only, daily backup schedule enabled, Flyway applied up to `v2`.
  - `queup-api`: Running at `https://queup-api.duckdns.org` (redeployed commit `d70cb85` on `2026-12-24`) behind Traefik with Let's Encrypt TLS (`CN=queup-api.duckdns.org`) and DuckDNS cron updater (`/home/ubuntu/duckdns/duck.sh`).
  - CORS allowlist: `QUEUP_CORS_ALLOWED_ORIGINS=https://queup.jm360.in,https://queup-ui.vercel.app`.
  - Temporary OTP mode active: `QUEUP_NOTIFICATION_CHANNEL=dev`, `QUEUP_OTP_ALLOW_DEV_CODE_IN_PROD=true`, `QUEUP_OTP_DEV_CODE=222222`, `QUEUP_OTP_MAX_REQUESTS_PER_IP=5`.
- **Strict-TLS Live E2E Verification**:
  - `2026-12-14`: Passed in Chromium (`ignoreHTTPSErrors: false`) against `https://queup-ui.vercel.app` → `https://queup-api.duckdns.org` (business onboarding, queue creation, `111111` OTP rejection + `222222` login + `queup.customerToken` persistence, queue join + live SSE, staff transitions, TV PII masking, `/actuator/health` `200 UP`, `/swagger-ui.html` & `/v3/api-docs` `401`).
  - `2026-12-24`: Verified `https://queup.jm360.in` CORS preflight & `GET /api/v1/businesses` return `200 OK` with `Access-Control-Allow-Origin: https://queup.jm360.in` and `Access-Control-Allow-Credentials: true` (while `https://queup-ui.vercel.app` remains `200 OK`), and verified live UI + shop detail + authenticated session on `https://queup.jm360.in` with zero console errors.
- **Remaining Follow-Up**: Replace temporary `222222` OTP with an external SMS provider (or Tailscale `android-sms-gateway`), set `QUEUP_NOTIFICATION_CHANNEL=sms`, and unset `QUEUP_OTP_ALLOW_DEV_CODE_IN_PROD` and `QUEUP_OTP_DEV_CODE`.
