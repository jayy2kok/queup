# QueUp — Functional & Non-Functional Requirements (v1 MVP)

> **Status:** Agreed & Locked during Brainstorming (Pilot v1)  
> **Scope:** 1–50 pilot businesses, ~1,000–5,000 daily tokens, Docker-based deployment

---

## 1. Product Vision
**QueUp** replaces manual paper registers and physical tokens in service-oriented businesses (restaurants, banks, clinics/hospitals, government offices, retail/service shops) with a zero-install digital queue and appointment platform.

---

## 2. Target Users
1. **Customers / Visitors (Mobile Web / PWA):** Scan a shop QR code, open a direct link, or search the QueUp directory to join a live queue or book an appointment slot without installing a native app.
2. **Walk-in Customers without Smartphones:** Added manually to any queue by business staff at the counter.
3. **Business Owners / Operators (Web / Tablet Dashboard):** Onboard their shop, configure queues and appointment slots, call/serve/skip/recall tokens, view daily metrics, and display a fullscreen "Now Serving" board.

---

## 3. Functional Requirements

### FR-1: Discovery & Business Onboarding
- **FR-1.1:** Business owners can register and onboard a shop (name, category, address, coordinates, unique URL slug, and downloadable/printable QR code).
- **FR-1.2:** Customers can discover businesses via **QR code / direct shareable link** OR via the **public QueUp shop directory & search** (enabled by default; shops can toggle visibility).
- **FR-1.3:** Businesses can optionally enable **Geo-fencing** with a configurable radius (`geofence_radius_m`). When enabled, online customer joins validate GPS distance before issuing a token; walk-in entries created by staff bypass geo-fencing.

### FR-2: Customer Phone Login (One-Time OTP) & Remembered Profile
- **FR-2.1:** Phone verification via a 6-digit **OTP** (SMS/WhatsApp abstracted provider) is required **only at customer login** (first visit, expired session, or after explicit logout)—not on every queue join.
- **FR-2.2:** Upon successful OTP verification, the customer receives a persistent verified session (**30-day `HttpOnly; SameSite=Lax; Secure` cookie** on Web/PWA, plus `Bearer` JWT support for future Flutter clients). First-time customers with no saved name are prompted **once** to enter their **Name**; returning customers who already have a saved `displayName` skip the name step and continue straight to their original destination.
- **FR-2.3:** Customer details (Name, masked phone status) are remembered on the client side (cookie / `localStorage`) and synchronized via `/auth/me` so returning/logged-in customers can join queues, book appointments, or re-join after being skipped in **one tap** with zero repeated OTP prompts.
- **FR-2.4:** Authenticated customers can edit their display name at any time from the top-bar name pill. `PUT /auth/me` updates `customer_profile.display_name`, re-issues the access token and session cookie with the updated name claim, and returns the fresh `AuthResponse`.

### FR-3: Multi-Queue Management & Token Lifecycle
- **FR-3.1:** A single business can create and manage **multiple queues** (e.g., *General*, *Billing*, *Consultation*), each with its own prefix (e.g., `A`, `B`), open/closed status, and notification lead count (`notify_ahead_count`).
- **FR-3.2:** Token generation produces a unique daily sequential code per queue (e.g., `A-001`, `A-002`) guaranteed unique under concurrent requests.
- **FR-3.3:** A customer phone number may hold at most **one active token** (`WAITING`, `CALLED`, or `SERVING`) per queue at any time.
- **FR-3.4:** Business staff can:
  - **Call Next** (`WAITING` → `CALLED`)
  - **Start Serving** (`CALLED` → `SERVING`)
  - **Mark Served** (`SERVING` → `SERVED`)
  - **Skip / No-Show** (`CALLED` → `SKIPPED`)
  - **Recall** (`SKIPPED` → `CALLED`)
  - **Add Walk-in** (creates a `WAITING` token with `source = WALK_IN`)
- **FR-3.5:** Customers can **Leave Queue** (`WAITING` → `CANCELLED`).
- **FR-3.6 (Skipped Re-join):** Because `SKIPPED` is not an active holding state, a **skipped customer is allowed to re-join the queue** and receive a **fresh `WAITING` token** at the back of the line, while the previous token stays `SKIPPED` for accurate analytics.

### FR-4: Scheduled Time-Slot Appointments
- **FR-4.1:** Businesses can define scheduled appointment windows linked to a queue.
- **FR-4.2:** OTP-verified customers can book an open slot (`BOOKED`).
- **FR-4.3:** Upon arrival at the shop, the customer or staff checks in the appointment (`CHECKED_IN`), converting it into an active `QUEUE_TOKEN` (`source = APPOINTMENT`).

### FR-5: Real-Time Updates & Notifications
- **FR-5.1:** Customers see live queue position, current serving token, and estimated wait time updated in real time (< 1–2s) via Server-Sent Events (SSE).
- **FR-5.2:** When a customer's position reaches `<= notify_ahead_count` (or when `CALLED`), the system dispatches an **SMS/WhatsApp alert** (deduplicated per token/event) alongside browser push/audio alerts.

### FR-6: In-Shop "Now Serving" TV Display Mode
- **FR-6.1:** Each business has a dedicated read-only fullscreen URL (`/tv/{slug}`) designed for 1920×1080 monitors/TVs showing currently called/serving tokens, upcoming tokens, and the shop QR code.
- **FR-6.2:** TV displays and public endpoints must **mask PII** (never expose full phone numbers; show token code and optional masked initials only).

### FR-7: Basic Daily Analytics
- **FR-7.1:** The business dashboard displays daily queue metrics per queue and shop-wide: **Served count**, **Skipped count**, and **Average wait time**.

---

## 4. Non-Functional Requirements (NFRs)
- **NFR-1 (Scale — MVP Pilot):** Support 1–50 pilot businesses, ~1,000–5,000 daily tokens, and up to ~500 concurrent live SSE viewers.
- **NFR-2 (Latency):** Standard REST API responses `< 200 ms` p95; SSE queue state propagation `< 1–2 seconds`.
- **NFR-3 (Decoupled & App-Portable):** Strictly decoupled frontend and backend via a contract-first **OpenAPI 3.1** specification (`openapi.yaml`), enabling future **Flutter** mobile clients to consume the exact same APIs.
- **NFR-4 (Tech Stack & Deployment):** Backend on **Java 25 + Spring Boot 4.x (Maven)**, **PostgreSQL 17**, **React + TypeScript PWA**, packaged via **Docker Compose** (no Redis in v1).
- **NFR-5 (Security & Privacy):** Rate-limited OTP requests (`429 TOO_MANY_REQUESTS`), hashed OTPs with 5-minute TTL and max 5 attempts, JWT auth, and strict PII masking on public/TV endpoints.
- **NFR-6 (Reliability):** PostgreSQL-backed state survives container restarts; browser `EventSource` automatically reconnects and receives the current snapshot.

---

## 5. Explicit v1 Non-Goals (Deferred to v2+)
- **Multi-staff Accounts & Granular RBAC:** v1 uses a single business owner login/session per shop (can be signed in on counter devices).
- **Monetization / Billing:** No paid subscriptions, invoicing, or paid priority tokens in v1.
- **Native App Store Binaries:** v1 launches as a mobile-first PWA; Flutter native apps come in v2 using the shared OpenAPI contract.
- **Two-way Customer-Staff Chat:** Real-time updates are one-way server-to-client via SSE (no WebSockets/STOMP in v1).

---

## 6. Key Assumptions
- SMS/WhatsApp providers (e.g., Twilio, WhatsApp Business API) are wrapped behind a clean provider interface with a local Dev/Mock adapter so Docker development works without external paid credentials.
- Average wait-time estimates use each queue's configured or rolling `avg_service_sec * people_ahead`.
