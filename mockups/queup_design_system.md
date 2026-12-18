---
name: "QueUp Meridian Ticket"
description: "Meridian Ticket (Swiss Hospitality) design system for QueUp live queue tracking, operator control, and lobby TV boards."
---

## Overview

QueUp uses the **Meridian Ticket (Swiss Hospitality)** aesthetic: warm linen paper surfaces (`#F8F5EE`), crisp porcelain perforated physical-style ticket cards (`#FFFFFF`), high-contrast charcoal ink typography (`#14171A`), **Terracotta Signal (`#D94826`)** accents for primary actions and alerts, **Deep Pine (`#0F5C4A`)** indicators for live connection status, and **Obsidian (`#0E1114`)** surfaces for dark operator and lobby TV displays. The brand mark features a bold geometric capital **Q** in **Bricolage Grotesque (800)** centered inside a horizontal perforated ticket stub with semicircular side notches.

## Colors

The palette pairs warm linen neutrals with tactile Swiss hospitality signal colors. Color is always paired with explicit text or icon indicators so status is never conveyed by hue alone.

- **Terracotta Signal (`#D94826`)**: Primary brand accent and primary CTA / urgent-state action color.
- **Deep Pine (`#0F5C4A`)**: Dedicated exclusively to live connection status and active queue progress.
- **Warm Linen (`#F8F5EE`) & Crisp Porcelain (`#FFFFFF`)**: Paper-like canvas ground and elevated ticket surface.
- **Charcoal Ink (`#14171A`)**: High-contrast primary typography and crisp outlines.
- **Obsidian TV (`#0E1114`)**: Dark display surface for lobby TV boards and dark-mode surfaces.

```yaml
colors:
  signal-vermilion: "#D94826"
  signal-vermilion-soft: "#FDECE8"
  signal-vermilion-ink: "#8B1900"
  live-emerald: "#0F5C4A"
  live-emerald-soft: "#E6F0ED"
  live-emerald-ink: "#0A4235"
  terracotta: "#D94826"
  deep-pine: "#0F5C4A"
  pine-soft: "#E6F0ED"
  warm-linen: "#F8F5EE"
  obsidian: "#0E1114"
  amber-soft: "#FEF3C7"
  amber-ink: "#92400E"
  amber-border: "#D97706"
  warm-ivory: "#F8F5EE"
  charcoal-ink: "#14171A"
  light:
    primary: "#B52603"
    on-primary: "#FFFFFF"
    surface: "#F8F5EE"
    on-surface: "#14171A"
    surface-card: "#FFFFFF"
    on-surface-card: "#14171A"
    surface-muted: "#EFECE6"
    on-surface-muted: "#5A6065"
    outline: "#C7C3B8"
    outline-subtle: "#DCD8CE"
    cta-vermilion: "#D94826"
    ready-emerald: "#0F5C4A"
    emerald-soft: "#E6F0ED"
    emerald-ink: "#0A4235"
    vermilion-soft: "#FDECE8"
    vermilion-ink: "#8B1900"
    amber-soft: "#FEF3C7"
    amber-ink: "#92400E"
    amber-border: "#D97706"
  dark:
    primary: "#FF8B70"
    on-primary: "#3D0600"
    surface: "#0E1114"
    on-surface: "#F8F5EE"
    surface-card: "#161A1F"
    on-surface-card: "#F8F5EE"
    surface-muted: "#1F252C"
    on-surface-muted: "#9CA3AF"
    outline: "#3C4450"
    outline-subtle: "#29303A"
    cta-vermilion: "#D94826"
    ready-emerald: "#2EA888"
    emerald-soft: "#0B2E26"
    emerald-ink: "#86E6CC"
    vermilion-soft: "#3A170F"
    vermilion-ink: "#FFB4A3"
    amber-soft: "#3B2506"
    amber-ink: "#FCD34D"
    amber-border: "#D97706"
```

## Typography

Three Google Font families establish clear Swiss hospitality hierarchy:
- **Bricolage Grotesque** (`headline`) for the QueUp wordmark, ticket-stub `Q` mark, clinic names, card titles, and primary action labels.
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
    fontFamily: "Bricolage Grotesque"
    fontSize: 24px
    fontWeight: 700
    lineHeight: 30px
    letterSpacing: -0.5px
  headline-md:
    fontFamily: "Bricolage Grotesque"
    fontSize: 18px
    fontWeight: 700
    lineHeight: 24px
    letterSpacing: -0.25px
  title-sm:
    fontFamily: "Bricolage Grotesque"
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
    fontFamily: "Bricolage Grotesque"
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

Hierarchy relies on surface contrast (`#FFFFFF` porcelain ticket card resting on `#F8F5EE` warm linen ground), crisp 1px structural borders (`#DCD8CE`), and a subtle physical paper shadow on the centerpiece ticket card. No heavy shadows, no glassmorphism, and no backdrop blurs.

## Shapes

Architectural corners with restrained radii: crisp `8px` (`DEFAULT`) corners for cards and buttons, and pill (`9999px`) badges for live status and queue tags. The centerpiece ticket uses semicircular side notches and a dashed horizontal perforation divider to evoke a physical tear-off ticket.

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
