-- ---------------------------------------------------------------------------
-- V4: Browser Web Push subscriptions for background/locked-screen alerts.
-- ---------------------------------------------------------------------------

CREATE TABLE push_subscription (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    customer_id UUID NOT NULL REFERENCES customer_profile (id) ON DELETE CASCADE,
    endpoint    TEXT NOT NULL UNIQUE,
    p256dh      VARCHAR(512) NOT NULL,
    auth        VARCHAR(256) NOT NULL,
    user_agent  VARCHAR(512),
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_push_subscription_customer ON push_subscription (customer_id);
