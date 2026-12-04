# QueUp — UI/UX & Frontend Design Specification

> **Skills Applied:** `frontend-design`, `stitch-ui-design`  
> **Target v1 Frontend:** Decoupled React + TypeScript PWA (portable to Flutter in v2 via shared OpenAPI contract)

---

## 1. Design Direction Summary (`frontend-design`)

- **Aesthetic Name:** **Civic Swiss Ticket** — authoritative transit-timetable legibility paired with tactile physical-ticket warmth.
- **DFII Score:** `(Aesthetic Impact 4 + Context Fit 5 + Implementation Feasibility 5 + Performance Safety 4) − Consistency Risk 3 = 15` (**Excellent — Execute fully**)
- **Purpose:** Enable rapid, anxiety-free queue entry for walk-in/remote customers (< 30 seconds end-to-end) and zero-hesitation queue control for busy counter staff.
- **Differentiation Anchor:** Oversized **tabular-monospace digital ticket cards** featuring perforated side-notches and a live "people ahead of you" progress rail—eliminating generic purple SaaS gradients and system font defaults.
- **Avoided Anti-Patterns:** No Inter/Roboto/Arial defaults, no generic card-grid dashboards, no unmotivated decorative animations.

---

## 2. Design System Snapshot

### Typography
- **Display & Headings:** `Space Grotesk` (700/600) — geometric, high-legibility civic character.
- **Tokens & Live Timers:** `JetBrains Mono` (`font-variant-numeric: tabular-nums`) — zero horizontal jitter when counters or wait timers update.
- **Body & Controls:** `Plus Jakarta Sans` (400/500/600) — crisp readability at small mobile sizes.

### Color Variables (CSS Custom Properties)
```css
:root {
  /* Light Canvas (Customer PWA & Business Dashboard) */
  --bg-canvas: #F9F8F4;       /* Warm paper / ivory */
  --bg-surface: #FFFFFF;      /* Crisp ticket card */
  --bg-subtle: #EFECE6;       /* Perforation / secondary strip */
  --text-primary: #111315;    /* High-contrast charcoal ink */
  --text-muted: #5A6068;      /* Secondary metadata */
  --border-hairline: #DCD8CE; /* Structural grid lines */

  /* Semantic Signals */
  --accent-signal: #E84A27;   /* Signal Vermilion: Primary CTA & "Your Turn" */
  --accent-ready: #15803D;    /* Civic Emerald: Active / Serving */
  --accent-warn: #B45309;     /* Amber: Approaching / Skipped notice */

  /* Dark TV Display Mode */
  --tv-bg: #0D1014;           /* Obsidian board background */
  --tv-surface: #171B22;      /* Elevated token tile */
  --tv-text: #F9F8F4;         /* High-contrast off-white */
}
```

### Spatial & Motion Philosophy
- **Spacing Rhythm:** 4px base unit; generous breathing room on Customer Ticket view (`24px` outer padding), controlled high-density action controls on Business Dashboard.
- **Motion:** Sparse and purposeful—smooth ticket stamp entrance on token creation, subtle pulse ring *only* when token status transitions to `CALLED`, and instant `prefers-reduced-motion` compliance.

---

## 3. Navigation & Surface Architecture

```mermaid
flowchart TD
    L["Landing / Shop Directory\n(Search or QR Link /s/:slug)"] --> SD["Shop Detail\n(Queues + Appointment Slots)"]
    SD -->|Logged in: 1-tap Join with remembered Name| TK["Live Perforated Ticket\n(SSE Position, ETA, Re-join if Skipped)"]
    SD -->|Not logged in| OTP["One-Time Phone OTP Login + Name\n(Saved in HttpOnly Cookie + Client Profile)"]
    OTP --> TK
    OTP --> AP["Appointment Confirmation\n(Slot Time + Check-in QR)"]
    SD -->|Logged in: 1-tap Book| AP

    BL["Business Login / Onboarding"] --> BD["Business Control Deck\n(Call Next, Serve, Skip, Recall, +Walk-in)"]
    BD --> BS["Shop Settings\n(Queues, Slots, Geo-fence Radius, QR Poster)"]
    BD --> BA["Daily Analytics\n(Served, Skipped, Avg Wait)"]

    TV["Fullscreen TV Board\n(/tv/:slug - Read-only Dark Mode)"]
```

### Surface Breakdown
1. **Customer PWA (`375px` mobile-first):**
   - **Shop Directory / QR Landing:** Search bar + category chips (Clinic, Bank, Restaurant, Gov, Other), shop cards showing live queue wait times and optional "In-person only (Geo-fenced)" badge.
   - **One-Time Login & Profile Sheet (shown only if unauthenticated):** Country code + phone input → 6-digit OTP pin boxes → Name input. Remembered via `HttpOnly` session cookie + client storage so subsequent visits and joins skip OTP completely.
   - **Live Perforated Ticket Screen:** Hero token (`#A-014`), live `People Ahead` counter, `Estimated Wait`, `Now Serving #A-010` pill, notification status badge, `Leave Queue` button, and a prominent **`Re-join Queue`** action if status becomes `SKIPPED`.
2. **Business Dashboard (`1280px` desktop / tablet):**
   - **Control Deck:** Left rail queue switcher + oversized **`Call Next`** primary CTA (`--accent-signal`), active token card with `Mark Served`, `Skip`, and `Recall Skipped` actions, plus **`+ Add Walk-in`** modal.
   - **Tabs:** `Live Queues`, `Appointments` (with 1-click Check-in), `Daily Analytics`, `Settings & QR Poster` (geo-fence map/radius slider + printable PDF/PNG QR poster).
3. **TV "Now Serving" Display (`1920×1080` fullscreen dark mode):**
   - Split-grid layout: 60% left column showing giant active **NOW SERVING** token cards per queue + subtle audio chime toggle; 40% right column showing **UP NEXT** masked tokens and a scannable shop QR code.

---

## 4. Google Stitch Prompt Blueprints (`stitch-ui-design`)

Use these structured prompts in Google Stitch to generate initial high-craft UI explorations before React implementation:

### Prompt 1 — Customer Live Ticket Screen (Mobile 375px)
```text
Mobile web app live queue ticket screen for "QueUp"

Key Features:
- Top bar with shop name ("City Dental Clinic"), queue badge ("General Consultation"), and live green "CONNECTED" status dot
- Centerpiece perforated physical-style ticket card displaying oversized monospace token number "A-014", customer initials, and status badge ("WAITING")
- Progress track showing "Now Serving: A-010" on left and "4 people ahead • ~16 min wait" in bold
- Notification status card ("SMS & Web alert set for 2 turns ahead")
- Secondary outline button at bottom: "Leave Queue"
- Also show an alternate banner state design for "Your token was skipped" with a solid vermilion "Re-join Queue" CTA

Visual Style:
- Civic Swiss Ticket aesthetic: warm ivory background (#F9F8F4), crisp white ticket card with subtle perforated side notches, charcoal ink text (#111315), signal vermilion (#E84A27) primary accent, emerald (#15803D) live indicators
- Typography: Space Grotesk headings, JetBrains Mono tabular numbers for token codes, Plus Jakarta Sans body
- High contrast, zero clutter, generous white space

Platform: Mobile web / PWA (375px width)
```

### Prompt 2 — Business Queue Control Deck (Tablet/Desktop 1280px)
```text
Business operator queue management dashboard for "QueUp"

Key Features:
- Compact top header with shop name, "Open TV Board" link, "Download QR Poster" button, and daily summary pills (Served: 42, Skipped: 3, Avg Wait: 11m)
- Left sidebar listing active queues ("General [12 waiting]", "Priority [2 waiting]", "Appointments [5]") with open/closed toggles
- Main control deck featuring:
  - Oversized primary action button: "Call Next Customer"
  - Currently serving card showing token "A-011", wait duration, and action buttons: "Mark Served" (green), "Skip / No-Show" (amber)
  - "+ Add Walk-in" quick button at top right
  - Tabbed waiting list & skipped list below with "Recall" button on skipped entries

Visual Style:
- Civic Swiss Ticket utilitarian style: warm ivory background (#F9F8F4), crisp white structured panels with 1px hairline borders (#DCD8CE), charcoal ink (#111315), signal vermilion (#E84A27) Call Next CTA
- Typography: Space Grotesk + JetBrains Mono for all token numbers and wait timers

Platform: Responsive web dashboard (1280px desktop & tablet)
```

### Prompt 3 — TV "Now Serving" Fullscreen Board (1920x1080)
```text
Fullscreen waiting-room TV display board for "QueUp"

Key Features:
- Top bar with business name, current local time, and subtle audio-chime status icon
- Left 60% panel: "NOW SERVING" header with 2-3 large high-contrast cards showing Queue Name and huge monospace Token Number ("A-011", "B-004")
- Right 40% panel: "NEXT IN LINE" clean vertical list of upcoming token numbers (no full phone numbers for privacy) plus a bottom card with a QR code ("Scan to Join Queue on Your Phone")

Visual Style:
- Dark obsidian mode (#0D1014 background, #171B22 cards, #F9F8F4 off-white text) with signal vermilion (#E84A27) highlight border on newly called tokens
- Ultra-high contrast readable from 15 feet away, JetBrains Mono tabular numbers, zero clutter

Platform: Fullscreen TV / Kiosk Display (1920x1080)
```
