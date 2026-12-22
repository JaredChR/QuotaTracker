# Architecture

Status: approved at Gate 2 (2026-12-21). Product name "Cupo" is provisional.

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
  RUN --> CLI[codex / copilot / agy]
  CC[Claude Code] --> BR[statusline-bridge] --> DROP[(drop file)] --> PROV
```

| Crate | Responsibility | May depend on |
|---|---|---|
| `core-domain` | Types, invariants, reset and staleness rules. No I/O, no async, no clock access | nothing internal |
| `app-core` | Use cases, scheduler, retry, circuit breaker, alert rules, port traits | `core-domain` |
| `storage` | SQLx repositories, migrations, retention, profile directories | `core-domain`, `app-core` ports |
| `secrets` | OS credential store and native prompt. Only crate with `unsafe` (ADR-0011) | `app-core` ports |
| `cli-runner` | Safe execution of official CLIs, over pipes | nothing internal |
| `providers` | One module per provider and the registry | `core-domain`, `app-core` ports, `cli-runner` |
| `statusline-bridge` | Small binary invoked by Claude Code | `core-domain` |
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
#[async_trait]
pub trait ProviderAdapter: Send + Sync {
    fn descriptor(&self) -> &ProviderDescriptor;      // id, names, allowed hosts, required CLI + version
    fn capabilities(&self) -> &ProviderCapabilities;  // metrics, source class, reliability, consent text
    async fn connect(&self, acc: &AccountRef, io: &dyn ConnectIo, cancel: CancellationToken) -> Result<AccountLink, ProviderError>;
    async fn validate(&self, acc: &AccountRef) -> Result<ConnectionStatus, ProviderError>;
    async fn fetch_quotas(&self, acc: &AccountRef) -> Result<Vec<QuotaMeasurement>, ProviderError>;
    async fn revoke(&self, acc: &AccountRef) -> Result<RevokeReport, ProviderError>;
}
```

`ProviderError`: `AuthExpired`, `NotEntitled`, `RateLimited { retry_after }`, `CliMissing`,
`CliOutdated { found, required }`, `Timeout`, `Offline`, `UnexpectedFormat { fingerprint }`,
`Upstream { status }`, `Internal`. Errors never contain raw output; `fingerprint` is a hash of
field names and types.

An adapter receives only its own `AccountRef`, its secret handle and its profile directory.

## CLI runner

1. Resolve the native executable to an absolute path. Reject shims (`.cmd`, `.ps1`), relative
   paths and user-writable directories outside known install locations. For npm Codex, resolve the
   vendored `codex.exe`.
2. Fixed argument lists owned by the adapter. No shell, no user-supplied arguments.
3. Start from an empty environment and add an allowlist (`SystemRoot`, `USERPROFILE`, `APPDATA`,
   `LOCALAPPDATA`, `TEMP`, system `PATH`, proxy variables) plus adapter variables.
4. Create the process suspended, assign it to a Job Object with kill-on-close, then resume it.
5. `CREATE_NO_WINDOW`; working directory is an empty app-owned folder.
6. Total deadline 45 s; output capped at 1 MiB; global concurrency of one CLI at a time.
7. Pipes only; no pseudoconsole. ANSI sequences are removed before parsing.

Spike evidence: `agy` 1.5.7 hung forever without a console (1.6.1 does not), and CLI start-up takes
2-9 s, so both the deadline and serial execution are needed.

## Sync engine

- Default interval 15 min for CLI adapters and 5 min for HTTP; minimum 5 min, configurable upwards.
- Jitter of ±10%. Start-up syncs are spread out rather than simultaneous.
- One in-flight request per account; a second trigger joins it.
- Manual sync has a 30 s cooldown per account.
- Backoff: 1, 2, 4, 8... min with full jitter, capped at 60 min. `Retry-After` always wins.
- Circuit breaker per provider and account: opens after 5 consecutive failures, half-open after
  30 min. `UnexpectedFormat` opens it immediately and marks the integration as degraded.
- `AuthExpired`, `CliMissing`, `CliOutdated` and `NotEntitled` stop retries until the user acts.
- An extra sync is scheduled 60 s after a known reset.
- On resume from sleep or a clock change, schedules are recomputed.
- Offline: keep the last measurement with its age.
- Claude is push-based: the app watches the drop directory and has no polling.

## IPC

Commands: `list_overview`, `list_accounts`, `get_account`, `begin_connect`, `cancel_connect`,
`rename_account`, `set_account_color`, `set_account_paused`, `delete_account`, `sync_account`,
`sync_all`, `record_manual`, `get_settings`, `update_settings`, `list_alerts`, `dismiss_alert`,
`set_monitoring_paused`. Events: `overview_changed`, `connect_progress`, `alert_raised`.

Inputs are validated for type, length and existing IDs before reaching `app-core`. Outputs are
dedicated DTOs; types that hold secrets do not implement `Serialize`. TypeScript types are generated
from Rust and CI fails if they are out of date.

## Windows and lifecycle

- Tray process runs without a webview. The popover and dashboard are created on demand; the
  dashboard is destroyed on close, the popover after 60 s hidden.
- Single instance; a second launch focuses the dashboard.
- Autostart is optional and off by default.

## Time

UTC everywhere in Rust and SQLite. Local time only in presentation, using the current Windows time
zone. Durations are computed from UTC instants, so daylight saving changes cannot alter them.

## Performance budgets

Spike: empty Tauri 2.13.1 release build, one run, 2026-12-21. It is a floor, not a forecast.

| Metric | Budget | Spike |
|---|---|---|
| Tray only, working set | < 50 MB | 20.6 MB |
| Dashboard open, private memory of the process tree | < 250 MB | 150.7 MB |
| Idle CPU | < 0.5% average | 0.000% over 10 s |
| Cold start to tray ready | < 1.5 s | not measured |
| Installer | < 15 MB | 1.9 MB for the empty Phase 1 app |
| UI interaction | < 100 ms | not applicable |
| Database after one year | < 50 MB | 18.4 MB, synthetic worst case |

The dashboard budget uses **private memory**. Adding the working sets of all seven processes gave
334.4 MB because pages shared by WebView2 are counted several times. CLI processes during a sync are
measured separately and are not part of the idle budgets.
