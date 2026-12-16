--
-- Live Token Position Swap (Milestone 5.x).
-- token_swap_request: a pending P2P offer to exchange positions between exactly
-- two WAITING queue_token rows of the same queue/service_date. On ACCEPT the
-- seq_number and token_code of both tokens are exchanged atomically (see
-- docs/plans/queue-position-swap.md §8 — Option B sentinel).
--
-- Enforced by design (service layer, §6 eligibility) and here at the schema
-- level: a requester may hold at most one PENDING offer (partial unique index)
-- and a swap can never be requested between one token and itself (CHECK).
--

CREATE TABLE token_swap_request (
    id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    queue_id           UUID NOT NULL REFERENCES queue (id) ON DELETE CASCADE,
    requester_token_id UUID NOT NULL REFERENCES queue_token (id) ON DELETE CASCADE,
    target_token_id    UUID NOT NULL REFERENCES queue_token (id) ON DELETE CASCADE,
    status             VARCHAR(20) NOT NULL
                       CHECK (status IN ('PENDING', 'ACCEPTED', 'DECLINED', 'CANCELLED', 'EXPIRED')),
    expires_at         TIMESTAMPTZ NOT NULL,
    accepted_at        TIMESTAMPTZ,
    decided_at         TIMESTAMPTZ,
    created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT chk_swap_distinct_tokens CHECK (requester_token_id <> target_token_id)
);

-- At most one live outgoing offer per requester (checked by the varchar).
CREATE UNIQUE INDEX uq_one_pending_swap_per_requester
    ON token_swap_request (requester_token_id)
    WHERE status = 'PENDING';

-- Pending offers pointed at a target (the target's "swap offers" feed).
CREATE INDEX idx_swap_request_pending_target
    ON token_swap_request (target_token_id)
    WHERE status = 'PENDING';

-- One-swap-per-lifetime lookups (requester or target side).
CREATE INDEX idx_swap_request_accepted_requester
    ON token_swap_request (requester_token_id)
    WHERE status = 'ACCEPTED';

CREATE INDEX idx_swap_request_accepted_target
    ON token_swap_request (target_token_id)
    WHERE status = 'ACCEPTED';