# Design system

A calm utility that is opened, read and closed in seconds. The owner asked for less noise on 2026-12-26, which replaces
the table that gave an answer first. Five rules:

1. Three depths: **look** (what is left and when it comes back), **consult** (every limit and the history of one account)
   and **manage** (connection, subscription, name). Each one is a click below the one before.
2. Two pages, Quotas and Settings. An account opens next to the list, and adding one is a dialog over it.
3. One row and one percentage for each account: the limit that stops it first. Never a total of several accounts, because
   their limits are not equivalent.
4. Argos informs and does not recommend. Rows keep a fixed order, by provider and name, so a sync never moves them.
5. Text appears when it is needed. All is well needs no words; stale, incomplete, paused, failed and unknown always do.
   Deletion is never hidden. Terms and permissions of the providers are in the user guides, by decision of the owner
   (2026-12-26).

Greys only. Colour means "little left" or "a problem", or belongs to the logo of a provider. The green of Argos belongs to its
logo only: what the user has chosen or turned on is white, or black in the light theme (asked by the owner on 2026-12-26).
Lines and space separate things. Only controls, messages, groups of settings and what floats have a frame.

`docs/wireframes/index.html` has every screen, state, theme and window size with these colours and sizes.

## Colour tokens

Defined once in `apps/desktop/src/styles.css`. `src/tokens.test.ts` reads that file and checks every pair.

| Token | Light | Dark | Use |
|---|---|---|---|
| `side` | `#F0F0F2` | `#1A1B1E` | Top bar, foot of the tray panel |
| `bg` | `#FCFCFD` | `#212226` | Page, inside of inputs, lists that open |
| `card` | `#F4F4F6` | `#292A30` | Row under the pointer, buttons, messages |
| `raised` | `#E6E6EA` | `#323339` | Hover, empty part of a bar |
| `line` | `#E0E0E5` | `#313238` | Dividers (decoration) |
| `line-strong` | `#74767F` | `#858791` | Edges of inputs, unknown bar, columns of a chart |
| `text` | `#1B1C1F` | `#ECECEE` | Main text |
| `muted` | `#5A5C65` | `#A5A7B0` | Secondary text |
| `accent` | `#26272C` | `#ECECEE` | Main action, focus, checked box, switch that is on, chosen option or day |
| `accent-strong` | `#000000` | `#FFFFFF` | Main action under the pointer |
| `on-accent` | `#FFFFFF` | `#1A1B1E` | Text and ticks on `accent` |
| `quota-ok` | `#4D4F59` | `#C9CBD3` | Bar with more than 25% left |
| `quota-warn` | `#7A4F00` | `#E9B04C` | 11-25% left |
| `quota-critical` | `#A03410` | `#FF9A6C` | 1-10% left and problems |
| `quota-exhausted` | `#AB1F38` | `#FF8585` | Nothing left |
| `quota-unknown` | `#5A5C65` | `#A5A7B0` | Unknown |
| `iris` | `#13795A` | `#5EE0A8` | The logo |

Text must reach 4.5:1 and meaningful graphics 3:1 on `side`, `bg`, `card` and `raised`. A percentage takes a colour
only when little is left, so that colour always means something.

The theme is dark unless the user chooses light or the one of Windows. Rust sets the native theme, WebView2
reports it as `prefers-color-scheme`, and `light-dark()` picks the colour, so title bar and page always agree.

## Provider logos

`ProviderLogo` draws the mark of each provider without a frame, always next to its name in text, never replaced by a letter, and never as a
decoration of the app itself. The files come from Lobe Icons 1.107.0 (MIT, `src/logos/LICENSE`) and are part of the
build: nothing is downloaded. Marks of one colour follow the text; the others keep their own colours. They belong to
their owners, and the README says that Argos is not affiliated with them. The owner chose on 2026-12-22
to keep the logos, knowing that OpenAI (<https://openai.com/brand/>) and Anthropic (Trademark Guidelines) ask for
permission, and that GitHub retired the head of Copilot (<https://brand.github.com/brand-identity/copilot>). This comes
from search summaries of 2026-12-22, not from the full texts. The rules of Google and OpenCode are `UNVERIFIED`.

## Type, space, shape, motion

- Family: Segoe UI Variable, which comes with Windows 11, then Segoe UI. Cascadia Mono only for codes and settings.
  No font downloads.
- Every page has the same column, centred and at most 960 px wide, or 760 px in Settings. Its title, its lines and its tables share both edges.
- Sizes: 24 (title of the page), 20 (a percentage, a fact of the history, title of an open account or a dialog), 16 (section), 15 (name of an account), 14 (body), 13 (notes and headings of columns).
  Weights 400, 500 and 600. Nothing below 13 px, except the letters inside a chart or a logo.
- Frame: one top bar of 44 px with the logo, the pages, the commands, the bell and the window buttons. The page touches the edges
  of the window. Below 640 px the pages have their own line.
- Spacing: multiples of 2 px. Radius: 6 px for controls, 8 px for what floats, full for bars, which are 6 px high. A shadow only under
  an open list and the palette. No glass or gradients.
- Icons: Lucide, 11-17 px, with text, except the window buttons and the one of the commands, which have a hint. The menu
  has only words.
- Controls are 36 px high, and the parts of a `Segments` 30 px.
- An open account takes 420 px at the right of the list. In a window narrower than 860 px it takes the place of the list.
  It is not a dialog, so another row can be opened at once. Esc or the cross closes it, and the focus goes back to its row.
- The title bar stays in place when a field or calendar gets focus. Only the list and the account panel scroll.
- In both windows the focused row describes the limit, amount, reset and any warnings. The notification list takes
  focus when it opens and keeps the entries available for a retry if marking or clearing them fails.
- Rows have columns when the list has 768 px or more. Below that, the reset goes under the bar. The list measures itself,
  not the window. Nothing scrolls sideways.
- Motion: the knob of a switch, the tick of a box and the opening of a list, all under 150 ms, and not when Windows asks for less motion.

## Components

`pnpm --dir apps/desktop dev` serves every component in every state at `/dev/gallery.html` (`?es` for Spanish).
`/dev/app.html` is the whole app with the same made-up data; its first lines explain the options. Neither is part of
the build.

| Component | Rules |
|---|---|
| `FilterBar` | Three lists over the rows, with two accounts or more: limit, provider and what is left. A limit also decides what each row shows. An active filter is highlighted, with how many accounts are in sight and a button to clear it. The choice lives until the window closes, so that no account is hidden at the next start |
| `Toast` | Progress and results at the foot of the page. A sync that comes too soon says that the data is recent, or that Argos just tried when the last attempt failed. If a notification change fails after the list closes, the message appears here |
| `AccountList` | One row for each account: logo, name and provider, then the limit that stops it first in a column of its own ("5 hours", "Weekly", "Monthly"), what is left of it, and its reset. A percentage never appears without the name of its limit. Below the provider, only what is out of the ordinary. The whole row opens the account, and the open one stays marked. Its tooltip has the local day and time of the reset. The arrows, Home and End move between rows, also in the tray panel |
| `ResetCell` | "In 2 hr 14 min" under the heading "Resets", or the moment when the limit is used up, "Today 18:30". A narrow list has no heading, so it says the full sentence, as screen readers hear it |
| `RowNotes` | What is out of the ordinary in a row: a problem, the age of old values, a source that is not official, a pause |
| `AccountPanel` | The open account: its title, then three `Tabs`: Limits, History and Account. A problem and a new program that Argos runs are above every view |
| `AddAccount` | A dialog of two steps: the provider, then the name and the connection. The providers are in two groups: the ones that Argos reads and the ones whose values the user writes. "How it works" opens. It has no notices about terms or permissions: the user guides have them. Closing it cancels a sign-in that waits for the browser. A click outside does not close it |
| `Tabs` | Views of one thing, with the look of `Segments`. The arrows, Home and End move. A view is made when it is first opened, and keeps what was typed |
| `Fold` | A part that is closed until asked for |
| `QuotaBar` | 6 px high. Shows the share that is **left**, like the text next to it, "68% left". Unknown: hatched, no fill. Exhausted: empty, with its text. |
| `QuotaText` | Percent left, rounded down. "<1%" when almost nothing is left; "Used up" only at zero. In a list the number is large |
| `ResetCountdown` | "resets in 2 hr 14 min"; the tooltip has the local day and time. Updates once a minute. Approximate values say "about". |
| `FreshnessBadge` | "4 min ago", "stale, 3 hr ago", "reset, waiting for sync", "never synced" |
| `SourceBadge` | Icon and text: Official, Manual, Estimated. A row shows it only when the source is not official |
| `ProviderLogo` | See "Provider logos" |
| `ActionRow`, `Status` | A message about an action sits next to its button, on the same centre line, on the side where the button does not move. It leaves after 6 seconds, with a check when all went well. A saved setting says it only to screen readers, because the control already shows it |
| `Notifications` | A bell in the top bar with the number of alerts that were not seen, on every page. It opens a list over the page: account, what happened and its age, and a click opens the account and marks the alert as seen. A button marks one or all of them as seen: they stay in the list, in grey, without the check button. "Clear all" empties it, and an empty list says so. Asked for by the owner on 2026-12-26, instead of a card over the list |
| `AccountLimits` | One card with a line for each limit: name, what is left, bar, moment of the reset and time until it. An estimate appears only when the limit may run out first |
| `AccountHistory` | The limit, three facts (highest use, times used up, peak hour), the pace, and two charts |
| `Section`, `Row` | A group of settings: an icon and a title over a card, with one line for each choice. The control is always at the right, and a short note goes under the name only when the name is not enough |
| `PageTitle` | The title of a page and its actions at the right. A page always opens at its top |
| `WindowButtons` | The three window buttons, drawn by the page. They touch the top right corner, 46 by 44 px each. The logo and the empty part of the top bar move the window, and a double click maximizes it. The snap menu of Windows opens with Win+Z, not from the button |
| `Choice` | A native list with our look (`appearance: base-select`): filled as a button, with an arrow that turns, and a tick next to the chosen option. Keyboard and screen readers work as in Windows. An older WebView2 shows its own look. |
| `Segments` | Two to four short options, all in sight. Longer lists use `Choice` |
| `Switch` | On or off, saved at once. The usual look, with the knob at the right and filled when on. The whole line can be clicked. `.check` is a box of 20 px with a tick that grows, for several options at once |
| Scroll bars | Thin, `line-strong`, and `muted` under the pointer. Without arrows |
| `ManualForm` | A table with a line for each limit: percent left and optional reset. Empty limits are not saved |
| `TimePicker`, `DatePicker` | The arrows move, Page Up and Page Down change the month, two digits go to an hour. Esc leaves the value as it was; a click outside keeps the choice. Below 420 px the clock sits under the calendar |
| `UpdateSettings` | One sentence: up to date, new version, or it could not be checked. When GitHub answers that nothing is published, there is nothing newer. Only a signature that is not valid is shown as an error |
| `Palette` | Accounts first, with their logo, provider and what is left, then actions with their shortcut. Finds words in any order, ignoring accents and case. The arrows and the pointer move the same mark. Esc or a click outside closes it |
| `EmptyState` | One sentence and one action |
| `ErrorState` | What happened, what still works, one action |

The displayed number is always **percent left**. Providers report it differently, so adapters normalise
the direction and tests cover it.

## Interaction

Hover, active, focus-visible (2 px `accent` ring with 2 px offset), disabled and loading states for every
control. Targets are at least 30 px high, except links inside a line, above the 24 px of WCAG 2.2 AA.

| Shortcut | Action |
|---|---|
| Ctrl+K | Command palette, and closes it. The other keys also work from there |
| Ctrl+R | Sync all |
| Ctrl+N | Add account |
| Ctrl+1 / 2 | Quotas / Settings |
| Up / Down, Home / End | Move between the accounts of a list |
| Esc | Close the dialog, the open account or the popover. Not while a field has the focus, so nothing typed is lost |

Only shortcuts that already work are shown in the interface.

After a page change the title gets the focus. So does the title of an account that opens, and its row when it closes. When a pressed button disappears, the focus moves to what replaced
it. A deletion always asks first, and the question starts with the focus on Cancel.

Live regions announce sync results, never the countdown. Themes: automatic, light, dark. Windows high
contrast is supported through `forced-colors`.

## Charts

One series in grey, so there is no legend. The facts above say what matters, and the
highest column has the `accent` colour. A column is at most 24 px wide and the scale has three lines. Steps without data are one
striped area that says so, never a zero, and the chart starts near the first value. The pointer shows the value of a
column, and every chart has a table with the same values in words.

## Copy

Short, and as a person would say it: Argos talks to the user ("you just synced"), says what happened and what to do next,
and keeps every limit, risk and condition exact. No "reset" in Spanish. Labels and choices start with a capital letter; data inside a line does not. The texts are in `apps/desktop/src/i18n`; this file does not
repeat them.

Strings live in locale files and use i18next plurals. CI fails on missing keys or hardcoded text.

## Logo

The green eye is the icon of the app in Windows. Inside the window, `Mark` draws the simple eye without its background, on whole
pixels, and with a pupil that follows the theme.

An eye, for Argos, the watchman of many eyes. Its iris is a quota gauge of eight parts and its pupil is a block
cursor. Colours: `#5ee0a8`, `#1f4736`, `#d9fbea` and `#070a08`.
`icon-small.svg` is the same eye with only its outline and its pupil. It is the source up to 40 px, where the iris was a
blur: the tray, the taskbar and the lists of the Explorer. Its pupil has whole pixels at each size. `icon.svg` is the
source from 48 px. Both make `src-tauri/icons`; the ICO has 16, 20, 24, 32, 40, 48, 64 and 256 px.
