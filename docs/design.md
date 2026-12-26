# QueUp — UI/UX & Frontend Design Specification

> **Skills Applied:** `frontend-design`, `stitch-ui-design`  
> **Target v1 Frontend:** Decoupled React + TypeScript PWA (portable to Flutter in v2 via shared OpenAPI contract)  
> **Google Stitch Project:** `https://stitch.google.com/projects/13305097303315904652`  
> **Exported Design System & HTML Mockups (10/10 Screens):** [queup_design_system.md](../mockups/queup_design_system.md) | [Shop Directory](../mockups/shop_discovery_directory/code.html) | [Shop Landing](../mockups/shop_landing_queue_selection/code.html) | [OTP Login](../mockups/otp_login_profile_setup/code.html) | [Live Ticket](../mockups/live_queue_ticket/code.html) | [Skipped Ticket](../mockups/live_queue_ticket_skipped_state/code.html) | [Appointments](../mockups/appointment_booking_check_in_pass/code.html) | [Operator Dashboard](../mockups/operator_queue_dashboard/code.html) | [Operator Analytics & Appts](../mockups/operator_appointments_analytics/code.html) | [Operator Settings](../mockups/operator_settings_onboarding/code.html) | [TV Board](../mockups/waiting_room_tv_display_board/code.html)

---

## 1. Design Direction Summary (`frontend-design`)

- **Aesthetic Name:** **Meridian Ticket (Swiss Hospitality)** — authoritative transit-timetable legibility paired with tactile physical-ticket warmth.
- **Brand Mark:** Bold geometric capital **Q** in **Bricolage Grotesque (800)** centered inside a horizontal perforated ticket stub with semicircular side notches, matching the `Q` in the **QueUp** wordmark (`11001998615541542787`, screen `2edc81ca16be4e0aa5d580ed00022bc6`).
- **DFII Score:** `(Aesthetic Impact 4 + Context Fit 5 + Implementation Feasibility 5 + Performance Safety 4) − Consistency Risk 3 = 15` (**Excellent — Execute fully**)
- **Purpose:** Enable rapid, anxiety-free queue entry for walk-in/remote customers (< 30 seconds end-to-end) and zero-hesitation queue control for busy counter staff.
- **Differentiation Anchor:** Oversized **tabular-monospace digital ticket cards** featuring perforated side-notches and a live "people ahead of you" progress rail—eliminating generic purple SaaS gradients and system font defaults.
- **Avoided Anti-Patterns:** No Inter/Roboto/Arial defaults, no generic card-grid dashboards, no unmotivated decorative animations.

---

## 2. Design System Snapshot

### Typography
- **Display, Wordmark & Headings:** `Bricolage Grotesque` (600/700/800) — warm architectural hospitality character matching the logo `Q`.
- **Tokens & Live Timers:** `JetBrains Mono` (`font-variant-numeric: tabular-nums`) — zero horizontal jitter when counters or wait timers update.
- **Body & Controls:** `Plus Jakarta Sans` (400/500/600) — crisp readability at small mobile sizes.

### Color Variables (CSS Custom Properties — Light & Dark Modes)
Aligned with [queup_design_system.md](../mockups/queup_design_system.md) (`darkMode: 'class'`):

```css
:root {
  /* Light Mode (Default for Customer PWA & Business Dashboard) */
  --bg-canvas: #F8F5EE;       /* Warm Linen */
  --bg-surface: #FFFFFF;      /* Crisp Porcelain ticket card */
  --bg-subtle: #EFECE6;       /* Perforation / secondary strip */
  --text-primary: #14171A;    /* High-contrast charcoal ink */
  --text-muted: #5A6065;      /* Secondary metadata */
  --border-outline: #C7C3B8;  /* Button / control borders */
  --border-hairline: #DCD8CE; /* Structural 1px hairline borders */

  /* Semantic Signals (Light) */
  --accent-signal: #D94826;   /* Terracotta Signal: Primary CTA & "Your Turn" */
  --accent-signal-soft: #FDECE8;
  --accent-signal-ink: #8B1900;
  --accent-ready: #0F5C4A;    /* Deep Pine: Live / Serving */
  --accent-ready-soft: #E6F0ED;
  --accent-ready-ink: #0A4235;
  --accent-amber-soft: #FEF3C7;
  --accent-amber-ink: #92400E;
  --accent-amber-border: #D97706;
}

.dark {
  /* Dark Mode (Default for TV Board; toggleable on Customer PWA & Dashboard) */
  --bg-canvas: #0E1114;       /* Obsidian board / slate ground */
  --bg-surface: #161A1F;      /* Elevated ticket / panel surface */
  --bg-subtle: #1F252C;       /* Perforation / secondary strip */
  --text-primary: #F8F5EE;    /* Warm off-white */
  --text-muted: #9CA3AF;      /* Cool slate metadata */
  --border-outline: #3C4450;  /* Button / control borders */
  --border-hairline: #29303A; /* Structural grid lines */

  /* Semantic Signals (Dark) */
  --accent-signal: #D94826;   /* Terracotta Signal */
  --accent-signal-soft: #3A170F;
  --accent-signal-ink: #FFB4A3;
  --accent-ready: #2EA888;    /* Luminous Deep Pine */
  --accent-ready-soft: #0B2E26;
  --accent-ready-ink: #86E6CC;
  --accent-amber-soft: #3B2506;
  --accent-amber-ink: #FCD34D;
  --accent-amber-border: #D97706;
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
   - **One-Time Login & Profile Sheet (shown only if unauthenticated):** Country code + phone input → 6-digit OTP pin boxes. After verification, first-time customers without a saved name are prompted **once** for their Name; returning customers with a saved `displayName` skip that step. The name can later be edited from the top-bar identity pill (`PUT /auth/me`). Remembered via `HttpOnly` session cookie + client storage so subsequent visits and joins skip OTP completely.
   - **Live Perforated Ticket Screen:** Hero token (`#A-014`), live `People Ahead` counter, `Estimated Wait`, `Now Serving #A-010` pill, interactive Turn Alert card (audio chime, vibration, OS browser notification / Web Push subscription, plus a **Test** button), repeating `CALLED` ring with **"I'm on my way — dismiss alert"**, `Leave Queue` button, and a prominent **`Re-join Queue`** action if status becomes `SKIPPED`.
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
- Meridian Ticket (Swiss Hospitality) aesthetic: warm linen background (#F8F5EE), crisp white ticket card with subtle perforated side notches, charcoal ink text (#14171A), terracotta signal (#D94826) primary accent, emerald (#0F5C4A) live indicators
- Typography: Bricolage Grotesque headings, JetBrains Mono tabular numbers for token codes, Plus Jakarta Sans body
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
- Meridian Ticket (Swiss Hospitality) utilitarian style: warm linen background (#F8F5EE), crisp white structured panels with 1px hairline borders (#DCD8CE), charcoal ink (#14171A), terracotta signal (#D94826) Call Next CTA
- Typography: Bricolage Grotesque + JetBrains Mono for all token numbers and wait timers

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
- Dark obsidian mode (#0E1114 background, #161A1F cards, #F8F5EE off-white text) with terracotta signal (#D94826) highlight border on newly called tokens
- Ultra-high contrast readable from 15 feet away, JetBrains Mono tabular numbers, zero clutter

Platform: Fullscreen TV / Kiosk Display (1920x1080)
```

---

### Exported Mockup Status (All 10 Screens Complete — Light & Dark Mode)
- `live_queue_ticket/code.html` (Prompt 1 — Waiting state)
- `live_queue_ticket_skipped_state/code.html` (Prompt 1 — Skipped state)
- `operator_queue_dashboard/code.html` (Prompt 2 — Control deck)
- `waiting_room_tv_display_board/code.html` (Prompt 3 — Dark-default TV board with Daylight toggle)
- `shop_discovery_directory/code.html` (Prompt 4 — Shop Directory & Search)
- `shop_landing_queue_selection/code.html` (Prompt 5 — Shop Detail & 1-Tap Join)
- `otp_login_profile_setup/code.html` (Prompt 6 — One-Time OTP Login & Profile)
- `appointment_booking_check_in_pass/code.html` (Prompt 7 — Appointment Slot Picker & Check-in Pass)
- `operator_settings_onboarding/code.html` (Prompt 8 — Settings, Multi-Queue & Geo-Fence)
- `operator_appointments_analytics/code.html` (Prompt 9 — Appointments Manager & Daily Analytics)

---

### Stitch Screen Prompts Archive (Prompts 4–9 — Exported)

#### Prompt 4 — Customer Shop Directory & Search (Mobile 375px)
```text
Mobile web app shop discovery directory screen for "QueUp" matching the existing "QueUp Meridian Ticket (Swiss Hospitality)" design system.

Key Features:
- Top bar with "QueUp" monospace brand mark, logged-in customer pill ("Hi, Maya • Verified" or "Sign In"), and compact Sun/Moon Light/Dark mode toggle
- Search input ("Search clinics, banks, restaurants, offices...") with a quick "Scan QR Code" icon button
- Horizontal scrollable category filter chips ("All", "Clinics", "Banks", "Restaurants", "Gov Offices")
- Vertical list of onboarded shop cards; each card shows Shop Name, Category tag, Distance ("0.4 km"), live queue count ("2 queues open"), live estimated wait badge ("~12 min wait"), optional amber pill ("On-Site Geo-fenced") when proximity check is enabled, and a subtle arrow to open

Visual Style:
- Meridian Ticket (Swiss Hospitality) tokens with Light Mode (#F8F5EE canvas, #FFFFFF cards, #14171A ink, #DCD8CE 1px hairline borders, #D94826 vermilion CTA, #0F5C4A deep pine) and Dark Mode (#0E1114 canvas, #161A1F cards, #F8F5EE text, #29303A borders, #D94826 vermilion, #2EA888 emerald)
- Bricolage Grotesque headings, JetBrains Mono tabular-nums for wait times and counts, Plus Jakarta Sans body
- Clean architectural 1px borders, zero glassmorphism or purple gradients

Platform: Mobile web / PWA (375px width)
```

#### Prompt 5 — Customer Shop Detail & One-Tap Queue Join (Mobile 375px)
```text
Mobile web app shop landing and queue selection screen for "QueUp" (/s/city-dental-clinic), matching the "QueUp Meridian Ticket (Swiss Hospitality)" design system.

Key Features:
- Top header with Back button, "QueUp" mark, Sun/Moon theme toggle, Shop Name ("City Dental Clinic"), address, and verified status pill ("Logged in as Maya Patel — No OTP needed")
- Segmented tab bar: "Live Queues" (active) and "Book Appointment"
- Optional Geo-fence status strip ("Proximity verified: Within 250m of shop" in emerald, plus a subtle note state for "On-site check required")
- Stack of selectable queue cards ("General Consultation — Prefix A • 4 waiting • ~16 min wait", "Priority Care — Prefix B • 1 waiting • ~5 min wait")
- Each open queue card has a solid terracotta signal primary button: "Join Queue in 1 Tap"
- Closed queues appear muted with "CLOSED" badge

Visual Style:
- Exact QueUp Meridian Ticket (Swiss Hospitality) Light/Dark tokens (#F8F5EE/#FFFFFF/#D94826 light; #0E1114/#161A1F/#D94826 dark), 1px borders, Bricolage Grotesque + JetBrains Mono tabular-nums + Plus Jakarta Sans

Platform: Mobile web / PWA (375px width)
```

#### Prompt 6 — Customer One-Time Phone OTP Login & Profile Sheet (Mobile 375px)
```text
Mobile web app one-time phone OTP login and profile setup screen for "QueUp", matching the "QueUp Meridian Ticket (Swiss Hospitality)" design system.

Key Features:
- Top bar with Back arrow, "QueUp" monospace badge, and Sun/Moon Light/Dark mode toggle
- Headline: "Verify once to join queues" and concise reassuring subtext ("We remember your login on this device so you never repeat OTP on future visits.")
- Card step layout showing:
  - Phone number input with country code selector ("+1" / "+91") and inline "Send OTP" button
  - 6 individual monospace OTP digit input boxes with countdown ("Resend code in 00:42")
  - "Your Name" text input ("Used for queue callouts & ticket initials")
- Full-width solid terracotta signal CTA button: "Verify & Save Profile"
- Subtle privacy footer: "Your phone number is hidden from public TV boards"

Visual Style:
- QueUp Meridian Ticket (Swiss Hospitality) Light/Dark theme (#F8F5EE/#FFFFFF/#D94826 light; #0E1114/#161A1F/#D94826 dark), crisp 1px borders on OTP input boxes, JetBrains Mono for OTP digits and timers, Bricolage Grotesque headings, Plus Jakarta Sans body

Platform: Mobile web / PWA (375px width)
```

> **Implementation note:** the shipped flow splits Prompt 6 into two steps. Step 1 is the phone →
> OTP form alone; Step 2 is a conditional "What should we call you?" name capture shown only when the
> verified profile has no saved `displayName`. Returning customers with a saved name skip Step 2.
> The name can be edited later from the top-bar identity pill (which re-issues the session via
> `PUT /auth/me`).

#### Prompt 7 — Customer Appointment Slot Picker & Check-in Pass (Mobile 375px)
```text
Mobile web app scheduled appointment booking and check-in pass screen for "QueUp", matching the "QueUp Meridian Ticket (Swiss Hospitality)" design system.

Key Features:
- Top bar with Shop Name ("City Dental Clinic"), "Live Queues | Appointments" tab switcher ("Appointments" active), and Sun/Moon Light/Dark toggle
- Horizontal 5-day date selector strip ("Today Dec 4", "Fri 5", "Sat 6", etc.)
- Queue/service dropdown ("General Consultation — 15 min slots")
- Clean grid of available time-slot pills ("10:30 AM • 2 left", "11:00 AM • 1 left", "11:30 AM • Full" disabled) with selected slot highlighted in vermilion border
- Primary vermilion CTA: "Book 11:00 AM Slot"
- Below (or secondary confirmation card): Perforated "Confirmed Appointment Pass" showing booking code "APT-204", slot window "11:00 AM – 11:15 AM", and an emerald "Check In on Arrival" action button that converts the appointment into a live queue token

Visual Style:
- QueUp Meridian Ticket (Swiss Hospitality) Light/Dark tokens, perforated card motif for the appointment pass, JetBrains Mono tabular-nums for slot times and booking codes, Bricolage Grotesque headings

Platform: Mobile web / PWA (375px width)
```

#### Prompt 8 — Business Shop Settings, Queues & Geo-Fence Setup (Desktop/Tablet 1280px)
```text
Desktop and tablet settings and onboarding view inside the "QueUp" Business Operator Dashboard, matching the existing Operator Queue Dashboard and Meridian Ticket (Swiss Hospitality) design system.

Key Features:
- Same compact top header ("QueUp | City Dental Clinic", "Open TV Board", "Download QR Poster", Sun/Moon Light/Dark toggle) and navigation tabs ("Live Deck", "Appointments", "Analytics", "Settings" active)
- Two-column structured layout:
  - Left column:
    1. "Shop Profile & Discovery" card: Shop Name, Category, Address, and switch toggle "List in Public QueUp Directory"
    2. "Multi-Queue Configuration" card: table/list of queues ("General • Prefix A • Notify 2 ahead • 4m avg", "Priority • Prefix B • Notify 1 ahead • 5m avg") with edit actions and "+ Create Queue" button
  - Right column:
    1. "Proximity Geo-Fencing" card: toggle switch "Require customers to be near shop to join online", latitude/longitude preview card, radius selector pills ("100m", "250m", "500m", "1 km"), and helper note ("Walk-ins added by staff bypass geo-fencing")
    2. "Shop QR Code & Poster" card: scannable QR preview for "/s/city-dental-clinic" with "Download Print Poster (PDF)" and "Copy Link" buttons
- Sticky or bottom-right solid vermilion "Save Settings" button

Visual Style:
- Exact match to Operator Queue Dashboard Light/Dark tokens (#F8F5EE/#FFFFFF/#DCD8CE/#D94826 light; #0E1114/#161A1F/#29303A/#D94826 dark), 1px structural borders, Bricolage Grotesque + JetBrains Mono + Plus Jakarta Sans

Platform: Responsive Web Dashboard (1280px desktop & tablet)
```

#### Prompt 9 — Business Appointments Manager & Daily Analytics (Desktop/Tablet 1280px)
```text
Desktop and tablet Appointments and Daily Analytics workspace inside the "QueUp" Business Operator Dashboard, matching the existing Operator Queue Dashboard and Meridian Ticket (Swiss Hospitality) design system.

Key Features:
- Same compact top header ("QueUp | City Dental Clinic", Sun/Moon Light/Dark toggle) and main workspace tabs ("Live Deck", "Appointments & Analytics" active, "Settings")
- Top Daily Analytics KPI strip (4 hairline-bordered metric cards):
  - "Served Today: 42" (emerald accent)
  - "Skipped Today: 3" (vermilion/amber accent)
  - "Avg Wait Time: 11m 20s"
  - "Walk-ins vs Online: 14 / 28"
- Main split workspace:
  - Left (7 cols) — "Today's Scheduled Appointments": filter chips ("All", "Booked", "Checked In"), clean rows showing Time Slot ("11:00 AM"), Customer Name & masked phone ("R. Sharma • ••••4821"), Queue ("General"), Status pill ("BOOKED"), and primary action button "Check In -> Issue Token"
  - Right (5 cols) — "Queue Breakdown & Hourly Flow": compact per-queue summary table (General, Priority, Appointments with Served/Skipped/Avg Wait columns) and a crisp Swiss-style bar chart of hourly served tokens using charcoal and vermilion bars

Visual Style:
- Exact match to Operator Queue Dashboard Light/Dark tokens, tabular monospace metrics, zero soft gradients or clutter

Platform: Responsive Web Dashboard (1280px desktop & tablet)
```
