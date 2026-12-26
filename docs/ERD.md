# QueUp — Entity-Relationship Diagram & Schema Design (`ERD.md`)

> **Database:** PostgreSQL 17 (managed via Flyway migrations)  
> **Concurrency:** ACID transactions + pessimistic queue row-locking (`SELECT ... FOR UPDATE`), no Redis in v1.

---

## 1. Entity-Relationship Diagram

```mermaid
erDiagram
    BUSINESS ||--o{ QUEUE : owns
    BUSINESS ||--o{ APPOINTMENT : schedules
    QUEUE ||--o{ QUEUE_TOKEN : issues
    APPOINTMENT |o--o| QUEUE_TOKEN : converts_to
    QUEUE_TOKEN ||--o{ NOTIFICATION_LOG : triggers
    CUSTOMER_PROFILE ||--o{ QUEUE_TOKEN : joins
    CUSTOMER_PROFILE ||--o{ APPOINTMENT : books
    CUSTOMER_PROFILE ||--o{ PUSH_SUBSCRIPTION : registers

    CUSTOMER_PROFILE {
        uuid id PK
        varchar phone UK
        varchar display_name
        timestamptz last_login_at
        timestamptz created_at
        timestamptz updated_at
    }

    PUSH_SUBSCRIPTION {
        uuid id PK
        uuid customer_id FK
        text endpoint UK
        varchar p256dh
        varchar auth
        varchar user_agent
        timestamptz created_at
        timestamptz updated_at
    }

    BUSINESS {
        uuid id PK
        varchar owner_phone UK
        varchar owner_email UK
        varchar name
        varchar category
        varchar slug UK
        text address
        decimal latitude
        decimal longitude
        boolean geofence_enabled
        int geofence_radius_m
        boolean directory_listed
        timestamptz created_at
        timestamptz updated_at
    }

    QUEUE {
        uuid id PK
        uuid business_id FK
        varchar name
        varchar prefix
        date current_service_date
        int last_seq_number
        int avg_service_sec
        int notify_ahead_count
        boolean is_open
        int appointment_slot_minutes
        time appointment_open_time
        time appointment_close_time
        int appointment_capacity
        timestamptz created_at
        timestamptz updated_at
    }

    QUEUE_TOKEN {
        uuid id PK
        uuid queue_id FK
        uuid appointment_id FK
        date service_date
        int seq_number
        varchar token_code
        varchar customer_phone
        varchar customer_name
        varchar source
        varchar status
        timestamptz called_at
        timestamptz serving_at
        timestamptz served_at
        timestamptz skipped_at
        timestamptz created_at
    }

    APPOINTMENT {
        uuid id PK
        uuid business_id FK
        uuid queue_id FK
        varchar customer_phone
        varchar customer_name
        timestamptz slot_start
        timestamptz slot_end
        varchar booking_code
        varchar status
        timestamptz created_at
        timestamptz updated_at
    }

    OTP_VERIFICATION {
        uuid id PK
        varchar phone
        varchar otp_hash
        timestamptz expires_at
        int attempts
        timestamptz verified_at
        timestamptz created_at
    }

    NOTIFICATION_LOG {
        uuid id PK
        uuid token_id FK
        varchar channel
        varchar event_type
        varchar status
        text provider_ref
        timestamptz sent_at
    }
```

---

## 2. Token Lifecycle State Machine

```mermaid
stateDiagram-v2
    [*] --> WAITING: Online Join / Walk-in / Appt Check-in
    WAITING --> CALLED: Staff Call Next
    WAITING --> CANCELLED: Customer Leaves
    CALLED --> SERVING: Customer Arrives at Counter
    CALLED --> SKIPPED: Staff Marks No-Show
    SKIPPED --> CALLED: Staff Recall
    SERVING --> SERVED: Staff Marks Served
    SERVED --> [*]
    CANCELLED --> [*]
```

> **Skipped Re-Join Rule:** A `SKIPPED` token stays `SKIPPED` in `QUEUE_TOKEN` (preserving daily skipped analytics). Because the unique active-token constraint only covers `status IN ('WAITING', 'CALLED', 'SERVING')`, a skipped customer can immediately re-join the queue and receive a **fresh `WAITING` token** at the back of the line.

---

## 3. Tables, Constraints & Indexing Strategy

### `customer_profile`
- **Unique Constraints:** `UNIQUE (phone)`
- **Purpose:** Persists verified customer identity (`phone`) and saved `display_name` across persistent 30-day login sessions (`HttpOnly` cookie / Bearer JWT) so returning customers do not repeat OTP verification or re-enter their name. `display_name` is nullable (first login can be OTP-only) and is updated via `PUT /auth/me`, which re-issues the token/cookie with the new name claim.

### `business`
- **Unique Constraints:** Partial unique index `UNIQUE (owner_phone) WHERE owner_phone IS NOT NULL`, `UNIQUE (owner_email)`, `UNIQUE (slug)` (passwordless phone-OTP auth since `V2__business_otp_auth.sql`; `owner_email` is optional contact metadata).
- **Indexes:** Index on `(directory_listed, category)` and text/trigram search on `name` for the public shop directory.
- **Geo-fencing:** `geofence_enabled` defaults to `false`; when `true`, `latitude`, `longitude`, and `geofence_radius_m` (e.g., `250`) are required.

### `queue`
- **Foreign Keys:** `business_id REFERENCES business(id) ON DELETE CASCADE`
- **Unique Constraints:** `UNIQUE (business_id, prefix)` (e.g., `A`, `B` cannot collide inside the same shop).
- **Atomic Counter Columns:** `current_service_date` and `last_seq_number` are locked via `SELECT ... FOR UPDATE` when issuing a new token. If `current_service_date < CURRENT_DATE` (in business timezone or UTC), `last_seq_number` resets to `0`.
- **Appointment Window Config (added M2):** `appointment_slot_minutes` (nullable — when `NULL` the queue offers no appointment booking), `appointment_open_time`/`appointment_close_time` (daily window bounds), and `appointment_capacity` (bookings per slot, default 1). Slots are generated from these columns; occupancy is computed from active `APPOINTMENT` rows against each generated slot, serialized by the queue row lock.

### `queue_token`
- **Enums (`VARCHAR` with `CHECK` constraints):**
  - `source`: `ONLINE`, `WALK_IN`, `APPOINTMENT`
  - `status`: `WAITING`, `CALLED`, `SERVING`, `SERVED`, `SKIPPED`, `CANCELLED`
- **Constraints:**
  - `UNIQUE (queue_id, service_date, seq_number)` — database-level guarantee against duplicate token numbers.
  - **Partial Unique Index (Anti-Spam):**
    ```sql
    CREATE UNIQUE INDEX uq_active_token_per_phone_queue
    ON queue_token (queue_id, customer_phone)
    WHERE customer_phone IS NOT NULL
      AND status IN ('WAITING', 'CALLED', 'SERVING');
    ```
    Allows walk-ins without phone numbers (`customer_phone IS NULL`) and allows `SKIPPED`/`SERVED`/`CANCELLED` customers to re-join with a fresh token.
- **Indexes:** `(queue_id, service_date, status, seq_number)` for fast `callNext`, SSE snapshot queries, and daily analytics.

### `appointment`
- **Enums:** `status` in `BOOKED`, `CHECKED_IN`, `CANCELLED`, `COMPLETED`
- **Indexes:** `(queue_id, slot_start, status)` for slot availability & check-in lookup.

### `otp_verification`
- Stores `BCrypt`/`SHA-256` hashed OTP (`otp_hash`), never plaintext.
- Index on `(phone, created_at DESC)` for rate-limit checks and latest-OTP verification.

### `push_subscription`
- **Foreign Keys:** `customer_id REFERENCES customer_profile(id) ON DELETE CASCADE`
- **Unique Constraints:** `UNIQUE (endpoint)` — upserted on subscription refresh so a browser always points to the active customer on that device.
- **Indexes:** `idx_push_subscription_customer` on `(customer_id)` for fast multi-device Web Push fan-out, with automatic cleanup when a push service returns HTTP 404/410.

### `notification_log`
- **Unique Constraint:** `UNIQUE (token_id, channel, event_type)` — prevents duplicate approaching-turn SMS/WhatsApp (`dev`/`sms`) or Web Push (`web_push`) alerts if multiple queue updates occur rapidly.

---

## 4. PII & Privacy Rules
- `customer_phone` is strictly excluded from TV Display (`/tv/{slug}`) and public queue summary responses.
- Public/TV responses expose only `token_code` (e.g., `A-014`) and optional masked display initials (e.g., `R. S.`).
