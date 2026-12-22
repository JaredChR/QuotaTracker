# Design system

A dark technical panel that looks like a console, chosen by the owner on 2026-12-21: near-black with green,
monospaced text, sections drawn with lines, buttons drawn as `[ text ]`. No gradients, glass, shadows, rounded
corners or motion. The wireframes in `docs/wireframes` still define the content of each screen, not its look.

## Colour tokens

Defined once in `apps/desktop/src/styles.css`. `src/tokens.test.ts` reads that file and checks every pair.

| Token | Light | Dark | Use |
|---|---|---|---|
| `bg` | `#F4F7F5` | `#070A08` | Window |
| `raised` | `#E2EAE4` | `#18211C` | Selection, hover, status bar, empty part of a bar |
| `line` | `#C3CFC7` | `#223029` | Dividers (decoration) |
| `line-strong` | `#66786D` | `#6B7F73` | Inputs, unknown bar |
| `text` | `#122018` | `#DCEBE1` | Main text |
| `muted` | `#475A4E` | `#8FA398` | Secondary text |
| `accent` | `#0B6340` | `#5EE0A8` | Primary action, focus, selection, section titles |
| `quota-ok` | `#0B6340` | `#5EE0A8` | 0-74% used |
| `quota-warn` | `#744700` | `#F2B84B` | 75-89% used |
| `quota-critical` | `#A02F0C` | `#FF8A5C` | 90-99% used |
| `quota-exhausted` | `#9B103C` | `#FF6F91` | 100% used |
| `quota-unknown` | `#475A4E` | `#8FA398` | Unknown |

Text must reach 4.5:1 and meaningful graphics 3:1 on `bg` and `raised`.

The theme is dark unless the user chooses light or the one of Windows. Rust sets the native theme, WebView2
reports it as `prefers-color-scheme`, and `light-dark()` picks the colour, so title bar and page always agree.

No provider logos.

## Type, space, shape, motion

- Family: Cascadia Mono, which comes with Windows 11, then Consolas. No font downloads.
- Sizes: 12, 13 (body), 15 (title). Weights 400 and 600. Nothing below 12 px.
- Spacing: multiples of 4 px, 26 px of indentation under a section title. Radius: 0.
- Icons: Lucide, 14 px, always with text. Characters used as decoration (`>`, `[ ]`, `:~$`) are hidden from
  screen readers.

## Components

`pnpm --dir apps/desktop dev` serves every component in every state at `/dev/gallery.html` (`?es` for Spanish).
The gallery is not part of the build.

| Component | Rules |
|---|---|
| `QuotaBar` | Fills with the **used** share. Always next to the text "68% left". Unknown: hatched, no fill. Exhausted: full plus icon and text |
| `QuotaText` | Percent left, rounded down. "<1%" when almost nothing is left; "Used up" only at zero |
| `ResetCountdown` | "resets in 2 hr 14 min"; the tooltip has the local day and time. Updates once a minute. Approximate values say "about" |
| `FreshnessBadge` | "4 min ago", "stale, 3 hr ago", "reset, waiting for sync", "never synced" |
| `SourceBadge` | Icon and text: Official, Manual, Estimated. A row shows it only when the source is not official |
| `AccountRow` | Alias, freshness and one line for each window |
| `ProviderGroup` | Name and accounts in the order defined under "Availability" in `architecture.md` |
| `ManualForm` | Percent left and optional reset for each limit. Empty limits are not saved |
| `Palette` | Pages, actions and accounts by name. Ignores accents and case |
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
| Ctrl+1 / 2 / 3 / 4 | Overview / Accounts / Insights / Settings |
| Esc | Close the palette or the popover |

Only shortcuts that already work are shown in the interface.

After a page change the title gets the focus. When a pressed button disappears, the focus moves to what replaced
it. A deletion always asks first, and the question starts with the focus on Cancel.

Live regions announce sync results, never the countdown. Themes: automatic, light, dark. Windows high
contrast is supported through `forced-colors`.

## Charts

One series and one colour, `accent`, so there is no legend. Columns are at most 24 px wide. A striped mark is "no data".
The line above the chart follows the pointer, and every chart has a table with the same values in words.

## Copy

Short and lower case where it is data, as in a console. The texts are in `apps/desktop/src/i18n`; this file does not
repeat them.

Strings live in locale files and use i18next plurals. CI fails on missing keys or hardcoded text.

## Logo

An eye, for Argos, the watchman of many eyes. Its iris is a quota gauge of eight parts and its pupil is the block cursor
of a console. Colours: `#5ee0a8`, `#1f4736`, `#d9fbea` and `#070a08`.
`apps/desktop/icon.svg` is the source for 40 px and more; `icon-small.svg` has a plain ring for 16 to 32 px. Both make
`src-tauri/icons`; the ICO has 16, 20, 24, 32, 40, 48, 64 and 256 px.
