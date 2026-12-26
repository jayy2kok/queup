# Web Push, Browser Notifications, Vibration & Audio Alert Plan

> **Goal:** Make customer queue and token-swap alerts impossible to miss on mobile phones—even when the browser tab is backgrounded or the phone screen is locked—without SMS/WhatsApp integration.

---

## 1. Problem Summary

- **Quiet, thin WebAudio chime:** `frontend/src/lib/audio.ts` synthesizes pure `sine` waves at `gain: 0.15–0.20`, which tiny phone speakers barely project, and fires only once per transition.
- **No haptic feedback:** `navigator.vibrate(...)` is unused anywhere in `frontend/`.
- **Mobile `AudioContext` suspend trap:** `AudioContext` is resumed only inside SSE event handlers (outside user gestures), leaving audio muted on iOS Safari / Android Chrome unless unlocked on tap.
- **No OS/background notifications:** `frontend/public/sw.js` only caches static assets and is never registered, and the Browser `Notification` / `PushManager` APIs are unused—so locked or backgrounded phones receive zero alerts.

---

## 2. Scope & Architecture

### Contract-First OpenAPI (`openapi.yaml`)
- `GET /push/vapid-public-key` (`PushConfigResponse`: `{ enabled, publicKey? }`) — public endpoint returning whether Web Push is configured and the base64url VAPID public key.
- `POST /push/subscriptions` (`PushSubscriptionRequest`: `{ endpoint, p256dh, auth, userAgent? }`) — customer-authenticated (`CustomerGuard.requireCustomer()`), upserts subscription for the signed-in customer.
- `DELETE /push/subscriptions?endpoint=...` — customer-authenticated, removes the matching subscription owned by that customer.

### Database (`V4__web_push_subscriptions.sql`)
- Add `push_subscription` table (`id`, `customer_id FK -> customer_profile(id) ON DELETE CASCADE`, `endpoint UNIQUE`, `p256dh`, `auth`, `user_agent`, `created_at`, `updated_at`) with index on `customer_id`.

### Backend (`com.queup.notification`)
- `WebPushProperties` (`queup.push.vapid.*`): `public-key`, `private-key`, `subject`. When keys are unset, `enabled = false` and push delivery safely no-ops.
- `WebPushTransport` interface + `NlMartijnDwars` `web-push` HTTP transport (`HttpWebPushTransport`) supporting RFC 8291 (`aes128gcm`) + VAPID JWT signing and automatic `404`/`410` expired-subscription pruning.
- `WebPushAlertListener` (`@TransactionalEventListener(phase = AFTER_COMMIT)`):
  - `TokenLifecycleEvent`: `CALLED` (`TOKEN_CALLED`), `RECALLED` (`TOKEN_RECALLED`), `WAITING_ISSUED`/`POSITION_CHANGED` within `notifyAheadCount` (`TURN_APPROACHING`), deduplicated in `notification_log` under `channel = "web_push"` for `TOKEN_CALLED` and `TURN_APPROACHING`.
  - `TokenSwapEvent`: `TARGET` + `REQUESTING` (incoming swap offer) and `REQUESTER` + `ACCEPTED` (swap confirmed).

### Frontend (`frontend/`)
- **Service Worker (`public/sw.js` + registration in `main.tsx`):**
  - Handle `push` events via `self.registration.showNotification(...)` with OS vibration patterns, `requireInteraction: true` for urgent turn-called/swap-offer alerts, and deterministic `tag`s.
  - Handle `notificationclick` to focus an existing ticket window or open `/tickets/:id`.
- **Client Push & Notification Helper (`src/lib/push.ts`):**
  - Register `/sw.js`, fetch `GET /push/vapid-public-key`, subscribe/unsubscribe via `PushManager`, and display foreground notifications via `registration.showNotification(...)` (falling back to `new Notification(...)` when SW is unavailable).
- **Audio & Vibration (`src/lib/audio.ts`):**
  - Add `DynamicsCompressorNode`, higher gain (`0.75–0.85`), harmonic `triangle`+`sine` layering, multi-note motifs (`playYourTurnChime`, `playApproachingChime`, `playSwapOfferChime`), `unlockAudio()` on user gesture, `vibratePattern(...)`, and `playTestAlert()`.
- **Live Ticket (`src/pages/LiveTicketPage.tsx`):**
  - Enhance `TurnAlertCard` with OS notification permission + Web Push subscription, explicit status copy, and a **"Test Alert"** button.
  - Trigger foreground audio + vibration + notification on `CALLED`/`RECALLED` (with repeating ring + **"I'm on my way / Dismiss"** banner), `TURN_APPROACHING` (`peopleAhead <= 2`), and incoming/accepted `token.swap` events.
