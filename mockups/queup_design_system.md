---
name: "QueUp Civic Swiss Ticket"
description: "Tactile, high-contrast civic Swiss ticket design system for QueUp live queue tracking."
---

## Overview

QueUp uses a **Civic Swiss Ticket** aesthetic: warm ivory paper surfaces, a crisp white perforated physical-style ticket centerpiece, high-contrast charcoal ink typography, signal vermilion accents for primary actions and alerts, and emerald indicators for live connection status. The interface feels calm, legible at a glance, and clutter-free—like a precision-printed transit or civic service pass brought to life on mobile.

## Colors

The palette pairs warm paper neutrals with sharp Swiss signal colors. Color is always paired with explicit text or icon indicators so status is never conveyed by hue alone.

- **Signal Vermilion (`#E84A27`)**: Primary brand accent and urgent/skipped-state action color.
- **Live Emerald (`#15803D`)**: Dedicated exclusively to live connection status and active queue progress.
- **Warm Ivory (`#F9F8F4`) & Crisp White (`#FFFFFF`)**: Paper-like canvas ground and elevated ticket surface.
- **Charcoal Ink (`#111315`)**: High-contrast primary typography and crisp outlines.

```yaml
colors:
  signal-vermilion: "#E84A27"
  signal-vermilion-soft: "#FFEDE9"
  signal-vermilion-ink: "#8B1900"
  live-emerald: "#15803D"
  live-emerald-soft: "#DCFCE7"
  live-emerald-ink: "#005323"
  amber-soft: "#FEF3C7"
  amber-ink: "#92400E"
  amber-border: "#D97706"
  warm-ivory: "#F9F8F4"
  charcoal-ink: "#111315"
  light:
    primary: "#B52603"
    on-primary: "#FFFFFF"
    surface: "#F9F8F4"
    on-surface: "#111315"
    surface-card: "#FFFFFF"
    on-surface-card: "#111315"
    surface-muted: "#EFECE6"
    on-surface-muted: "#5A6068"
    outline: "#C7C7C3"
    outline-subtle: "#DCD8CE"
    cta-vermilion: "#E84A27"
    ready-emerald: "#15803D"
    emerald-soft: "#DCFCE7"
    emerald-ink: "#005323"
    vermilion-soft: "#FFEDE9"
    vermilion-ink: "#8B1900"
    amber-soft: "#FEF3C7"
    amber-ink: "#92400E"
    amber-border: "#D97706"
  dark:
    primary: "#FF8B70"
    on-primary: "#3D0600"
    surface: "#0D1014"
    on-surface: "#F9F8F4"
    surface-card: "#171B22"
    on-surface-card: "#F9F8F4"
    surface-muted: "#202630"
    on-surface-muted: "#9CA3AF"
    outline: "#3E4654"
    outline-subtle: "#2B323D"
    cta-vermilion: "#FF5C38"
    ready-emerald: "#22C55E"
    emerald-soft: "#052E16"
    emerald-ink: "#86EFAC"
    vermilion-soft: "#3B1209"
    vermilion-ink: "#FFB4A3"
    amber-soft: "#3B2506"
    amber-ink: "#FCD34D"
    amber-border: "#D97706"
```

## Typography

Three Google Font families establish clear civic hierarchy:
- **Space Grotesk** (`headline`) for clinic names, card titles, and primary action labels.
- **JetBrains Mono** (`mono`) with `tabular-nums` for token numbers (`A-014`, `A-010`), initials, and live status micro-badges.
- **Plus Jakarta Sans** (`body`) for wait-time summaries, notification copy, and supporting details.

```yaml
typography:
  tv-token:
    fontFamily: "JetBrains Mono"
    fontSize: 88px
    fontWeight: 700
    lineHeight: 92px
    letterSpacing: -3px
  tv-token-mobile:
    fontFamily: "JetBrains Mono"
    fontSize: 32px
    fontWeight: 700
    lineHeight: 36px
    letterSpacing: -1px
  mono-display:
    fontFamily: "JetBrains Mono"
    fontSize: 56px
    fontWeight: 700
    lineHeight: 60px
    letterSpacing: -2px
  mono-display-mobile:
    fontFamily: "JetBrains Mono"
    fontSize: 32px
    fontWeight: 700
    lineHeight: 36px
    letterSpacing: -1px
  headline-lg:
    fontFamily: "Space Grotesk"
    fontSize: 24px
    fontWeight: 700
    lineHeight: 30px
    letterSpacing: -0.5px
  headline-md:
    fontFamily: "Space Grotesk"
    fontSize: 18px
    fontWeight: 700
    lineHeight: 24px
    letterSpacing: -0.25px
  title-sm:
    fontFamily: "Space Grotesk"
    fontSize: 15px
    fontWeight: 600
    lineHeight: 20px
    letterSpacing: 0px
  body-md:
    fontFamily: "Plus Jakarta Sans"
    fontSize: 15px
    fontWeight: 500
    lineHeight: 22px
    letterSpacing: 0px
  body-sm:
    fontFamily: "Plus Jakarta Sans"
    fontSize: 13px
    fontWeight: 500
    lineHeight: 18px
    letterSpacing: 0px
  label-md:
    fontFamily: "Space Grotesk"
    fontSize: 14px
    fontWeight: 600
    lineHeight: 18px
    letterSpacing: 0px
  mono-sm:
    fontFamily: "JetBrains Mono"
    fontSize: 12px
    fontWeight: 600
    lineHeight: 16px
    letterSpacing: 0.6px
  mono-xs:
    fontFamily: "JetBrains Mono"
    fontSize: 11px
    fontWeight: 600
    lineHeight: 14px
    letterSpacing: 0.8px
```

## Layout & Spacing

Mobile-first single-column layout built for 375px–390px PWA viewports with generous 20px–24px horizontal breathing room and a strict 4px/8px spacing rhythm.

```yaml
spacing:
  xs: 4px
  sm: 8px
  md: 16px
  lg: 24px
  xl: 32px
  2xl: 48px
```

## Elevation & Depth

Hierarchy relies on surface contrast (`#FFFFFF` ticket card resting on `#F9F8F4` warm ivory ground), crisp 1px structural borders (`#E3E2DF`), and a subtle physical paper shadow on the centerpiece ticket card. No heavy shadows, no glassmorphism, and no backdrop blurs.

## Shapes

Architectural corners with restrained radii: crisp 8px–12px corners for cards and buttons, and pill (`9999px`) badges for live status and queue tags. The centerpiece ticket uses semicircular side notches and a dashed horizontal perforation divider to evoke a physical tear-off ticket.

```yaml
rounded:
  sm: 4px
  DEFAULT: 8px
  md: 12px
  lg: 16px
  full: 9999px
```

## Motion & Micro-interaction

Mechanical, crisp feedback with zero decorative looping. Interactive controls respond in 120ms; state banners enter smoothly in 220ms.

```yaml
motion:
  state-change:
    duration: 120ms
    delay: 0ms
    timingFunction: ease-out
  surface-enter:
    duration: 220ms
    delay: 0ms
    timingFunction: cubic-bezier(0.2, 0, 0, 1)
  surface-exit:
    duration: 150ms
    delay: 0ms
    timingFunction: cubic-bezier(0.3, 0, 1, 1)
```

## Voice & Content Strategy

- **Tone**: Calm, factual, and reassuring—zero marketing fluff.
- **Capitalisation**: Uppercase tracked monospace for system/ticket status (`CONNECTED`, `WAITING`, `NOW SERVING`, `SKIPPED`); sentence case for clinic names, wait-time summaries, and notifications.
- **Action Labels**: Clear verb-first actions (`Leave Queue`, `Re-join Queue`).
- **Numbers**: Always use tabular numerals (`tabular-nums`) for token codes and wait estimates.

## Components

Component implementations live as individual HTML sticker sheet files in
`components/`. Each file contains the canonical, styled HTML components with
`<!-- COMPONENT: name -->` comment markers. Read each file before use.

- **Badge** → `@components/badge.html` — `badge-numeric`, `badge-dot`
- **Banner** → `@components/banner.html` — `banner-info`, `banner-with-action`, `banner-dismissible`
- **Button** → `@components/button.html` — `button-primary`, `button-icon`, `button-with-icon`
- **Card** → `@components/card.html` — `card-elevated`, `card-action`, `card-interactive`, `card-interactive-2`
