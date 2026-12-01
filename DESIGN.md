---
version: alpha
name: Zimer (Dark)
description: Zimer's design system — dark theme. The suite mock's Chinese-style surface layer (glass cards, pill chips, 8/14/20 radius) sits on the LobeHub token model (typography, spacing, controls, motion, component and voice rules) with Zimer's colors: pumpkin primary and Zimer's semantic palette. Components must read semantic tokens, never hard-code hex. Canonical spec for all Zimer UI work; supersedes the Material 3 system previously documented in docs/design-system.md.
colors:
  colorPrimary: "#fb923c"
  colorSuccess: "#34d399"
  colorWarning: "#fbbf24"
  colorError: "#f87171"
  colorInfo: "#60a5fa"
  colorText: "#f5f5f4"
  colorTextSecondary: "#a1a1aa"
  colorTextTertiary: "#81818a"
  colorTextQuaternary: "#52525b"
  colorTextOnFilled: "#08090a"
  colorBgLayout: "#08090a"
  colorBgContainer: "#0d0d0f"
  colorBgContainerSecondary: "#0a0b0c"
  colorBgElevated: "#16171a"
  colorBgSpotlight: "#1e1f23"
  colorBorder: "rgba(255, 255, 255, 0.14)"
  colorBorderSecondary: "rgba(255, 255, 255, 0.08)"
  colorFill: "rgba(255, 255, 255, 0.10)"
  colorFillSecondary: "rgba(255, 255, 255, 0.06)"
  colorFillTertiary: "rgba(255, 255, 255, 0.04)"
  colorFillQuaternary: "rgba(255, 255, 255, 0.02)"
typography:
  fontFamily: Geist, -apple-system, BlinkMacSystemFont, "Segoe UI Variable Display", "Segoe UI", Roboto, "Helvetica Neue", Arial, "HarmonyOS Sans SC", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei UI", "Microsoft YaHei", ui-sans-serif, system-ui, sans-serif
  fontFamilyCode: "Geist Mono", ui-monospace, SFMono-Regular, "SF Mono", Menlo, "Cascadia Code", Consolas, "HarmonyOS Sans SC", monospace
  fontSizeSM: 12
  fontSize: 14
  fontSizeLG: 16
  fontSizeXL: 20
  lineHeight: 1.5714
  lineHeightSM: 1.6667
  fontSizeHeading1: 38
  fontSizeHeading2: 30
  fontSizeHeading3: 24
  fontSizeHeading4: 20
  fontSizeHeading5: 16
  fontWeightStrong: 600
spacing: { XXS: 4, XS: 8, SM: 12, base: 16, MD: 20, LG: 24, XL: 32 }
radius: { borderRadiusXS: 4, borderRadiusSM: 6, borderRadius: 8, borderRadiusLG: 14, borderRadiusXL: 20 }
controls: { controlHeightSM: 28, controlHeight: 36, controlHeightLG: 40 }
elevation:
  boxShadowTertiary: "0 3px 1px -1px rgba(26,26,26,0.06)"
  boxShadowSecondary: "0 8px 16px -4px rgba(0,0,0,0.2)"
  boxShadow: "0 20px 20px -8px rgba(0,0,0,0.24)"
---

# Zimer

Zimer is a solo time tracker: timer to invoice in two clicks. Calm, dense where density helps, content-first. The user's work — timers, hours, invoices — stays in focus; the interface carries state and hierarchy, not decoration.

Design values (LobeHub's, adopted from Ant Design): **Natural · Meaningful · Certainty · Growth.**

- Natural — follow how people scan; the running timer is always the most prominent thing on its page.
- Meaningful — every element names its job or gets cut. Color carries meaning, not decoration.
- Certainty — same problem, same pattern, every surface including the extension popup. Explicit states, never guessed.
- Growth — start simple (two pricing options, one job), reveal depth as the user needs it.

## Colors

Consume tokens by name (`--color-text`, `--color-bg-container`, …). Never hard-code the hex above in a component.

- Text ranks with the neutral ramp: `colorText` → `colorTextSecondary` → `colorTextTertiary` → `colorTextQuaternary` (disabled). Rank information with this ramp before reaching for color.
- Text on a saturated semantic fill (the solid-error button) uses `colorTextOnFilled` — dark text on the fill (white on the error fill is ~2.8:1; dark is ~7.2:1). The primary fill is the exception: it keeps the per-theme `--on-primary`. Never use a `colorBg*` surface token as a text color.
- Surfaces get lighter as they rise in dark: `colorBgLayout` (canvas) → `colorBgContainer` → `colorBgElevated` (popovers, menus, modals) → `colorBgSpotlight` (tooltips). `colorBgContainerSecondary` gives subtle separation within a container. Don't flatten the stack.
- Borders and fills are translucent white so they layer over any surface. `colorBorderSecondary` is the everyday divider; `colorBorder` is the stronger edge.
- `colorPrimary` is pumpkin `#fb923c` — Zimer's deliberate brand exception to LobeHub's monochrome default. It is reserved for the single most important action per view, the running-timer state, and links. Don't spread it as decoration.
- No ambient glow or decorative color wash anywhere. Color carries state and hierarchy, not decoration.
- Status is a tinted chip + a word, never color alone: the functional color's derived Bg tint behind its own hue as text — Draft (neutral), Sent (info), Paid (success), Overdue (error), Running (success, with dot).
- Each functional color exposes derived ramp tokens (`--color-*-bg` tints for chips and washes, `--color-*-hover` / `--color-*-active` for solid fills, `--color-*-border`); consume the tokens instead of hand-mixing.

### Light scheme

Dark is the reference scheme above. Light mode redefines the same tokens, so components never carry a light variant of their own. The app's `<html data-scheme>` holds the **Appearance** setting (Settings › Preferences): **System** (the default; follows the device), **Light** or **Dark**, stored per workspace and rendered server-side so the first paint is right. Public pages (landing, Zinvoices) keep their own looks.

| Token | Light value |
|---|---|
| `colorText` / `Secondary` / `Tertiary` / `Quaternary` | `#18181b` / `#52525b` / `#71717a` / `#a1a1aa` |
| `colorTextOnFilled` | `#ffffff` (white on saturated fills) |
| `colorBgLayout` / `colorBgContainer` / `colorBgElevated` / `colorBgSpotlight` | `#ffffff` (the canvas and floating layers are white) |
| `colorBgContainerSecondary` | `#fafafa` |
| `colorBorder` / `colorBorderSecondary` | `rgba(0,0,0,0.12)` / `rgba(0,0,0,0.07)` |
| `colorFill` / `Secondary` / `Tertiary` / `Quaternary` | black at `0.08` / `0.05` / `0.035` / `0.02` |
| `colorSuccess` / `Warning` / `Error` / `Info` | `#16a34a` / `#d97706` / `#dc2626` / `#2563eb` |

- In light, the canvas is white and cards are faint gray washes with their 1px borders — the same structure as dark (surfaces as translucent washes, borders first), with floating layers white over a border and shadow.
- Each accent has a light tone deep enough for links and text on white, with white on its fill: Pumpkin `#c2410c`, Crimson `#b91c1c`, Blue `#1d4ed8`, Green `#15803d`, Yellow `#a16207` (`site/lib/theme.ts`).

## Typography

Geist sets UI and prose (LobeHub's stack verbatim, Chinese fallbacks included); Geist Mono sets numbers, always tabular so totals align. Scale is 12 / 14 / 16 / 20 — there is no 13px; off-scale sizes are drift, round to the nearest step and rank with the text ramp instead. Headings 38 → 16 at weight 600, tight tracking (-0.02em to -0.045em) on large sizes only. Line height is 1.5714 for body text, 1.6667 for small text.

## Layout

Spacing follows the 4px scale (4 / 8 / 12 / 16 / 20 / 24 / 32) for gaps, padding, and margins only — radius and icon sizes are separate dimensions. Tight inside a group (8), more between groups (16), most between sections (24–32). Cards pad 16–24.

- Don't make me tap: the timer home shows running timer, today, week, and unbilled on one screen.
- Forms sit at the top of a list, never below it.
- Less-used functions hide one layer down; editing hides one layer below that (progressive disclosure).
- Every surface is designed for mobile as its own pattern when the desktop pattern doesn't fit — never a shrunken desktop popover.
- No horizontal scrolling. Layouts fit their container or change pattern. The one exception is the calendar's Day timeline, a single strip that scrolls sideways through days; the page itself never scrolls sideways.
- Calendar: two views behind a Day | Week toggle, Day by default. **Day** is one horizontal timeline, sun-up (6 AM) to sundown (8 PM) per day, loading days at either edge as it scrolls; the night between two days folds to a narrow tinted band that opens on click. **Week** is seven vertical columns, each a calendar day midnight to midnight, with 12 AM–6 AM and 8 PM–12 AM folded into bands at the top and foot; the grid fits the height it has. Stats live behind a header button and popover, not beside the grid. Entries never overlap: a drag stops at a neighbour or settles in the nearest gap that fits. Drag to create, drag to move (across day, night and days), drag an edge to resize — each uncut edge of an editable card carries a pill grip, shown on hover, focus or drag, with a resize cursor — 15-minute snap; hover shows the slot.
- Sidebar (600px and wider): 208px with icon + label rows, or collapsed to a 68px icon rail by the toggle beside the logo; in the rail the logo mark gives way to that toggle on hover or focus. Width, labels and wordmark animate (200ms, standard easing); icons hold their position, centered in the rail, and each shows its label as a tooltip there. The choice is remembered per browser and applied before first paint, so pages never replay the animation. Compact screens keep the bottom bar.
- Prefer icon buttons with tooltips (the app's own Tooltip component) over labeled buttons, except where a labeled control is kept for findability.

## Elevation & Depth

Borders first, shadows last, exactly as LobeHub: translucent 1px borders are the primary separator between content (this repeals the former no-borders rule). Hierarchy comes from tonal surfaces and borders, so most cards need no shadow — a `colorBorderSecondary` edge is enough. Lift only what genuinely floats, using the three tiers: panels `boxShadowTertiary`, popovers/menus `boxShadowSecondary`, modals `boxShadow`. Surfaces are a translucent white wash over the canvas (the suite's glass cards); hierarchy still comes from borders and tonal steps, and translucency stays in surfaces, borders, and fills.

## Motion

Motion clarifies change; it is never decoration. 100–200ms for state changes and popovers, up to ~300ms for overlays and modals, physical easing. Honor `prefers-reduced-motion` by dropping nonessential animation. No looping or attention-grabbing animation — with one exception: the running entry card's sheen (see Entry cards). It is slow (one pass every ~2.4s), low-contrast, loops seamlessly, and stops under `prefers-reduced-motion`.

## Shapes

One radius family per view, the suite's scale with no exceptions: 4 (small inner details), 6 (small controls), 8 (buttons, inputs — the default), 14 (cards), 20 (auth cards, public sheets, modals). Fully round only for pills, avatars, and circular icon buttons.

## Components

Icons come only from the app's `icon()` system (`site/lib/icons.ts`, inline SVG). Never use emoji or text glyphs as action icons.
Use Zimer's existing shared components and server templates; don't hand-roll a new one when an existing one does the job. The UI lab page (`/ui-lab`, dev-only) renders every component in every state — check there before inventing a variant. Abstraction only at 3+ uses; two uses stay inline.

- One primary (pumpkin fill) button per view. Default buttons are surface fill + border. Danger is error-tinted; the destructive confirm is solid error.
- Control heights: 28 / 36 / 40. Default 36.
- Disabled uses `colorTextQuaternary` + not-allowed cursor. Every interactive element shows a visible `:focus-visible` ring.
- HTMX states are design states: the `htmx-request` class drives loading buttons; toasts arrive as out-of-band swaps and confirm outcomes by name.

### Entry cards

A calendar entry card says several things at once, so each visual channel carries exactly one meaning and states combine without colliding.

| Channel | Meaning |
|---|---|
| Hue | The client — never a status. Clients pick a preset (Orange, Amber, Green, Blue, Violet, Pink, Red) or a custom color. |
| Fill strength | Billing state. **Tinted**: billable, not yet Zinvoiced. **Faded**: on a Zinvoice — locked, it can't be dragged. **Hollow** (surface fill, border only): non-billable — counted, never Zinvoiced. |
| Motion | **Running**: a slow sheen sweeps the card while its Zimer runs. |
| Dashed edge | Structure. **One dashed edge**: the entry continues past sundown or sun-up into the next section. **All-dashed pumpkin border** on a pumpkin tint: a draft being drawn, not saved yet. |

- Cards are opaque. Tints mix the client color into the container surface — `color-mix(in srgb, <client> 18%, var(--color-bg-container))` — never into transparency, so grid lines, the hover slot, and night shading never show through. Faded is 7% with a `colorBorder` edge and `colorTextSecondary` text; hover deepens the tint to 26%; the border is the client at 50%.
- No colored accent bar: the card's hue lives in its fill and 1px border (see Do's and Don'ts).
- Never put a status hue (success green, error red) on a card. Running is shown by motion, not color — a green "running" card is indistinguishable from a green client.
- States combine by channel: a running non-billable entry is hollow with the sheen; a Zinvoiced entry that runs into the night is faded with a dashed edge.
- State is never color alone: each card's accessible name ends with its state ("Zinvoiced", "Non-billable", "Running"), and the calendar offers a Key that explains every channel.

## Voice & Content

Canonical terms, never synonym drift: **Zimer** (a timer), **Zinvoice** (an invoice), Client, Project, Entry. In user-facing copy "timer" is written Zimer and "invoice" is written Zinvoice; code identifiers and routes stay plain.

- Buttons are verb + noun (`Send Zinvoice`, `Add client`), never bare Confirm / OK / Submit.
- The public Zinvoice page uses the same term everywhere: heading, browser tab, and OG tags all say Zinvoice.
- An action keeps the same name through its flow: Send produces "Zinvoice #1041 sent to Northwind Legal."
- Hours carry one format per meaning: decimal at two places (`18.50`) in the billing table, where hours multiply by the rate; a duration (`18h 30m`) everywhere time is read out (calendar, time breakdown, tracked-time totals).
- In-progress states use a present participle with an ellipsis (`Saving…`, `Sending…`).
- Plain words, sentence case, no hype, no filler. 80% information, 20% warmth; warmth is at most one sentence and always followed by the next step.
- Errors explain what happened and how to fix it, in place, without apologizing.
- An empty state is an invitation to act, with the action on it.

## Do's and Don'ts

- Do read semantic tokens. Don't hard-code hex from this file.
- Do design all four data states — empty, loading, error, success. Don't ship only the happy path.
- Do signal status with a tinted icon chip + word in toasts and alerts. **Don't use a thick colored side border (left accent bar) on cards, toasts, or alerts — ever.**
- Do keep `colorBg*` surfaces and `colorText*` / `colorFill*` scales distinct. Don't swap a surface token for a text token.
- Do hold WCAG AA contrast (4.5:1 body text) and a visible focus ring.
- Don't add code comments to carry design intent — this file carries it; code carries itself.
