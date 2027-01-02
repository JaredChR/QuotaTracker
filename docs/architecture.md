# Architecture

Status: approved at Gate 2 (2026-12-21). Product name "Argos" is provisional.

## Goals and constraints

Priorities, in order: credential safety, truthful metrics, clarity, lightness, maintainability,
looks. The app only observes: it never switches accounts and never helps to evade limits.

## Components

```mermaid
flowchart LR
  UI[React webview] -- typed IPC, DTOs only --> APP[apps/desktop]
  APP --> CORE[app-core]
  CORE --> DOMAIN[core-domain]
  CORE -- ports --> STORAGE[storage: SQLite]
  CORE -- ports --> SECRETS[secrets: OS store]
  CORE -- ports --> PROV[providers]
  PROV --> HTTP[allowlisted HTTP client]
  PROV --> RUN[cli-runner]
  HTTP --> OC[opencode.ai]
  RUN --> CLI[codex / copilot / agy / claude]
```

| Crate | Responsibility | May depend on |
|---|---|---|
| `core-domain` | Types, invariants, reset and staleness rules. No I/O, no async, no clock access | nothing internal |
| `app-core` | Use cases, scheduler, retry, circuit breaker, alert rules, projection, port traits | `core-domain` |
| `storage` | SQLx repositories, migrations, retention, profile directories | `core-domain`, `app-core` ports |
| `secrets` | OS credential store and native prompt. Uses `unsafe` (ADR-0011) | `app-core` ports |
| `cli-runner` | Safe execution of official CLIs, over pipes. Uses `unsafe` for Job Objects (ADR-0011) | nothing internal |
| `providers` | One module per provider and the registry | `core-domain`, `app-core` ports, `cli-runner` |
| `apps/desktop` | Composition root, Tauri commands, tray, windows, React UI | all |

`providers` is one crate (ADR-0002). Dependencies point inwards only; CI checks this with
`cargo metadata`.

## Domain model

```rust
pub enum Known<T> { Known(T), Unknown(UnknownReason) }
pub enum UnknownReason { NotReported, NotSupported, NeverSynced, ParseFailed, WindowNotStarted }

pub struct Amount(i64);           // non-negative millionths
pub enum Unit { Percent, Tokens, Requests, Credits, Messages, Custom(String) }
pub enum SourceClass { Official, Local, Estimated, Manual }
pub enum WindowKind { Rolling { minutes: u32 }, Weekly, Monthly, Other }
pub enum Scope { Product, ModelGroup(String) }
pub struct Reset { at: UtcDateTime, precision: ResetPrecision /* Exact | Approximate */ }

pub struct QuotaWindow {
    key: WindowKey,               // stable per provider, e.g. "codex/300"
    kind: WindowKind,
    scope: Scope,
    unit: Unit,
    pool: Option<PoolId>,         // set when the limit is shared
}

pub struct QuotaMeasurement {     // private fields, validated constructor
    account_id: AccountId,
    window: QuotaWindow,
    reading: Known<Reading>,      // used, limit, remaining; at least one amount
    reset: Known<Reset>,
    source: SourceClass,
    validity: Validity,           // observed_at, stale_after
}
```

Invariants, enforced by constructors:

- Percent values outside 0-100 are rejected, not clamped; adapters report them as `ParseFailed`.
- `remaining` is derived only when `used` and `limit` are both known in the same unit. For
  `Percent`, the limit is 100 by definition.
- After `resets_at` passes, the old value is not shown as current. The view becomes
  "reset, waiting for sync". The app never assumes 0% used.
- Measurements in one `QuotaPool` are displayed and counted once.
- There is no `Undocumented` source class, so an adapter cannot use one (ADR-0005).

**Availability.** An account is only as available as its tightest window, so summaries use the lowest
known percent left among the windows that apply, and name that window. If any applicable window is
unknown or stale, the summary says so. When limits are split by model group, the best group decides, because
the account is still usable through it. An exhausted account is usable again at the last reset of its
exhausted windows. Accounts are sorted inside one provider: available first, then
by highest availability, then nearest reset, then exhausted, then unknown. Providers are never ranked
against each other.

Freshness is a derived view state: `Fresh`, `Stale` (after `stale_after`), `Expired` (window has
reset since), `Unknown`.

## Adapter contract

```rust
pub trait ProviderAdapter: Send + Sync {
    fn provider_id(&self) -> &ProviderId;
    fn transport(&self) -> Transport;                 // Http | Cli
    fn fetch<'a>(&'a self, account: &'a Account) -> BoxFuture<'a, Result<Vec<QuotaMeasurement>, ProviderError>>;
    fn revoke<'a>(&'a self, account: &'a Account) -> BoxFuture<'a, Result<(), ProviderError>>;
}
```

Sign-in and descriptors (names, consent text, required CLI version) join the trait with the first adapter and the
wizard that use them.

`ProviderError` is a `SyncErrorKind` plus an optional `retry_after`: `AuthExpired`, `NotEntitled`,
`RateLimited`, `CliMissing`, `CliOutdated`, `Timeout`, `Offline`, `UnexpectedFormat`, `Upstream`,
`Internal`. Errors never contain raw output.

An adapter receives only its own `Account`.

## CLI runner

1. Accept only an absolute path to a native `.exe` on a local disk, inside an install location known to the
   adapter, after resolving links. Shims (`.cmd`, `.ps1`) are refused. For npm Codex, use the vendored `codex.exe`.
2. Constant arguments owned by the adapter. No shell, no user-supplied arguments.
3. Start from an empty environment and add an allowlist (`SystemRoot`, `SystemDrive`, `USERPROFILE`, `APPDATA`,
   `LOCALAPPDATA`, `TEMP`, `TMP`, proxy variables, a `PATH` with only Windows folders) plus adapter variables.
4. Create the process suspended, assign it to a Job Object with kill-on-close, then resume it. The whole tree
   ends with the execution, even if this app crashes.
5. `CREATE_NO_WINDOW`; the working directory is an empty app-owned folder.
6. Total deadline 45 s, not counting the wait for the turn; output capped at 1 MiB; one CLI at a time for each provider, and up to
   three for Codex and Copilot, whose accounts have separate profiles.
7. Pipes only; no pseudoconsole. Of the error output, only the first 64 KiB are kept, to tell the causes of a
   failure apart; they are never logged or shown. ANSI sequences can be removed before parsing.

Two forms: `run` for one answer (`agy usage --json`) and `open` for a conversation by lines
(`codex app-server`). When a conversation ends, the runner closes stdin and drains any final stdout
within the remaining output allowance while waiting up to two seconds for the process to exit.
This keeps a full pipe from blocking shutdown and holding a provider slot.

Evidence: `agy` 1.5.7 hung forever without a console (1.6.1 does not). Through this runner, `--version` works
for `codex` 0.175.0 (0.8 s), `copilot` 1.0.103 (2.4 s) and `agy` 1.6.1 (8.2 s), one run each, 2026-12-21.

## Sync engine

- Default interval 15 min for CLI adapters and 5 min for HTTP. The user can only make it longer.
- Jitter of ±10%. Accounts that are due together start 2 s apart.
- One sync per account; a second request joins it and gets the same result.
- 30 s cooldown per account, also for manual syncs.
- Backoff: 1, 2, 4, 8 min, multiplied by a random factor from 0.5 to 1. `Retry-After` wins when it is longer (24 h at most),
  and manual syncs respect it too. Without a connection no attempt reaches the provider, so the wait never passes 15 min
  and the breaker does not apply.
- Circuit breaker: from the fifth consecutive failure on, one attempt every 30 to 60 min. `UnexpectedFormat`
  waits 30 min from the first failure. The state is only the stored failure count and next attempt, so a restart
  does not reset it.
- `AuthExpired` and `NotEntitled` stop retries until the user acts. `CliMissing` and `CliOutdated` are tried again after
  30 min, because a program can be locked by its own update or be slow when Windows starts.
- A sync is scheduled 60 s after the next known reset, if that comes before the interval ends.
- The schedule is read again at least every minute, so sleep and clock changes need no special event.
- A panic or a hang in one adapter becomes a failure of that account and does not affect the others.
- Deleting an account stops its running sync before closing the session.
- Offline: keep the last measurement with its age.

## Phone access

The main window can start a loopback-only HTTP listener for the current run (ADR-0022).
The user configures HTTPS separately through Tailscale Serve. The phone runs the static files
embedded from `apps/desktop/phone/` in a normal browser, with no Tauri bridge. The desktop
sees a public comparison code. The browser handles the HttpOnly cookie.

After explicit approval, the phone reads a projection of local quota measurements, provider names,
ordinals, pause and error flags. An optional per-session grant includes current account aliases and
model group names. The phone has no route to write data, start syncs or inspect credentials.
The public website has no role in pairing or in delivering quotas.

## IPC

| Area | Commands |
|---|---|
| Quotas | `list_overview`, `sync_account` (the page asks for each one), `set_monitoring_paused` |
| Accounts | `connect_with_key`, `replace_key`, `connect_with_browser`, `connect_local`, `get_tool`, `accept_tool`, `sign_in_again`, `cancel_sign_in`, `add_manual_account`, `record_manual`, `update_account`, `delete_account` |
| Alerts | `get_alert_settings`, `set_alert_settings`, `read_alerts`, `dismiss_alerts` |
| Open account, data | `list_limits`, `limit_history`, `list_plans`, `set_subscription`, `export_history` |
| Settings, phone (main window only) | `phone_status`, `start_phone`, `stop_phone`, `decide_phone`, `unlink_phone` |
| App | `app_info`, `get_preferences`, `set_preferences`, `get_autostart`, `set_autostart`, `repair_storage`, `open_dashboard`, `take_account`, `hide_popover` |
| Updates | `get_updates`, `set_automatic_updates`, `check_updates`, `install_update` |

The main window has no frame of Windows. Its page draws the title bar and may only use these commands of the Tauri window
plugin: `start_dragging`, `internal_toggle_maximize`, `toggle_maximize`, `is_maximized`, `minimize` and `close`.

Events: `update_changed` and `overview_changed`, without data. After the second, the page calls
`list_overview`, and also once a minute.

`connect_with_key` and `replace_key` do not receive a key: Rust opens the Windows prompt. `connect_with_browser` and
`sign_in_again` open the page of the provider and wait until the official CLI has a session; the event `sign_in_code`
gives the page the code that GitHub asks for. `connect_local` uses a tool that already has its account, Claude Code or
`agy`. Commands fail with a code,
never with a message or a detail, and the page translates it.

Inputs are validated for type, length and existing IDs before reaching `app-core`. Outputs are
dedicated DTOs; types that hold secrets do not implement `Serialize`. TypeScript types are generated
from Rust and CI fails if they are out of date.

## Alerts

`app-core` decides what is new from the stored values and the earlier alerts. The desktop app checks as soon
as sync signals a change and after a minute without changes. It records new alerts, groups those found in
one check into a single Windows notification when allowed, and lists current, undismissed alerts in the
overview. Rules and reasons: ADR-0016.

## Windows and lifecycle

- Tray process runs without a webview. The popover and dashboard are created on demand; the
  dashboard is destroyed on close, the popover after 60 s hidden or when the
  dashboard opens.
- The dashboard opens within the primary work area. The popover uses the tray icon's monitor and
  recomputes its physical size and position on every open, including after a change in scaling.
- Each webview groups overview events for 16 ms after the first change. A change invalidates older responses
  immediately. The timer starts once per batch so a steady stream of updates cannot postpone the read.
- Single instance; a second launch focuses the dashboard.
- Autostart is optional and off by default.

## Installer

`node scripts/build-installer.mjs` builds the app and the list of licences, and joins them in an
NSIS installer for the current user. The uninstaller first runs the app with `--uninstall`, which undoes what
versions before 0.1.0 changed in the settings of Claude Code. If the user also deletes the data, `--delete-data` closes each session and deletes each
credential. An update does neither.

## Updates

Off until the user accepts them. `updates.rs` asks GitHub once a day, or after a click, and decides which addresses are
allowed; the plugin checks the signature and starts the installer. The number of the version that was found is stored, so
a restart does not hide it, and its signed data is asked for again when the user installs it. Reasons: ADR-0017. Releases: `docs/releasing.md`.

## Time

UTC everywhere in Rust and SQLite. Local time only in presentation, using the current Windows time
zone. Durations are computed from UTC instants, so daylight saving changes cannot alter them.

## Performance budgets

Spike: empty Tauri 2.13.1 release build, one run, 2026-12-21. It is a floor, not a forecast.
Phases 6 and 7: release build without accounts, `scripts/smoke-shell.ps1`, one run each, 2026-12-21 and 2026-12-22.

| Metric | Budget | Spike | Phase 6 | Phase 7 | Phase 10 | New design | 12h |
|---|---|---|---|---|---|---|---|
| Tray only, working set | < 50 MB | 20.6 MB | 15.7 MB | 17.3 MB | 17.6 MB | 17.9 MB | 17.6 MB |
| Dashboard open, private memory of the process tree | < 250 MB | 150.7 MB | 235 MB, with the popover hidden but still loaded | 224 MB, same case | 225 MB, same case | 205-218.5 MB in three runs, with the popover closed (211-221 MB before the list design) | 214.5-226.6 MB in two runs |
| Idle CPU | < 0.5% average | 0.000% over 10 s | 0% of one core over 8 s | 0% | 0% | 0% | 0% |
| Cold start to tray ready | < 1.5 s | not measured | 0.15 s | 0.19 s | not repeated | 0.15 s | 0.27 s; 0.4 s with other builds running |
| Installer | < 15 MB | 1.9 MB for the empty Phase 1 app | not measured | not measured | 4.8 MB; 5.2 MB with the updater | 5.2 MB | 4.4 MB |
| UI interaction | < 100 ms | not applicable | not measured | not measured | not measured | not measured | not measured |
| Database after one year | < 50 MB | 18.4 MB, synthetic worst case | unchanged | unchanged | unchanged | unchanged | unchanged |

12h, 2026-12-26: the executable went from 19.0 to 14.3 MB without `dynamic-acl` and the commands of Tauri that no window may
use (`removeUnusedCommands`). An open account reads only its own history, and again only after a new value or 10 minutes: in a
synthetic worst case of 26 MB, reading the limits took 478 ms for six accounts and 76 ms for one. `panic = "abort"` is not an
option, because the sync engine contains the panic of an adapter.

2026-12-27, local SQLite check: 20 synthetic accounts, three limits each and 366 daily rows per limit.
Fetching all 21,960 rows took a median 46.57 ms. Selecting just the 277 older days for the requested limit
took 0.43 ms. Each measurement used 30 timed reads after warm-up in the same in-memory database, including
fetching the rows in Python. These timings cover the aggregate query alone. The chart still reads detailed
observations for recent days. Hidden history tabs defer that work until opened.

2026-12-27, local release executable with temporary storage:

- `scripts/smoke-shell.ps1`, no accounts: 1.00 s to the tray, 17.5 MB working set there, 217.3 MB private
  memory with the dashboard open, and 0% of one core measured over eight idle seconds. An earlier build
  that day took 1.79 s to the tray, above the 1.5 s target.
- WebView2, three runs with 20 manual accounts, three limits and one reading per limit. Open each account,
  switch to History and close the account. Time from a scripted click until the frame after the title,
  chart or list was ready. Per-run medians were 20.5–21.0 ms and the largest p95 was 29.5 ms. Four of
  180 actions exceeded 100 ms, up to 206.7 ms. A separate trace of 60 cycles showed delays on the
  first open and close, before the next animation frame. The cause is unconfirmed. This check does
  not cover input hardware, a full year of readings or the installed app.

The dashboard budget uses **private memory**. Adding the working sets of all seven processes gave
334.4 MB because pages shared by WebView2 are counted several times. CLI processes during a sync are
measured separately and are not part of the idle budgets.
