# Design system

A dense, neutral list in the manner of Linear, chosen by the owner on 2026-12-22 (proposal D). It replaced the green
cards of the same day, which looked like any generated dashboard. Four rules keep it apart from that look:

1. Accounts are rows of one table, not a grid of equal cards. The same limits share a column, so they can be compared.
2. The recommendation is the first group of that table. It has no banner, gradient or giant number.
3. Greys only. Colour means "little left" or "a problem", or belongs to the logo of a provider.
4. Lines and space separate things. Only controls, messages and what floats have a frame.

The wireframes in `docs/wireframes` still define the content of each screen, not its look.

## Colour tokens

Defined once in `apps/desktop/src/styles.css`. `src/tokens.test.ts` reads that file and checks every pair.

| Token | Light | Dark | Use |
|---|---|---|---|
| `side` | `#F0F0F2` | `#1A1B1E` | Menu, group headers, foot of the tray panel |
| `bg` | `#FCFCFD` | `#212226` | Main panel, inside of inputs, lists that open |
| `card` | `#F4F4F6` | `#292A30` | Row under the pointer, buttons, messages |
| `raised` | `#E6E6EA` | `#323339` | Selected page, hover, empty part of a bar |
| `line` | `#E0E0E5` | `#313238` | Dividers (decoration) |
| `line-strong` | `#74767F` | `#858791` | Edges of inputs, unknown bar, columns of a chart |
| `text` | `#1B1C1F` | `#ECECEE` | Main text |
| `muted` | `#5A5C65` | `#A5A7B0` | Secondary text |
| `accent` | `#26272C` | `#ECECEE` | Main action, focus, switch that is on |
| `accent-strong` | `#000000` | `#FFFFFF` | Main action under the pointer |
| `on-accent` | `#FFFFFF` | `#1A1B1E` | Text on `accent` |
| `quota-ok` | `#4D4F59` | `#C9CBD3` | Bar with more than 25% left |
| `quota-warn` | `#7A4F00` | `#E9B04C` | 11-25% left |
| `quota-critical` | `#A03410` | `#FF9A6C` | 1-10% left and problems |
| `quota-exhausted` | `#AB1F38` | `#FF8585` | Nothing left |
| `quota-unknown` | `#5A5C65` | `#A5A7B0` | Unknown |

Text must reach 4.5:1 and meaningful graphics 3:1 on `side`, `bg`, `card` and `raised`. A percentage takes a colour
only when little is left, so that colour always means something.

The theme is dark unless the user chooses light or the one of Windows. Rust sets the native theme, WebView2
reports it as `prefers-color-scheme`, and `light-dark()` picks the colour, so title bar and page always agree.

## Provider logos

`ProviderLogo` draws the mark of each provider without a frame, always next to its name in text, and never as a
decoration of the app itself. The files come from Lobe Icons 1.107.0 (MIT, `src/logos/LICENSE`) and are part of the
build: nothing is downloaded. Marks of one colour follow the text; the others keep their own colours. They belong to
their owners, and the README says that Argos is not affiliated with them. The owner chose on 2026-12-22
to keep the logos, knowing that OpenAI (<https://openai.com/brand/>) and Anthropic (Trademark Guidelines) ask for
permission, and that GitHub retired the head of Copilot (<https://brand.github.com/brand-identity/copilot>). This comes
from search summaries of 2026-12-22, not from the full texts. The rules of Google and OpenCode are `UNVERIFIED`.

## Type, space, shape, motion

- Family: Segoe UI Variable, which comes with Windows 11, then Segoe UI. Cascadia Mono only for codes and settings.
  No font downloads.
- Every page has the same column, centred and at most 960 px wide. Its title, its lines and its tables share both edges.
- Sizes, from the first thing to read to the last: 26 (what a chart says), 22 (title of the page), 16 (section),
  13 semibold (part of a section), 13 (body), 12 grey (headings of columns, notes). Weights 400, 500
  and 600. Nothing below 12 px.
- Spacing: multiples of 2 px. Radius: 6 px for controls, 8 px for the main panel and what floats. A shadow only under
  an open list and the palette. No glass or gradients.
- Icons: Lucide, 11-17 px, with text.
- Motion: only the knob of a switch, and not when Windows asks for less motion.

## Components

`pnpm --dir apps/desktop dev` serves every component in every state at `/dev/gallery.html` (`?es` for Spanish).
`/dev/app.html` is the whole app with the same made-up data; its first lines explain the options. Neither is part of
the build.

| Component | Rules |
|---|---|
| `QuotaBar` | Shows the share that is **left**, like the text next to it, "68% left". Unknown: hatched, no fill. Exhausted: empty plus icon and text |
| `QuotaText` | Percent left, rounded down. "<1%" when almost nothing is left; "Used up" only at zero |
| `ResetCountdown` | "resets in 2 hr 14 min"; the tooltip has the local day and time. Updates once a minute. Approximate values say "about". In a narrow list, an icon replaces the words, and screen readers still get them |
| `FreshnessBadge` | "4 min ago", "stale, 3 hr ago", "reset, waiting for sync", "never synced" |
| `SourceBadge` | Icon and text: Official, Manual, Estimated. A row shows it only when the source is not official |
| `ProviderLogo` | See "Provider logos" |
| `AccountTable` | One row for each account and one column for each kind of limit, grouped by what is left. Each cell has a large number, "68% left", its bar and its reset in words. A dash means that the account does not have that limit. A used up account says when it comes back, the soonest goes first, and its other limits step back, because they cannot be used. The whole row opens the account. In a narrow window the age moves under the name |
| `AdvisedAccounts` | The table with the recommended account in the first group. The task is part of its header, with the whole reason below and the other options one click away. Without a recommendation it says so, and why |
| `OverviewNote` | The answer in one sentence below the title: how many accounts have quota left, and which one comes back next |
| `AccountLimits` | The limits of one account, with large numbers |
| `Section` | A title on the left and its content on the right, with a line above. `wide` puts the title above, for tables and charts |
| `PageTitle` | The title of a page, one line about it and its actions at the right. A page always opens at its top |
| `WindowButtons` | The three window buttons, drawn by the page. The strip above the page moves the window, and a double click maximizes it. The snap menu of Windows opens with Win+Z, not from the button |
| `Choice` | A native list with our look (`appearance: base-select`), so keyboard and screen readers work as in Windows. An older WebView2 shows its own look. `inline` makes it part of a sentence |
| `Segments` | Two to four short options, all in sight. Longer lists use `Choice`, with a heading for each provider when it lists accounts |
| `Switch` | On or off, saved at once. It is an eye: closed when off, open with iris and pupil when on |
| Scroll bars | Thin, `line-strong`, and `muted` under the pointer. Without arrows |
| `ManualForm` | Percent left and optional reset for each limit. Empty limits are not saved |
| `Palette` | Pages, actions and accounts by name. Ignores accents and case. Esc or a click outside closes it |
| `EmptyState` | One sentence and one action |
| `ErrorState` | What happened, what still works, one action |

The displayed number is always **percent left**. Providers report it differently, so adapters normalise
the direction and tests cover it.

## Interaction

Hover, active, focus-visible (2 px `accent` ring with 2 px offset), disabled and loading states for every
control. Targets are at least 30 px high, except links inside a line, above the 24 px of WCAG 2.2 AA.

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

One series in grey, so there is no legend. `Columns` starts with what the chart says, "85%, the highest value", and that
column has the `accent` colour. A column is at most 24 px wide and the scale has three lines. Steps without data are one
striped area that says so, never a zero, and the chart starts near the first value. The pointer shows the value of a
column, and every chart has a table with the same values in words. Two charts next to each other have the same height.
The tables of a page share their columns, so that they line up from one section to the next.

## Copy

Short. Labels and choices start with a capital letter; data inside a line does not. The texts are in `apps/desktop/src/i18n`; this file does not
repeat them.

Strings live in locale files and use i18next plurals. CI fails on missing keys or hardcoded text.

## Logo

The green eye is the icon of the app in Windows and in the tray. Inside the window, `Mark` draws a simple eye in the
colour of the text.

An eye, for Argos, the watchman of many eyes. Its iris is a quota gauge of eight parts and its pupil is a block
cursor. Colours: `#5ee0a8`, `#1f4736`, `#d9fbea` and `#070a08`.
`apps/desktop/icon.svg` is the source for 40 px and more; `icon-small.svg` has a plain ring for 16 to 32 px. Both make
`src-tauri/icons`; the ICO has 16, 20, 24, 32, 40, 48, 64 and 256 px.
