# QueUp — System Architecture & Decision Log

> **Status:** Option 1 Confirmed (Modular Monolith + PostgreSQL + SSE + React/TS PWA)  
> **Stack:** Java 25, Spring Boot 4.x, Maven, PostgreSQL 17, Flyway, OpenAPI 3.1, React + TypeScript, Docker Compose

---

## 1. Architectural Overview

QueUp is built as a **decoupled, contract-first 3-container system** optimized for pilot simplicity, strict ACID consistency, and future portability to a **Flutter** mobile client.

```mermaid
flowchart LR
    subgraph Clients["Client Surfaces"]
        C["Customer PWA\n(React + TS)"]
        B["Business Dashboard\n(React + TS)"]
        T["TV Display Mode\n(1920x1080 Web)"]
        F["Future Flutter App\n(v2 OpenAPI Dart SDK)"]
    end

    subgraph Docker["Docker Compose Network"]
        W["web: Nginx + React PWA\n(Static Assets + /api Proxy)"]
        A["api: Spring Boot 4.x\n(Java 25, Maven Modular Monolith)"]
        DB[("db: PostgreSQL 17\n(ACID State + Flyway)")]
    end

    EXT["Notification Gateway\n(Twilio / WhatsApp / Dev Mock)"]
    PUSH["Browser Push Services\n(FCM / Mozilla / Apple Web Push)"]

    C & B & T -->|HTTPS REST + SSE| W
    F -->|HTTPS REST + SSE| A
    W -->|/api/*| A
    A -->|Spring Data JPA / JDBC| DB
    A -->|Async ApplicationEvent| EXT
    A -->|VAPID Web Push| PUSH
    PUSH -.->|Service Worker push| C
```

### Why No Redis & No STOMP in v1?
- **No Redis:** Token sequence numbering uses PostgreSQL pessimistic row locking (`SELECT ... FOR UPDATE`), and OTP codes are stored in PostgreSQL with `expires_at` TTLs—eliminating an extra stateful container at pilot scale.
- **REST + SSE instead of WebSockets/STOMP:** Client actions (`join`, `callNext`, `skip`, `serve`) are discrete commands ideally served by **OpenAPI REST endpoints** (supporting TypeScript & Dart client generation). Live queue/TV updates are strictly **one-way server-to-client pushes**, which **Server-Sent Events (SSE)** handle natively over HTTP with automatic browser reconnection and zero proxy/broker overhead.

---

## 2. Backend Modular Monolith Structure (`com.queup`)

```mermaid
flowchart TB
    OAPI["openapi.yaml\n(Contract-First Source of Truth)"]

    subgraph SpringBoot["Spring Boot 4.x API (Java 25)"]
        AUTH["auth\n(OTP, Rate Limit, Business & Customer JWT)"]
        BIZ["business\n(Onboarding, Directory Search, Slugs, Geo-fence Config)"]
        QUE["queue\n(Multi-Queue, Atomic Tokens, Call/Skip/Serve/Recall, SSE)"]
        APPT["appointment\n(Time Slots, Bookings, Staff Day List, Check-in to Token)"]
        NOTIF["notification\n(Sms/WhatsApp + Web Push VAPID + Deduplication)"]
        ANALYT["analytics\n(Daily Served, Skipped, Avg Wait Time, Hourly Buckets)"]
    end

    OAPI -->|openapi-generator-maven-plugin| AUTH & BIZ & QUE & APPT & ANALYT
    QUE -->|Domain Events| NOTIF
    APPT -->|Check-in| QUE
```

### Contract-First API Pipeline
1. `openapi.yaml` defines all REST endpoints, schemas, and error payloads before any controller code is written.
2. **Backend (Maven):** Generates Spring controller interfaces and Java DTOs.
3. **Frontend (React):** `openapi-typescript` generates typed hooks/clients from `openapi.yaml`.
4. **Future Mobile (Flutter v2):** `dart-dio` / OpenAPI Dart generator consumes the exact same `openapi.yaml`.

---

## 3. Core Execution Flows

### 3.1 Customer Login Once (OTP), Remembered Profile, One-Tap Join & Live SSE
```mermaid
sequenceDiagram
    actor C as Customer PWA
    participant API as Spring Boot API
    participant DB as PostgreSQL 17
    participant SSE as SSE Broadcaster
    participant SMS as Notification Gateway

    alt No Valid Session Cookie / JWT (First Login or Expired)
        C->>API: POST /api/v1/auth/otp/request (phone)
        API->>API: Check OTP rate limit
        API->>DB: Save hashed OTP (5m TTL, 5 max attempts)
        API->>SMS: Dispatch OTP code
        API-->>C: 202 Accepted

        C->>API: POST /api/v1/auth/otp/verify (phone, code)
        API->>DB: Validate OTP hash & upsert CUSTOMER_PROFILE
        API-->>C: 200 OK (Set-Cookie HttpOnly 30d + JWT)
        alt Saved displayName missing (first-time customer)
            C->>API: PUT /api/v1/auth/me (displayName)
            API->>DB: Save display_name & re-issue session token/cookie
            API-->>C: 200 OK (updated AuthResponse; Name cached client-side)
        else Saved displayName present (returning customer)
            Note over C: Skip name step; continue to destination
        end
    else Valid Session Cookie / JWT Exists
        C->>API: GET /api/v1/auth/me (Cookie / Bearer)
        API-->>C: 200 OK (verified phone + saved Name, skip OTP)
    end

    Note over C,API: One-tap queue join (no OTP prompt)
    C->>API: POST /api/v1/queues/{queueId}/tokens (lat, lng, name)
    API->>DB: Load Business geo-fence config
    alt Geo-fence enabled AND outside radius
        API-->>C: 403 GEOFENCE_OUT_OF_RANGE
    else Valid or Geo-fence disabled
        API->>DB: SELECT queue FOR UPDATE; check no active token; issue A-014
        API->>SSE: Publish QueueSnapshotEvent
        SSE-->>C: Stream position & ETA
        API-->>C: 201 Created (Token A-014)
    end

    Note over API,SMS: Staff calls next token (A-011)
    API->>DB: Update A-011 CALLED; recompute positions
    API->>SSE: Broadcast QueueSnapshotEvent to Customers & TV
    API->>SMS: Send turn-approaching alert (if pos <= notify_ahead_count)
```

### 3.2 Skipped Customer Recovery & Walk-in / Appointment Flows
```mermaid
flowchart TD
    S["Token status = CALLED"] -->|Customer no-show| SK["Staff marks SKIPPED"]
    SK -->|Customer arrives immediately| RC["Staff clicks Recall\n(SKIPPED -> CALLED)"]
    SK -->|Customer misses window & taps Re-join| RJ["Customer requests new token\n(Old token stays SKIPPED;\nNew token issued as WAITING)"]
    WI["Walk-in without phone/app"] -->|Staff adds manually| WT["New token created\n(source = WALK_IN, bypasses geo-fence)"]
    AP["Scheduled Appointment\n(status = BOOKED)"] -->|Customer arrives & checks in| AC["Converted to active QUEUE_TOKEN\n(source = APPOINTMENT)"]
    AP -->|Staff views the day's bookings| SL["GET /businesses/me/appointments\n(business-scoped, slotStart ASC)"]
```

---

## 4. Error Handling & Edge Cases
- **Geo-fence Failure / Denied GPS:** Returns `403 GEOFENCE_OUT_OF_RANGE` with shop radius metadata so UI guides the customer to join physically or via counter staff.
- **Duplicate Join Prevention:** Attempting to join a queue while already holding `WAITING`, `CALLED`, or `SERVING` returns `409 ACTIVE_TOKEN_EXISTS` with the existing token details. `SKIPPED`, `SERVED`, and `CANCELLED` tokens do **not** block re-joining.
- **OTP Abuse:** Rate-limited per phone & IP (`429 TOO_MANY_REQUESTS`), 5-minute expiration, max 5 wrong guesses before lock/re-request.
- **SSE Drop / Mobile Screen Lock:** Client `EventSource` auto-reconnects; server immediately emits the latest `QueueSnapshotEvent` on subscription. Off-screen SMS/WhatsApp acts as primary fallback.

---

## 5. Testing Strategy & Quality Gates

Following [AGENTS.md](../AGENTS.md), testing focuses on high-signal domain logic, concurrency, contract compliance, and end-to-end verification (no trivial DTO/getter tests):

- **Backend Integration (`JUnit 5 + Testcontainers PostgreSQL 17`):**
  - Multi-threaded token issuance verifying zero duplicate `token_code`s under `SELECT ... FOR UPDATE`.
  - Token state transitions (`WAITING → CALLED → SERVING → SERVED`, `CALLED → SKIPPED → CALLED` Recall, and `SKIPPED` re-join issuing a fresh `WAITING` token).
  - OTP login once + persistent session verification (`/auth/me`), rate-limit (`429`), 5-attempt lockout, geo-fence boundary checks, and `notification_log` deduplication.
  - OpenAPI schema compliance checks (`MockMvc` / REST-assured).
- **Frontend Component Tests (`Vitest + React Testing Library`):** SSE reconnect/snapshot rendering, first-time OTP + Name onboarding vs. returning 1-tap join, geo-fence fallback UI, and `SKIPPED` Re-join banner.
- **Lint & Style Gates (Pre-commit):**
  - Backend: `mvn clean compile checkstyle:check test` (Google Java Style Guide)
  - Frontend: `npm run lint && npx prettier --check .` (Airbnb ESLint + Prettier)
- **Mandatory Docker Compose E2E (`docker compose up -d` + Playwright):**
  - Full journey using `DevMockNotificationProvider`: Business onboarding → Customer OTP login once + Name saved → returning 1-tap queue join (no OTP) → Geo-fence block/allow → Staff `Call Next` / `Skip` / Customer `Re-join` / `Serve` → Appointment check-in → TV Display PII masking → Daily Analytics verification.
  - Harness live in `frontend/e2e/` (8 specs; `npx playwright test`). The `docker-compose.e2e.yml` overlay activates the `e2e` Spring profile (which gates `QUEUP_OTP_DEV_CODE=000000` so the fixed code is honored only under a `dev`/`e2e` profile or an explicit production opt-in — `QUEUP_OTP_ALLOW_DEV_CODE_IN_PROD=true`), pins the deterministic OTP code, and relaxes the per-IP OTP budget so a whole suite runs from one IP; the `frontend/Dockerfile` ships the e2e project because `tsc -b` type-checks it as a solution reference. On hosts without the Compose v2 plugin, the standalone `docker-compose` v5 binary is used.
  - *(Future v2 Flutter client will run E2E verification on Android emulator `Pixel_9a_jayraj`.)*

---

## 6. Architecture Decision Log (ADRs)

| ID | Decision | Alternatives Considered | Rationale |
|---|---|---|---|
| **D1** | Web-first / PWA for v1; decoupled for future Flutter app | Native app at launch; Kiosk-only | Zero-install QR join maximizes walk-in adoption while OpenAPI keeps mobile portability intact. |
| **D2** | Phone + OTP verification with SMS/WhatsApp + Web alerts | Anonymous join; Full user accounts | Stops spam/ghost tokens and enables reliable off-screen approaching-turn notifications. |
| **D3** | Multi-queue per shop + Walk-in manual entry + Appointments | Single queue only; Multi-branch RBAC | Covers restaurants, clinics, banks, and offices cleanly without premature enterprise RBAC complexity. |
| **D4** | Public shop directory + QR/link default, optional geo-fence toggle | QR-only; Always geo-fenced | Enables remote discovery while allowing shops to enforce physical proximity if desired. |
| **D5** | Spring Boot 4.x Modular Monolith + PostgreSQL + SSE | Microservices + Kafka; WebSockets + STOMP | Simplest Docker deployment & ACID correctness for MVP; SSE fits 1-way live broadcasts cleanly. |
| **D6** | PostgreSQL row-lock (`SELECT ... FOR UPDATE`) for daily token sequences | Redis atomic counters | Avoids adding Redis to the v1 stack while guaranteeing zero duplicate token numbers. |
| **D7** | Keep skipped tokens `SKIPPED`; allow skipped customers to re-join with a fresh token | Re-open old token in place | Preserves accurate daily skip metrics while giving late customers a frictionless path back into the queue. |
| **D8** | OTP once at customer login; 30-day `HttpOnly` cookie + Bearer JWT + client-remembered Name (editable later via `PUT /auth/me`) | OTP on every queue join | Eliminates repetitive OTP friction on repeat joins while preserving verified phone identity and Flutter Bearer portability; the name pill allows corrections without re-authenticating. |
| **D9** | Direct Vercel UI (`VITE_API_BASE_URL`) -> Coolify API/DB with dual Cookie + Bearer fallback | Vercel edge proxy rewrites | Avoids Vercel proxy timeouts on long-lived SSE streams and ensures Safari/iOS compatibility across `*.vercel.app` -> Coolify domain. |
| **D10** | Generic `SmsTransport` interface + hidden Tailscale-only `android-sms-gateway` test transport | Hardcoded vendor SDK | Keeps main application decoupled from SMS vendors (`QUEUP_SMS_PROVIDER=android-gateway` during phone testing on Tailnet, swappable to any future provider via env/bean). |
| **D11** | Temporary fixed-OTP opt-in for `prod` (`QUEUP_OTP_ALLOW_DEV_CODE_IN_PROD=true` + `QUEUP_OTP_DEV_CODE=222222` + `QUEUP_NOTIFICATION_CHANNEL=dev`) during the pre-SMS-provider live phase | Let the fixed code work **only** under `dev`/`e2e` profiles (would block live OTP sign-off); wire an SMS provider before pilot | Lets the initial Coolify `prod` deployment accept a documented fixed code for pilot sign-off; defaults to `false` (the `prod` profile never enables it), logs a `WARN` while active, and is disabled by clearing two env vars |

---

## 7. Production Deployment Topology (Vercel + Coolify + Tailscale Test Gateway)

```mermaid
flowchart LR
    PWA["Customer PWA & Dashboard\n(https://queup.jm360.in\nalso https://queup-ui.vercel.app)"]
    TV["TV Display /tv/:slug\n(https://queup.jm360.in)"]
    PROXY["Coolify Reverse Proxy\n(https://queup-api.duckdns.org · TLS + SSE No-Buffer)"]
    API["queup-api (Spring Boot 4.x / Java 25)\nprofile: prod · :8080/api/v1"]
    DB[("Coolify Managed PostgreSQL 17\nPrivate Network + Flyway")]
    PHONE["Tailscale Phone SMS Gateway\ncapcom6/android-sms-gateway\n(100.64.0.0/10 / *.ts.net only)"]
    FUTURE["Future SMS Provider\n(Any SmsTransport bean)"]

    PWA & TV -->|"Direct HTTPS REST + SSE\n(CORS + Bearer + Cookie)"| PROXY
    PROXY --> API
    API --> DB
    API -.->|"QUEUP_SMS_PROVIDER=android-gateway"| PHONE
    API -.->|"QUEUP_SMS_PROVIDER=<vendor>"| FUTURE
```

See the [Production Deployment Plan](./plans/prod-deployment-plan.md) for environment variables, CORS/cookie configuration, and Coolify/Vercel setup steps. Local development remains isolated on Docker Compose (`docker-compose.yml` + `.env`).

> **Live deployment (`2026-12-14`, updated `2026-12-24`):** Frontend served at `https://queup.jm360.in` (Cloudflare DNS-only CNAME `d1ed9f3c66354ad9.vercel-dns-017.com` → Vercel project `queup` / `https://queup-ui.vercel.app`) and backend API served at `https://queup-api.duckdns.org` (Coolify `queup` / `production`, `QUEUP_CORS_ALLOWED_ORIGINS=https://queup.jm360.in,https://queup-ui.vercel.app`, backed by PostgreSQL `17.12` `queup-db` and Let's Encrypt TLS via Traefik + DuckDNS updater).
>
> **Initial live phase (pre-SMS-provider):** until an external SMS provider is wired, the Coolify `prod` deployment opts in to a fixed OTP (`QUEUP_OTP_ALLOW_DEV_CODE_IN_PROD=true` + `QUEUP_OTP_DEV_CODE=222222` + `QUEUP_NOTIFICATION_CHANNEL=dev`, `QUEUP_OTP_MAX_REQUESTS_PER_IP` at default `5`). The override defaults to `false` and is never enabled by the `prod` profile itself; `OtpService` logs a `WARN` while it is active. See ADR **D11**.
