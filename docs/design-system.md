# Design system

Dense, quiet and legible, closer to an instrument than to a marketing page. No gradients, glass, heavy
shadows, large radii or decorative motion.

## Colour tokens

| Token | Light | Dark | Use |
|---|---|---|---|
| `bg` | `#F6F7F5` | `#121513` | Window |
| `surface` | `#FFFFFF` | `#1A1E1B` | Rows, panels |
| `border` | `#D5DAD5` | `#303630` | Dividers |
| `border-strong` | `#7C867E` | `#748077` | Inputs, bar outline |
| `text` | `#171B18` | `#EAEEEA` | Main text |
| `text-muted` | `#556058` | `#A3AEA6` | Secondary text |
| `accent` | `#17614A` | `#6CC9A5` | Primary action, focus, selection |
| `on-accent` | `#FFFFFF` | `#0D1F18` | Text on accent |
| `quota-ok` | `#2C7A55` | `#5DB98B` | 0-74% used |
| `quota-warn` | `#8F5B00` | `#DDA63A` | 75-89% used |
| `quota-critical` | `#B23A1E` | `#F08463` | 90-99% used |
| `quota-exhausted` | `#8E1F3B` | `#F0809A` | 100% used |
| `quota-unknown` | `#626C65` | `#96A199` | Unknown |

Text must reach 4.5:1 and meaningful graphics 3:1 on `bg` and `surface`; a script checks every pair.

Provider accents are a 3 px marker beside a text name. No provider logos.

## Type, space, shape, motion

- Family: Segoe UI Variable, then system UI. No font downloads. Numbers use `tabular-nums`.
- Sizes: 12, 13 (body), 15, 20, 28. Weights 400 and 600. Nothing below 12 px.
- Spacing: 4, 8, 12, 16, 24, 32. Radius: 4 for controls, 6 for panels.
- Elevation: borders only; one small shadow for popovers and dialogs.
- Motion: 120 ms for state changes, none for numbers. `prefers-reduced-motion` removes it.
- Icons: Lucide, 16 px, always with text or an accessible name.

## Components

| Component | Rules |
|---|---|
| `QuotaBar` | Fills with the **used** share. Always next to the text "68% left". Unknown: hatched, no fill. Exhausted: full plus icon and text |
| `ResetCountdown` | "Resets in 2 h 14 min (today 15:30)". Updates once a minute. Approximate values start with "about" |
| `FreshnessBadge` | "Updated 4 min ago", "Stale · 3 h ago", "Reset, waiting for sync", "Never synced" |
| `SourceBadge` | Icon and text: Official, Manual, Estimated. Tooltip explains the source |
| `AccountRow` | Alias, windows, reset, freshness, sync. Expands with Enter |
| `ProviderGroup` | Name, health, accounts in the order defined under "Availability" in `architecture.md` |
| `EmptyState` | One sentence and one action |
| `ErrorState` | What happened, what still works, one action |

The displayed number is always **percent left**. Providers report it differently, so adapters normalise
the direction and tests cover it.

## Interaction

Hover, active, focus-visible (2 px `accent` ring with 2 px offset), disabled and loading states for every
control. Targets are at least 28 px high, above the 24 px of WCAG 2.2 AA.

| Shortcut | Action |
|---|---|
| Ctrl+K | Command palette |
| Ctrl+R | Sync all |
| Ctrl+N | Add account |
| Ctrl+1 / 2 / 3 | Overview / Accounts / Settings |
| Esc | Close panel or popover |

Live regions announce sync results, never the countdown. Themes: automatic, light, dark. Windows high
contrast is supported through `forced-colors`.

## Copy

| Key | English | Spanish |
|---|---|---|
| `quota.left` | {n}% left | {n}% libre |
| `quota.unknown` | Unknown | Desconocido |
| `quota.exhausted` | Used up | Agotada |
| `reset.in` | Resets in {duration} ({when}) | Se restablece en {duration} ({when}) |
| `fresh.stale` | Stale · {age} ago | Desactualizado · hace {age} |
| `error.auth` | Session expired. Sign in again. | La sesión expiró. Inicia sesión de nuevo. |
| `empty.title` | See how much quota you have left | Mira cuánta cuota te queda |
| `empty.body` | Add an account to start. Everything stays on this PC. | Agrega una cuenta para empezar. Todo queda en este PC. |

Strings live in locale files and use i18next plurals. CI fails on missing keys or hardcoded text.
