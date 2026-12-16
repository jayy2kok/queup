# QueueUp — Live Token Position Swap (Plan)

**Status:** Planned — awaiting user approval before any implementation.
**Branch:** `feature/queue-position-swap` (created, clean, no commits yet).
**Stitch project (mockups):** `projects/13305097303315904652` — "QueUp Live Queue Ticket" (DESIGN_V2)
**Stitch MCP endpoint:** `https://stitch.googleapis.com/mcp/v2` (V2 Canvas family) — `~/.claude.json` `mcpServers.stitch.url` updated accordingly (v1 value backed up at `~/.claude.json.stitch-v1-backup`).

---

## 1. Overview

**Feature:** Live Token Position Swap — a customer running late in a queue can request to trade positions with a customer strictly behind them. If the other side accepts, the two tokens exchange `seq_number` and `token_code` atomically; both live queues, SSE snapshots, TV boards, and the staff `callNext` logic continue working unchanged because everything keys off `seq_number` ordering.

**Scenario:** Customer token `A-014` (position 10 of 24) is running late. They request a swap with `A-021` (position 15). `A-021` accepts → `A-021` moves to position 10 (promoted, served sooner), `A-014` moves to position 15 (buys extra travel time).

**Hard privacy rule (non-negotiable, user-mandated):** No identity may be revealed at any point in the swap flow — no names, phone numbers, avatars, initials, or profile details. Everything is identified **only by the live token code** (e.g. `A-014`, `A-021`). Every screen carries a privacy reminder: "No personal details are shared — only your ticket number."

## 2. Mockups (`mockups/queue_token_swap/`)

Seven screens in the **existing** DESIGN_V2 Stitch project (`13305097303315904652`) via `conversation_send_message` on `/mcp/v2`, all 390×884 mobile, Civic Swiss Ticket design system, token-only IDs:

| # | Screen | Canvas node | Exported to |
|---|--------|-------------|-------------|
| 1 | Live Queue Ticket — Swap (requester opens swap sheet, 3 candidates) | `node_3414615878347510303` | `mockups/queue_token_swap/01_live_ticket_swap/` ✅ exported + screenshot |
| 2 | Swap Request — Pending (requester waits on target's decision) | `node_4603534818707221136` | `mockups/queue_token_swap/02_swap_request_pending/` ✅ exported + screenshot |
| 3 | Swap Offer — Target (target sees incoming offer banner) | `node_11234040587539682787` | `mockups/queue_token_swap/03_swap_offer_target/` ✅ exported + screenshot |
| 4 | Swap Accepted — Requester (moved back to position 15, holds A-021) | `node_10028527366475860901` | `mockups/queue_token_swap/04_swap_accepted_requester/` ✅ exported + screenshot |
| 5 | Swap Accepted — Target (promoted to position 10, holds A-014) | `node_8313408284871112316` | `mockups/queue_token_swap/05_swap_accepted_target/` ✅ exported + screenshot |
| 6 | Swap Declined / Expired (requester, retry CTA) | `node_15760931978273243656` | `mockups/queue_token_swap/06_swap_declined_requester/` ✅ exported + screenshot |
| 7 | Swap Declined / Expired (target, who declined) | `node_10801080104417209258` | `mockups/queue_token_swap/07_swap_declined_target/` ✅ exported + screenshot |

All 7 screens verified pixel-correct in a real browser (agent-browser, 390×884 retina): each self-contained via the inline Civic Swiss Tailwind config (`mockups/tailwind.config.js` also provided at the mockups root for the Stitch-relative reference), theme toggle wired, no identity leaks — only token codes; the only phone shown is the current user's own masked `+91 •••• 4521`.

Export-fix history: the initial Stitch exports rendered unstyled because screens referenced a project-level `../../tailwind.config.js` that wasn't part of the export; fixed by inlining the config into every screen (matching the `mockups/live_queue_ticket` pattern) and re-rendering in Stitch (`file_save` + `canvas_render` on `/mcp/v2`). Polish applied: screen 1 bottom-sheet close button, screen 2 `href` fixed to `../01_live_ticket_swap/code.html` + `"Your Queue Token"` eyebrow label.

## 3. User Stories

- **US-1 (requester):** From my live ticket view, I can tap "Swap my position", choose any ticket strictly behind me in the same queue, and send a swap request. I see a pending panel with a countdown and can cancel.
- **US-2 (target):** From my live ticket view, I can see an incoming swap offer banner pinned above my ticket card showing only the requester's token code, with "Swap" / "Decline" actions. My position stays mine until I answer.
- **US-3 (accept):** On accept, both tokens swap positions instantly in the live queue; both subscribers see the updated snapshot via SSE; TV board reflects new order; no identity is ever shown.
- **US-4 (decline):** Target declines → nothing changes; requester is notified the swap was declined.
- **US-5 (expire):** Request TTL expires (~120 s) with no answer → nothing changes; requester sees "expired".

## 4. Sequence Diagram

```mermaid
sequenceDiagram
    participant R as Requester (A-014, pos 10)
    participant FE as Requester PWA
    participant API as TokensController
    participant SVC as TokenService
    participant DB as PostgreSQL
    participant REG as QueueStreamRegistry
    participant SSE as SseBroadcaster
    participant T as Target PWA (A-021, pos 15)

    R->>FE: Tap "Swap my position" → pick A-021
    FE->>API: POST /tokens/{tokenId}/swap-requests {targetTokenId}
    API->>SVC: requestSwap(requesterTokenId, targetTokenId)
    SVC->>DB: SELECT ... FOR UPDATE both tokens (ordered by id) + expire stale PENDING
    SVC->>SVC: validate WAITING, same queue/day, phone present, behind, no TURN_APPROACHING, <1 swap, no active PENDING
    SVC->>DB: INSERT TOKEN_SWAP_REQUEST (PENDING, expires_at)
    SVC-->>FE: 201 SwapRequest (id, targetTokenCode A-021, expiresAt)
    Note over REG: AFTER_COMMIT per-phone dispatch
    REG->>FE: token.swap (role=REQUESTER, status=REQUESTING)
    REG->>T: token.swap (role=TARGET, status=REQUESTING, peerTokenCode=A-014, position=10)
    FE->>R: Pending panel "Waiting on ticket A-021 to decide"
    T->>T: Incoming offer banner "Ticket A-014 wants to swap" + web audio chime

    T->>API: POST /tokens/{targetTokenId}/swap-requests/{id}/accept
    API->>SVC: acceptSwap(targetTokenId, requestId)
    SVC->>DB: findWithLockById(queueId) → SELECT ... FOR UPDATE both tokens (ordered by id)
    SVC->>SVC: revalidate WAITING, same queue/day, behind, no TURN_APPROACHING, <1 swap, PENDING & unexpired
    SVC->>DB: swap seq_number AND token_code (deferred constraint or 3-step sentinel SQL)
    SVC->>DB: UPDATE TOKEN_SWAP_REQUEST → ACCEPTED; sibling incoming → DECLINED; target outgoing → CANCELLED
    SVC-->>T: 200 SwapAcceptResponse {myNewTokenCode A-014, newPosition 10, peerNewPosition 15, newEstimatedWaitSec}
    Note over REG,SSE: AFTER_COMMIT broadcasts + per-phone events
    REG->>FE: token.swap (role=REQUESTER, status=ACCEPTED, tokenCode=A-021, position=15)
    REG->>T: token.swap (role=TARGET, status=ACCEPTED, tokenCode=A-014, position=10)
    REG-->>FE: token.swap (DECLINED/CANCELLED to any finalized sibling peers)
    SSE-->>FE: queue.snapshot (reordered nextUp)
    SSE-->>T: queue.snapshot (reordered nextUp)
    FE->>R: "Swap accepted — you are now A-021 at position 15"
    T->>T: "Swap accepted — you are now A-014 at position 10"
```

## 5. Privacy Model

| Principle | How it's enforced |
|---|---|
| Token-only identification | All URLs/payloads use `token_code` (`A-014`) or opaque `token_id`/`request_id` UUIDs — never `customer_phone`, `customer_name`, `maskedInitials`, initials, or avatar |
| Offer banner shows only requester's token code | "Ticket A-014 wants to swap with you" — no name, phone, or initials |
| Masked phone / holder badge only on own ticket | Mockups show the user's own masked phone (`+91 •••• 4521`) on their own ticket; swap peers never see any phone, name, or initials (including `LiveTicketPage`'s `holderInitials`, which must never appear in swap UI) |
| SSE payloads PII-safe | `token.swap` carries token codes + positions/waits only (never phone, name, or `maskedInitials`); `queue.snapshot` already excludes phones (ERD rule) |
| TV board unchanged | Already masks PII (FR-6.2); swap has no TV impact beyond reordered token codes |

This satisfies NFR-5 (strict PII masking) and is strictly tighter than ERD §4 (which permits `maskedInitials` on `PublicQueueToken`, whereas all swap endpoints, `token.swap` events, and swap UI forbid initials too).

## 6. Data Model — new `TOKEN_SWAP_REQUEST` table

```mermaid
erDiagram
    QUEUE_TOKEN ||--o{ TOKEN_SWAP_REQUEST : requests
    QUEUE_TOKEN ||--o{ TOKEN_SWAP_REQUEST : targets
    QUEUE ||--o{ TOKEN_SWAP_REQUEST : belongs_to

    QUEUE_TOKEN {
        uuid id PK
        uuid queue_id FK
        date service_date
        int seq_number
        varchar token_code
        varchar customer_phone
        varchar status
    }

    TOKEN_SWAP_REQUEST {
        uuid id PK
        uuid queue_id FK
        uuid requester_token_id FK
        uuid target_token_id FK
        varchar status
        timestamptz expires_at
        timestamptz accepted_at
        timestamptz decided_at
        timestamptz created_at
        timestamptz updated_at
    }
```

**Columns:**
- `id` PK, `queue_id` FK → `queue(id)` (`NOT NULL`)
- `requester_token_id` FK → `queue_token(id)` (`NOT NULL`, must be `WAITING`)
- `target_token_id` FK → `queue_token(id)` (`NOT NULL`, must be `WAITING`, strictly behind requester)
- `status` (`NOT NULL`): `PENDING`, `ACCEPTED`, `DECLINED`, `CANCELLED`, `EXPIRED`
- `expires_at` (`NOT NULL`): ~120 s TTL from creation (configurable via `queup.swap.ttl-seconds`, overridden in tests)
- `accepted_at` (nullable), `decided_at` (nullable), `created_at` (`NOT NULL`), `updated_at` (`NOT NULL`)

**Constraints & Indexes:**
- `CHECK (status IN ('PENDING','ACCEPTED','DECLINED','CANCELLED','EXPIRED'))`
- `CHECK (requester_token_id <> target_token_id)` — a token cannot swap with itself.
- Partial unique index — one pending outgoing request per requester:
  ```sql
  CREATE UNIQUE INDEX uq_one_pending_swap_per_requester
  ON token_swap_request (requester_token_id)
  WHERE status = 'PENDING';
  ```
- Partial indexes for lookup and one-swap-per-lifetime checks:
  - `CREATE INDEX idx_swap_request_pending_target ON token_swap_request (target_token_id) WHERE status = 'PENDING';` — multiple simultaneous incoming offers per target are allowed (newest rendered prominently, siblings stacked; finalized on accept).
  - `CREATE INDEX idx_swap_request_accepted_requester ON token_swap_request (requester_token_id) WHERE status = 'ACCEPTED';`
  - `CREATE INDEX idx_swap_request_accepted_target ON token_swap_request (target_token_id) WHERE status = 'ACCEPTED';`
- Foreign keys `ON DELETE CASCADE` — note: `leaveQueue`, `callNext`, and `issueToken` daily rollover update status in place (`CANCELLED`/`CALLED`) and never `DELETE` rows, so cascade does NOT clean up pending requests when a token transitions out of `WAITING`; `leaveQueue`, `callNext`, and rollover cancellation must explicitly cancel `PENDING` swap requests touching the transitioned token and emit `token.swap` (`CANCELLED`) to affected peers.

**Swap eligibility rules (product policy — enforced in `swap-options`, `requestSwap`, AND `acceptSwap`):**
- **No swap after `TURN_APPROACHING`:** a token that has already received a `TURN_APPROACHING` alert (checked via `EXISTS (SELECT 1 FROM notification_log WHERE token_id = :id AND event_type = 'TURN_APPROACHING')`) cannot be a swap requester or target. Moving it mid-turn breaks the staff contract. Excluded from `swap-options` and rejected in `requestSwap`/`acceptSwap`.
- **One swap per token lifetime:** a token that has already been swapped once (checked via prior `ACCEPTED` rows in `token_swap_request` where `requester_token_id = :id OR target_token_id = :id`) is not eligible for future swaps, as requester or target. Excluded from `swap-options` and rejected in `requestSwap`/`acceptSwap`.
- **Phone-less walk-in tokens cannot participate:** tokens issued without a phone (`customer_phone IS NULL`) can neither request nor be targeted — they have no authenticated way to accept an offer. `swap-options`, `requestSwap`, and `acceptSwap` all filter/validate `customer_phone IS NOT NULL`.
- **Same-queue and same-day alignment:** requester and target must be in the same `queue_id` **and** same `service_date` (matching `queue.current_service_date`); a target with a different `queue_id` or `service_date` is not a valid swap partner (`swap-options`, `requestSwap`, and `acceptSwap` all enforce this).

## 7. API additions (contract-first — add to `openapi.yaml` before code)

All under `/api/v1`, customer-authenticated (`CustomerGuard.requireCustomer()` via `queup_session` cookie or Bearer JWT), tag `tokens`.

| Endpoint | Method | Summary | Response |
|---|---|---|---|
| `/tokens/{tokenId}/swap-options` | GET | List eligible `WAITING` tokens strictly behind the caller's token in the same queue & `service_date` (ordered by `seq_number ASC`) | `200 SwapOption[]` (or `409` if caller token itself is ineligible) |
| `/tokens/{tokenId}/swap-requests` | POST | Create a swap request (`CreateSwapRequest { targetTokenId }`) | `201 SwapRequest` |
| `/tokens/{tokenId}/swap-request` | GET | Caller's active pending outgoing request (after lazy expiry) | `200 SwapRequest` or `204 No Content` |
| `/tokens/{tokenId}/swap-offers` | GET | Caller's active incoming pending offers (after lazy expiry, newest first) — required so the target's banner survives refresh/reconnect | `200 SwapOffer[]` |
| `/tokens/{tokenId}/swap-requests/{requestId}/accept` | POST | Target accepts (only valid if caller owns `target_token_id`) | `200 SwapAcceptResponse` |
| `/tokens/{tokenId}/swap-requests/{requestId}/decline` | POST | Target declines (only valid if caller owns `target_token_id`) | `200 SwapRequest` |
| `/tokens/{tokenId}/swap-requests/{requestId}/cancel` | POST | Requester cancels their own pending request (only valid if caller owns `requester_token_id`) | `200 SwapRequest` |

**Position & wait conventions (aligned with `QueueToken` / `TokenStatusEvent`):**
- `position` is **1-based** (`peopleAhead + 1`), matching `TokenStatusEvent.position` (`peopleAhead = position - 1`).
- Wait estimates use **`estimatedWaitSec`** (`int32`, integer seconds), matching `QueueToken.estimatedWaitSec` and `PublicQueueToken.estimatedWaitSec` (rendered by `formatWait` in `frontend/src/lib/format.ts`).

**DTOs (OpenAPI-generated — no hand-written models):**
- `CreateSwapRequest` `{ targetTokenId }`
- `SwapRequest` `{ id, requesterTokenCode, targetTokenCode, status, expiresAt }`
- `SwapOption` `{ targetTokenId, tokenCode, position, estimatedWaitSec }` — `targetTokenId` is the key for `POST swap-requests`
- `SwapOffer` `{ requestId, requesterTokenCode, position, estimatedWaitSec, expiresAt }` — target's incoming offer banner payload (`position`/`estimatedWaitSec` = offered position/wait if accepted)
- `SwapAcceptResponse` `{ myNewTokenCode, newPosition, peerNewPosition, newEstimatedWaitSec }`

**Errors (`ErrorResponse` via existing `GlobalExceptionHandler` — QueUp uses `ErrorResponse`, not `ProblemDetail`):**
- `400`: `SWAP_SELF_NOT_ALLOWED`, `SWAP_TARGET_NOT_BEHIND`, `SWAP_TARGET_INELIGIBLE` (different queue/`service_date` or phone-less walk-in)
- `403`: `FORBIDDEN` (business principal via `CustomerGuard`), `SWAP_NOT_YOUR_REQUEST` (caller owns `tokenId` but is not the required party for `requestId`)
- `404`: `NOT_FOUND` (token missing or not owned by caller per `TokenService.requireCustomerToken`), `SWAP_REQUEST_NOT_FOUND`
- `409`: `SWAP_TOKEN_NOT_WAITING`, `SWAP_TARGET_NOT_WAITING`, `SWAP_ALREADY_PENDING`, `SWAP_REQUEST_EXPIRED`, `SWAP_TURN_APPROACHING`, `SWAP_LIMIT_REACHED`
- `429`: `SWAP_RATE_LIMITED`

**SSE (`QueueStreamRegistry` + `SseBroadcaster`):**
- Reuse `queue.snapshot` (`SseBroadcaster`, already published on any token change) + add a targeted `token.swap` event pushed by `QueueStreamRegistry` (`@TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT, fallbackExecution = true)`) filtered per subscriber `customerPhone` so the requester and target each see only their own transitions:
  - `{ requestId, tokenId, tokenCode, role: REQUESTER|TARGET, status: REQUESTING|ACCEPTED|DECLINED|CANCELLED|EXPIRED, position, estimatedWaitSec, peerTokenCode, expiresAt }`
  - `tokenId` and `tokenCode` always identify the recipient subscriber's token (post-swap `tokenCode` on `ACCEPTED`); `peerTokenCode` is the other party's token code.
  - On `REQUESTING` with `role = TARGET`, `position`/`estimatedWaitSec` represent the offered position/wait (requester's current position); on `ACCEPTED`, they represent the recipient's new position/wait.
- On SSE connect/reconnect (`QueueStreamController.streamQueue`), expire stale pending requests (or filter `expires_at > now()`) and replay the caller's active `SWAP` state as `token.swap` events: the pending outgoing `SwapRequest` (`role = REQUESTER, status = REQUESTING`, if any) and the incoming `SwapOffer`s (`role = TARGET, status = REQUESTING`) — so the pending panel and target banner rehydrate without waiting for user input.

## 8. Concurrency & Locking Strategy

**Critical DB constraint:** `queue_token` has `CONSTRAINT uq_queue_token_seq UNIQUE (queue_id, service_date, seq_number)` which is **immediate (non-deferrable)**. Two sequential `UPDATE` statements setting `seq_number` — or mutating two JPA entities — will raise `23505` on the first row update. A single `CASE` `UPDATE` also checks per-row in PostgreSQL and can collide depending on tuple order.

**Fix (one of, choose at implementation):**
- Option A: Mark `uq_queue_token_seq` `DEFERRABLE INITIALLY IMMEDIATE` in `V3__token_swap.sql` and run `SET CONSTRAINTS uq_queue_token_seq DEFERRED` inside `acceptSwap`, then update both `seq_number` and `token_code` and `entityManager.flush()` inside the transaction before commit.
- Option B (keeps `uq_queue_token_seq` strict/immediate, no `queue_token` DDL change): 3-step sentinel swap via native SQL without mutating `seqNumber`/`tokenCode` on managed entities beforehand —
  1. `UPDATE queue_token SET seq_number = -seqA, token_code = :codeB WHERE id = :idA`
  2. `UPDATE queue_token SET seq_number = seqA, token_code = :codeA WHERE id = :idB`
  3. `UPDATE queue_token SET seq_number = seqB WHERE id = :idA`
  Then `entityManager.refresh(requester)` and `entityManager.refresh(target)` so Hibernate's L1 cache reflects the new `seq_number` and `token_code` before snapshot/event publishing (matching the `entityManager.refresh` pattern already used in `TokenService.issueToken`).

**Locking for `requestSwap`:**
- Lock both `queue_token` rows via `SELECT ... FOR UPDATE` ordered by `id` (avoiding deadlocks and serializing concurrent requests from two tabs of the same requester), expire any stale `PENDING` rows for `requester_token_id` (`expires_at <= now()`), validate all §6 eligibility rules, then insert `TOKEN_SWAP_REQUEST` (`uq_one_pending_swap_per_requester` remains the DB backstop).

**The swap in `acceptSwap` is an atomic exchange of `seq_number` + `token_code`** between two `WAITING` tokens in one transaction:

1. Lock `queue` row first via `findWithLockById(queueId)` (plus `entityManager.refresh(queue, LockModeType.PESSIMISTIC_WRITE)` if already in the persistence context — same lock order as `issueToken`/`callNext` to prevent inversion), then `SELECT ... FOR UPDATE` on both `QUEUE_TOKEN` rows ordered by `id` to avoid deadlocks.
2. Revalidate both still `WAITING`, same `queue_id` and same `service_date` (matching `queue.current_service_date`), requester still ahead of target (`target.seq_number > requester.seq_number`), request still `PENDING` and unexpired; enforce eligibility rules (§6: `customer_phone IS NOT NULL` on both, no prior `TURN_APPROACHING`, no prior `ACCEPTED` swap).
3. Apply the Option A / Option B `seq_number` + `token_code` exchange for both rows.
4. `UPDATE token_swap_request SET status = 'ACCEPTED', accepted_at = now(), decided_at = now(), updated_at = now() WHERE id = ? AND status = 'PENDING'`; finalize sibling `PENDING` incoming offers where `target_token_id IN (id1, id2)` (and `id <> acceptedId`) → `DECLINED`, and any outgoing `PENDING` request where `requester_token_id = targetId` → `CANCELLED` (all with `decided_at = now(), updated_at = now()`).
5. Commit → publish `TokenLifecycleEvent` (`POSITION_CHANGED`) for both tokens (snapshots + `TURN_APPROACHING` alert logic unchanged) and `TokenSwapEvent` (`ACCEPTED` for requester & target; `DECLINED`/`CANCELLED` for any finalized sibling peers).

Why this works with zero downstream changes:
- `callNext` picks the lowest `seq_number` among `WAITING` (`TokenService.callNext`).
- `SnapshotService.buildQueueSnapshot` derives `peopleAhead = count(WAITING, seq < mine)`.
- TV board orders by `seq_number`.
- SSE `queue.snapshot` republishes the full snapshot on any token change.

Row locks are held only for the duration of the transaction (milliseconds).

**Lazy expiry vs. `uq_one_pending_swap_per_requester` & rollback:**
- In `requestSwap`: expire stale `PENDING` rows (`expires_at <= now()`) for `requester_token_id` (`status = 'EXPIRED', decided_at = now(), updated_at = now()`) before inserting the new request so expired rows never block a new offer.
- In `acceptSwap`/`declineSwap`/`cancelSwap`: if the `PENDING` row has `expires_at <= now()`, persist `status = 'EXPIRED'` inside a `REQUIRES_NEW` / `TransactionTemplate` helper (and publish `TokenSwapEvent(EXPIRED)` inside that inner transaction) *before* throwing `SWAP_REQUEST_EXPIRED`, so the `EXPIRED` update and SSE notification commit even though the outer call throws and rolls back.

## 9. Notifications & Dedup

`TurnAlertListener` already gates on event type (`CALLED`, `WAITING_ISSUED`, `RECALLED`, `POSITION_CHANGED`) and dedupes via `notification_log UNIQUE (token_id, channel, event_type)`. A swap emits `POSITION_CHANGED` for both tokens → an approaching-turn alert fires if the new position ≤ `notify_ahead_count`.

**Swap offer delivery channel (decided):** in-app SSE + web audio only in v1. No SMS/WhatsApp for swap offers — avoids cost/spam on a 120s TTL and eliminates the `notification_log` dedup collision entirely (offers never write `notification_log`, so no dedup key column needed).

`TURN_APPROACHING` re-alert: not applicable — swaps are disallowed once a token has received a `TURN_APPROACHING` alert (§6), so a token cannot swap back behind `notify_ahead_count` and approach again.

## 10. Frontend Changes (React PWA, no new libs)

Reuse the existing Civic Swiss CSS tokens (`tokens.css`), `Modal.tsx` focus/Escape pattern, `lib/audio.ts`, `lib/format.ts` (`formatWait`), and `lib/sse.ts` stream helper.

- **`LiveTicketPage.tsx`**: add "Swap my position" vermilion primary button below the ticket card (visible when `WAITING`); swap-options sheet listing behind candidates (token code, position, `formatWait(estimatedWaitSec)`, arced-arrows "Swap" button); pending panel with countdown + "Cancel request"; privacy reminder copy. Never render `holderInitials` or `maskedInitials` for any swap peer.
  - On `token.swap` `ACCEPTED`: update `token` state immediately (`tokenCode`, `peopleAhead`, `estimatedWaitSec`) and re-fetch `fetchToken(tokenId)` so mount-state values stay fresh (today `publishSnapshots(queue)` passes `customerPhone = null`, so `queue.snapshot` broadcasts carry `myToken: null` / `peopleAhead: null` and `LiveTicketPage` falls back to `token.peopleAhead`).
  - Also drop `token.tokenCode` from `LiveTicket`'s SSE `useEffect` dependency array (key on `[token.queueId, token.id]` and match `event.tokenId === token.id`) so a swapped `tokenCode` does not tear down and reopen the SSE stream.
  - On SSE reconnect, reconcile active swap state (`GET /swap-request` + `GET /swap-offers` + `fetchToken(tokenId)`) so requests that expired or finalized while offline clear cleanly.
- **`SwapOfferBanner.tsx`**: vermilion alert banner pinned above the ticket card when an incoming offer exists: "Ticket A-014 wants to swap with you" + "Moves you to Position 10 · ~12 min" + "Swap" (filled) / "Decline" (outline) + privacy line. Renders newest offer prominently, stacks others. Hidden when no incoming `PENDING` offer. On incoming `token.swap` (`role = TARGET, status = REQUESTING`), play a Web Audio chime via `lib/audio.ts` respecting the existing `queup.sound` mute toggle.
- **SSE client (`sse.ts`)**: add optional `events?: Record<string, (payload: unknown) => void>` (keeping `eventName`/`onEvent` backward-compatible for `useQueueStream`/`useTvStream`) and wire **both** `openEventSourceStream` (cookie) and `openTokenStream` (bearer `fetch`, used when `getCustomerToken()` is set) to dispatch multiple event names, so `LiveTicketPage` listens to `token.status` **and** `token.swap` on its existing stream rather than opening a 3rd connection (also pass `withCredentials: isCrossOriginApi()` consistently).
- **No new dependencies**; no backend-for-frontend; token codes only in swap UI.
- Polish (low): consistent `"Your Queue Token"` eyebrow label across all swap screens; bottom-sheet close button (`aria-label="Close"`) + `Escape` handling (reuse `Modal.tsx` pattern); fix the broken relative `href` in mockup screen 2; inline status banners instead of adding a Toast library.

## 11. Security & Rate Limiting

- Customer auth required on all swap endpoints (`CustomerGuard.requireCustomer()`).
- Ownership: `TokenService.requireCustomerToken(tokenId, customerPhone)` verifies the caller owns `tokenId` (throwing `404 NOT_FOUND` if not); `accept`/`decline` additionally require `tokenId == request.targetTokenId` and `cancel` requires `tokenId == request.requesterTokenId` (`403 SWAP_NOT_YOUR_REQUEST`).
- Phone-less walk-in tokens are excluded from both directions (§6) — a token without `customer_phone` cannot be offered to, so no unanswerable offers are ever created.
- Swap eligibility gated on state: BOTH tokens must still be `WAITING`, same `queue_id` & `service_date`, neither may have received a `TURN_APPROACHING` alert, and neither may have already swapped once (§6).
- One pending outgoing request per requester (partial unique index).
- Rate-limit swap-request creation per requester token/phone (durable sliding-window query on `token_swap_request`, plus optional IP guard like `OtpIpRateLimiter`, returning `429 SWAP_RATE_LIMITED` — no Redis) to prevent offer spam.
- TTL expiry + lazy cleanup prevents abandoned pending requests from blocking forever.

## 12. Edge Cases

- Target or requester leaves queue / is called (`leaveQueue`, `callNext`, or `issueToken` daily rollover) while request `PENDING` → those transitions explicitly cancel touching `PENDING` swap requests (`CANCELLED`) and emit `token.swap` (`CANCELLED`) to peers (since token rows are updated in place and never `DELETE`d, `ON DELETE CASCADE` does not fire); `acceptSwap` still revalidates `WAITING` under row lock as the concurrency backstop.
- Requester re-joins after being skipped → gets a fresh token row; any prior `PENDING` swap request was already cancelled when `callNext` moved the old token out of `WAITING`.
- Two requesters offer the same target simultaneously → target accepts one; the other is finalized `DECLINED` at accept time (and any outgoing request from the target is finalized `CANCELLED`), emitting `token.swap` to the finalized peers.
- Request expires (~120 s, TTL configurable via `queup.swap.ttl-seconds`) → UI countdown transitions locally at `00:00` (no background scheduler cron needed in v1); server marks `EXPIRED` lazily on the next read/accept/decline/cancel/replay path and emits `token.swap` (`EXPIRED`).
- One-swap-per-lifetime: a second `requestSwap` (or `acceptSwap`) attempt on a token already swapped once is rejected with `409 SWAP_LIMIT_REACHED` (checked against prior `ACCEPTED` rows, §6).
- Token already past `TURN_APPROACHING` → swap excluded from `swap-options` and rejected with `409 SWAP_TURN_APPROACHING` at request *and* accept time (staff contract, §6).
- Network flakiness → SSE reconnect + latest `queue.snapshot` + `streamQueue` replays active `PENDING` `token.swap` state + client reconciles via `GET /swap-request` / `GET /swap-offers`; idempotent/safe status checks on accept/decline/cancel.
- Same token requesting swap with itself → rejected `400 SWAP_SELF_NOT_ALLOWED`.
- Target strictly behind rule enforced in SQL/service (`target.seq_number > requester.seq_number`).
- Phone-less target removed from `swap-options`, so no unanswerable offer is ever created.

## 13. Testing Strategy

**Unit/integration (backend):**
- `TokenService` swap operations (`getSwapOptions`, `requestSwap`, `acceptSwap`, `declineSwap`, `cancelSwap`) — happy path, target-not-behind, self-swap, non-WAITING token/target, expired request (`REQUIRES_NEW` commits `EXPIRED`), concurrent double-accept (row-lock serialization), concurrent `requestSwap` from two tabs, one-pending-per-requester, `leaveQueue`/`callNext` cancelling `PENDING` swaps.
- Policy rules: phone-less token excluded from `swap-options`/request/accept; `service_date` / `queue_id` mismatch rejected; one-swap-per-lifetime rejected (`SWAP_LIMIT_REACHED`); `TURN_APPROACHING` token rejected as requester and target (`SWAP_TURN_APPROACHING`).
- Swap SQL: `23505` avoided under the deferred/sentinel strategy (§8); `seq_number` AND `token_code` both exchanged; sibling `PENDING` requests finalized and notified on accept.
- Controller & stream layer: authz (`401` anonymous, `403` business via `CustomerGuard`, `404` non-owner `tokenId`, `403 SWAP_NOT_YOUR_REQUEST` wrong party on `requestId`), `ErrorResponse` codes, `QueueStreamController` replay + `QueueStreamRegistry` per-phone `token.swap` filtering.

**Frontend (Vitest + RTL):**
- Swap sheet renders token-only candidates (no names/initials) with `formatWait(estimatedWaitSec)`; offer banner shows only token codes and stacks multiple offers; pending countdown; accept/decline/cancel flows update local state (`tokenCode`, `peopleAhead`, `estimatedWaitSec`); `token.swap` multiplexed onto both transports in `sse.ts`; web audio chime triggered on incoming offer when sound is unmuted.

**E2E (Playwright, Docker Compose, mandatory gate):**
- Happy path: A-014 requests swap with A-021, A-021 accepts → positions & token codes exchanged, both snapshot views updated, TV board reordered.
- Decline path: A-021 declines → nothing changes, requester notified.
- Expiry path: request times out → requester sees expired. Override the TTL in the E2E profile (`queup.swap.ttl-seconds=5`) so the test completes in seconds instead of waiting ~120 s.
- Privacy path: screenshot/DOM assertion — no names/phones/initials anywhere in the swap flow (token codes only).

Per AGENTS.md: task is **not complete** until E2E passes on real browsers; implementation is on hold pending user approval.

## 14. Living Docs to Update (after approval)

- `docs/TODO.md` — add "Milestone 5.x: Live Token Position Swap" (unchecked; implementation not started)
- `docs/requirements.md` — add proposed FR for token-position swap + privacy rule
- `docs/design.md` — add the 7 swap screens + Stitch prompts to the existing prompt blueprints
- `docs/ERD.md` — add `TOKEN_SWAP_REQUEST` table + state machine note
- `docs/README.md` — index this plan under Active Plans
- `openapi.yaml` — add the 7 swap endpoints + DTOs (contract-first, before backend code)

## 15. Immediate Next Steps (blocked on your approval)

**✅ Done:**
1. **Pass 1 — Antigravity critique** (Orca worker) → verdict **APPROVED_WITH_CHANGES**, 4 high-severity + medium/low findings + 4 user policy decisions, folded into §6–§13.
2. **Pass 2 — Antigravity verification & consistency fix pass** against the live codebase (`TokensController`, `TokenService`, `QueueStreamController`, `QueueStreamRegistry`, `SnapshotService`, `TurnAlertListener`, `GlobalExceptionHandler`, `LiveTicketPage.tsx`, `sse.ts`, `V1__init_schema.sql`, `openapi.yaml`, `mockups/queue_token_swap/`):
   - Fixed §2 mockup export status (screens 1–3 exported, 4–7 pending).
   - Fixed §4 sequence diagram (`TokensController`, `QueueStreamRegistry` per-phone `token.swap` delivery to Target + chime, queue-first lock order, deferred/sentinel swap replacing contradictory `UPDATE x2`, sibling peer notifications).
   - Tightened §5 privacy model (no `maskedInitials`/`holderInitials` anywhere in swap DTOs, SSE payloads, or swap UI).
   - Fixed §6 consistency (removed phantom `swapped_at` on `TOKEN_SWAP_REQUEST`, added `accepted` partial indexes, `service_date`/`TURN_APPROACHING`/one-swap filtering in `swap-options`, `issueToken` rollover cancellation).
   - Completed §7 API/SSE contract (7 endpoints, `estimatedWaitSec` aligned with `openapi.yaml` & `formatWait`, 1-based `position`, `CreateSwapRequest`, `role` + `estimatedWaitSec` on `token.swap`, missing policy `ErrorResponse` codes + HTTP statuses).
   - Hardened §8 concurrency/SQL (Option A `DEFERRABLE INITIALLY IMMEDIATE` + `flush()`, Option B 3-step sentinel swapping both `seq_number` & `token_code` + `entityManager.refresh()`, `requestSwap` locking, `service_date` revalidation, `REQUIRES_NEW` lazy-expiry scope, outgoing vs incoming sibling finalization).
   - Aligned §10–§14 (dropping `token.tokenCode` from `LiveTicket` SSE deps, updating both `sse.ts` transports, web audio chime on incoming offer, reconnect reconciliation, QueUp `403`/`404` authz pattern, `7` endpoints in §14).

**Remaining, in order:**
1. **Your approval** of this plan + mockups (no implementation without it).
2. Finish generating screens 4–7 in the Stitch project (DESIGN_V2 `13305097303315904652`) and export them to `mockups/queue_token_swap/` (plus apply minor polish fixes to screens 1–2 if desired).
3. Update living docs (`TODO.md`, `requirements.md`, `design.md`, `ERD.md`, `README.md`).
4. Only then: `openapi.yaml` → backend `TokenService` + `TokensController` + `QueueStreamController`/`QueueStreamRegistry` → OpenAPI-generated DTOs → React `LiveTicketPage`/`SwapOfferBanner`/`sse.ts` → unit/integration/Vitest tests → Checkstyle + `mvn clean verify` → frontend lint/prettier/build → Playwright E2E → commit on `feature/queue-position-swap` → PR.

Nothing in the codebase has been changed yet except `~/.claude.json` (stitch MCP → `/mcp/v2`, backed up), `mockups/queue_token_swap/` (01–03), and `docs/plans/queue-position-swap.md`. The branch `feature/queue-position-swap` is ready for your go-ahead.
