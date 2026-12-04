--
-- QueUp v1 schema (Milestone 2).
-- Contract: plan/ERD.md. PostgreSQL 17 idioms; enums are VARCHAR + CHECK.
-- UUID PKs use gen_random_uuid() (built into PostgreSQL 13+).
--

-- ---------------------------------------------------------------------------
-- business: a shop / owner account. Owner-only fields live here.
-- ---------------------------------------------------------------------------
CREATE TABLE business (
    id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_email       VARCHAR(255) NOT NULL,
    password_hash     VARCHAR(255) NOT NULL,
    name              VARCHAR(255) NOT NULL,
    category          VARCHAR(100) NOT NULL,
    slug              VARCHAR(120) NOT NULL,
    address           TEXT NOT NULL,
    latitude          DOUBLE PRECISION,
    longitude         DOUBLE PRECISION,
    geofence_enabled  BOOLEAN NOT NULL DEFAULT FALSE,
    geofence_radius_m INTEGER,
    directory_listed  BOOLEAN NOT NULL DEFAULT TRUE,
    created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uq_business_owner_email UNIQUE (owner_email),
    CONSTRAINT uq_business_slug UNIQUE (slug)
);

CREATE INDEX idx_business_directory ON business (directory_listed, category);

-- ---------------------------------------------------------------------------
-- queue: one business owns many queues; each queue is a daily token sequence.
-- Appointment windows for a queue are configured here (FR-4.1): when
-- appointment_slot_minutes IS NULL the queue does not offer appointment booking.
-- ---------------------------------------------------------------------------
CREATE TABLE queue (
    id                     UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    business_id            UUID NOT NULL REFERENCES business (id) ON DELETE CASCADE,
    name                   VARCHAR(255) NOT NULL,
    prefix                 VARCHAR(10) NOT NULL,
    current_service_date   DATE NOT NULL,
    last_seq_number        INTEGER NOT NULL DEFAULT 0,
    avg_service_sec        INTEGER NOT NULL DEFAULT 120,
    notify_ahead_count     INTEGER NOT NULL DEFAULT 2,
    is_open                BOOLEAN NOT NULL DEFAULT TRUE,
    appointment_slot_minutes INTEGER,
    appointment_open_time  TIME,
    appointment_close_time TIME,
    appointment_capacity   INTEGER NOT NULL DEFAULT 1,
    created_at             TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at             TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uq_queue_business_prefix UNIQUE (business_id, prefix),
    CONSTRAINT chk_queue_avg_service_positive  CHECK (avg_service_sec > 0),
    CONSTRAINT chk_queue_notify_ahead_nonneg   CHECK (notify_ahead_count >= 0),
    CONSTRAINT chk_queue_capacity_positive     CHECK (appointment_capacity > 0)
);

-- ---------------------------------------------------------------------------
-- customer_profile: verified customer identity; persists across the 30-day
-- login session so returning customers skip OTP and name entry.
-- ---------------------------------------------------------------------------
CREATE TABLE customer_profile (
    id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    phone        VARCHAR(20) NOT NULL,
    display_name VARCHAR(255),
    last_login_at TIMESTAMPTZ,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uq_customer_phone UNIQUE (phone)
);

-- ---------------------------------------------------------------------------
-- appointment: a booked slot, later converted into a queue_token (source
-- APPOINTMENT) on check-in.
-- ---------------------------------------------------------------------------
CREATE TABLE appointment (
    id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    business_id    UUID NOT NULL REFERENCES business (id) ON DELETE CASCADE,
    queue_id       UUID NOT NULL REFERENCES queue (id) ON DELETE CASCADE,
    customer_phone VARCHAR(20),
    customer_name  VARCHAR(255),
    slot_start     TIMESTAMPTZ NOT NULL,
    slot_end       TIMESTAMPTZ NOT NULL,
    booking_code   VARCHAR(20) NOT NULL,
    status         VARCHAR(20) NOT NULL CHECK (status IN ('BOOKED', 'CHECKED_IN', 'CANCELLED', 'COMPLETED')),
    created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_appointment_slot ON appointment (queue_id, slot_start, status);

-- ---------------------------------------------------------------------------
-- queue_token: the core token ledger. Daily unique sequence per queue is
-- enforced by uq_queue_token_seq; one active token per phone+queue is enforced
-- by the partial unique index (anti-spam, ADR D7 keeps SKIPPED tokens able to
-- re-join with a fresh token).
-- ---------------------------------------------------------------------------
CREATE TABLE queue_token (
    id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    queue_id       UUID NOT NULL REFERENCES queue (id) ON DELETE CASCADE,
    appointment_id UUID REFERENCES appointment (id),
    service_date   DATE NOT NULL,
    seq_number     INTEGER NOT NULL,
    token_code     VARCHAR(20) NOT NULL,
    customer_phone VARCHAR(20),
    customer_name  VARCHAR(255),
    source         VARCHAR(20) NOT NULL CHECK (source IN ('ONLINE', 'WALK_IN', 'APPOINTMENT')),
    status         VARCHAR(20) NOT NULL
                   CHECK (status IN ('WAITING', 'CALLED', 'SERVING', 'SERVED', 'SKIPPED', 'CANCELLED')),
    called_at      TIMESTAMPTZ,
    serving_at     TIMESTAMPTZ,
    served_at      TIMESTAMPTZ,
    skipped_at     TIMESTAMPTZ,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uq_queue_token_seq UNIQUE (queue_id, service_date, seq_number)
);

CREATE UNIQUE INDEX uq_active_token_per_phone_queue
    ON queue_token (queue_id, customer_phone)
    WHERE customer_phone IS NOT NULL
      AND status IN ('WAITING', 'CALLED', 'SERVING');

CREATE INDEX idx_queue_token_scan ON queue_token (queue_id, service_date, status, seq_number);

-- ---------------------------------------------------------------------------
-- otp_verification: hashed OTP codes with TTL and attempt counters.
-- Rate limits are derived from (phone, created_at DESC) rows.
-- ---------------------------------------------------------------------------
CREATE TABLE otp_verification (
    id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    phone      VARCHAR(20) NOT NULL,
    otp_hash   VARCHAR(100) NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL,
    attempts   INTEGER NOT NULL DEFAULT 0,
    verified_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_otp_phone_recent ON otp_verification (phone, created_at DESC);

-- ---------------------------------------------------------------------------
-- notification_log: durable, deduplicated record of outbound alerts.
-- UNIQUE(token_id, channel, event_type) prevents double-sends on rapid updates.
-- ---------------------------------------------------------------------------
CREATE TABLE notification_log (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    token_id    UUID REFERENCES queue_token (id) ON DELETE CASCADE,
    channel     VARCHAR(30) NOT NULL,
    event_type  VARCHAR(30) NOT NULL,
    status      VARCHAR(20) NOT NULL,
    provider_ref TEXT,
    sent_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uq_notification_dedup UNIQUE (token_id, channel, event_type)
);