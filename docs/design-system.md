# Design system

A calm panel of cards, dark green by default, chosen by the owner on 2026-12-22 (proposal A). It replaced the console
look of 2026-12-21. A menu on the left, one title for each page, and every group of data on a card. The wireframes in
`docs/wireframes` still define the content of each screen, not its look.

## Colour tokens

Defined once in `apps/desktop/src/styles.css`. `src/tokens.test.ts` reads that file and checks every pair.

| Token | Light | Dark | Use |
|---|---|---|---|
| `side` | `#EEF3F0` | `#0B0F0D` | Menu, foot of the tray panel |
| `bg` | `#F5F8F6` | `#101512` | Window, inside of inputs |
| `card` | `#FFFFFF` | `#161D19` | Cards and dialogs |
| `raised` | `#DDE8E1` | `#202A25` | Selection, hover, buttons, logo tiles, empty part of a bar |
| `hero` | `#DCF1E5` | `#142E24` | Recommendation |
| `line` | `#D3DDD7` | `#28332D` | Edges of cards, dividers (decoration) |
| `line-strong` | `#66786D` | `#75897D` | Inputs, unknown bar |
| `text` | `#122018` | `#EDF4EF` | Main text |
| `muted` | `#475A4E` | `#9DAFA5` | Secondary text |
| `accent` | `#0B6340` | `#5EE0A8` | Main action, focus, selected icon, charts |
| `accent-strong` | `#084B30` | `#86ECC0` | Main action under the pointer |
| `on-accent` | `#FFFFFF` | `#06281A` | Text on `accent` |
| `quota-ok` | `#0B6340` | `#5EE0A8` | Bar with more than 25% left |
| `quota-warn` | `#744700` | `#F2B84B` | 11-25% left |
| `quota-critical` | `#A02F0C` | `#FF8A5C` | 1-10% left and problems |
| `quota-exhausted` | `#9B103C` | `#FF7D9C` | Nothing left |
| `quota-unknown` | `#475A4E` | `#9DAFA5` | Unknown |

Text must reach 4.5:1 and meaningful graphics 3:1 on `side`, `bg`, `card`, `raised` and `hero`. A percentage takes a colour
only when little is left, so that colour always means something.

The theme is dark unless the user chooses light or the one of Windows. Rust sets the native theme, WebView2
reports it as `prefers-color-scheme`, and `light-dark()` picks the colour, so title bar and page always agree.

## Provider logos

`ProviderLogo` draws the mark of each provider on a `raised` tile, always next to its name in text, and never as a
decoration of the app itself. The files come from Lobe Icons 1.107.0 (MIT, `src/logos/LICENSE`) and are part of the
build: nothing is downloaded. Marks of one colour follow the text; the others keep their own colours. They belong to
their owners, and the README says that Argos is not affiliated with them. The brand rules of each provider are
`UNVERIFIED` and must be read before the first release.

## Type, space, shape, motion

- Family: Segoe UI Variable, which comes with Windows 11, then Segoe UI. Cascadia Mono only for codes and settings.
  No font downloads.
- Sizes: 12, 13, 14 (body), 15 (section), 22-24 (titles), 32 (recommended percentage). Weights 400 and 600. Nothing
  below 12 px.
- Spacing: multiples of 4 px. Radius: 8 px for controls, 12 px for cards, 16 px for the recommendation. A shadow only
  under an open list. No glass or gradients.
- Icons: Lucide, 14-17 px, with text.
- Motion: only the knob of a switch, and not when Windows asks for less motion.

## Components

`pnpm --dir apps/desktop dev` serves every component in every state at `/dev/gallery.html` (`?es` for Spanish).
`/dev/app.html` is the whole app with the same made-up data; its first lines explain the options. Neither is part of
the build.

| Component | Rules |
|---|---|
| `QuotaBar` | Shows the share that is **left**, like the text next to it, "68% left". Unknown: hatched, no fill. Exhausted: empty plus icon and text |
| `QuotaText` | Percent left, rounded down. "<1%" when almost nothing is left; "Used up" only at zero |
| `ResetCountdown` | "resets in 2 hr 14 min"; the tooltip has the local day and time. Updates once a minute. Approximate values say "about". On cards, an icon replaces the words, and screen readers still get them |
| `FreshnessBadge` | "4 min ago", "stale, 3 hr ago", "reset, waiting for sync", "never synced" |
| `SourceBadge` | Icon and text: Official, Manual, Estimated. A card shows it only when the source is not official |
| `ProviderLogo` | See "Provider logos" |
| `AccountCard` | Logo, alias, provider, each window and freshness. On the overview the whole card opens the account |
| `AccountGrid` | Cards in the order defined under "Availability" in `architecture.md` |
| `Section` | A title and a card |
| `TitleBar` | Logo, name and the three window buttons, drawn by the page. It moves the window, and a double click maximizes it. The snap menu of Windows opens with Win+Z, not from the button |
| `Choice` | A native list with our look (`appearance: base-select`), so keyboard and screen readers work as in Windows. An older WebView2 shows its own look |
| `Switch` | On or off, saved at once. It is an eye: closed when off, open with iris and pupil when on |
| Scroll bars | Thin, `line-strong`, and `accent` under the pointer. Without arrows |
| `ManualForm` | Percent left and optional reset for each limit. Empty limits are not saved |
| `Palette` | Pages, actions and accounts by name. Ignores accents and case. Esc or a click outside closes it |
| `EmptyState` | One sentence and one action |
| `ErrorState` | What happened, what still works, one action |

The displayed number is always **percent left**. Providers report it differently, so adapters normalise
the direction and tests cover it.

## Interaction

Hover, active, focus-visible (2 px `accent` ring with 2 px offset), disabled and loading states for every
control. Targets are at least 32 px high, except links inside a line, above the 24 px of WCAG 2.2 AA.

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

Short. Labels and choices start with a capital letter; data inside a line does not. The texts are in `apps/desktop/src/i18n`; this file does not
repeat them.

Strings live in locale files and use i18next plurals. CI fails on missing keys or hardcoded text.

## Logo

An eye, for Argos, the watchman of many eyes. Its iris is a quota gauge of eight parts and its pupil is a block
cursor. Colours: `#5ee0a8`, `#1f4736`, `#d9fbea` and `#070a08`.
`apps/desktop/icon.svg` is the source for 40 px and more; `icon-small.svg` has a plain ring for 16 to 32 px. Both make
`src-tauri/icons`; the ICO has 16, 20, 24, 32, 40, 48, 64 and 256 px.
