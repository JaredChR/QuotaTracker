# Testing strategy

Tests never use real quota, accounts or credentials.

| Level | Scope | Tooling |
|---|---|---|
| Unit | Domain invariants, resets, freshness, ordering, alert rules | `cargo test`, `proptest` |
| Contract | Each adapter against redacted fixtures | Local mock HTTP server, fake CLI |
| Integration | Repositories, migrations, scheduler with a fake clock, account deletion | Temporary SQLite files |
| Frontend | Components and states, en/es completeness | Vitest, Testing Library, axe |
| End to end | Onboarding, add, sync, expire, delete | `tauri-driver` with fake adapters |
| Security | Canary secrets, CSP, capabilities | Packaged build |
| Performance | Budgets in `architecture.md` | Scripted on a release build |

## Fake CLI

`crates/cli-runner/fake-cli`: normal, slow, hang, hang with a child process, leave a child behind, crash, partial
JSON, extra fields, wrong types, endless output, ANSI noise, "not signed in", old version, environment dump, echo.

`crates/providers/fake-agy` and `fake-copilot` do the same for `agy usage` and for the Copilot CLI over its pipes.

`crates/providers/fake-codex` speaks the protocol of `codex app-server`: signed in or not, offline, refused or endless
sign-in, unknown address, plain-text credentials, old version, broken output.

## Required scenarios

| Scenario | Expected result |
|---|---|
| Expired credentials | Last value kept with age, "Sign in again" action, no retries |
| Provider down | Backoff, other providers unaffected |
| Unexpected format | `Unknown`, provider degraded, no invented number |
| Endpoint changed (404, 410, redirect) | Same as unexpected format; redirect is not followed |
| Rate limited | `Retry-After` respected |
| Unknown quota | Text "Unknown", hatched bar, never 0% or 100% |
| Simultaneous resets | One grouped notification |
| Two accounts of one provider | No shared profile, secret or snapshot |
| No connection | Last value and its age |
| Stale data | Stale badge after `stale_after` |
| Reset passed without sync | "Reset, waiting for sync", not 0% used |
| Daylight saving change | Same countdown, correct local label. Zones: America/New_York, Europe/Madrid, America/Lima |
| System clock moved back | No negative ages; schedule recomputed |
| Copilot falls back to `gh` | Sync aborted as isolation failure |

## Manual checks

| When | Check |
|---|---|
| Each release, and changes to CSP or IPC | `node scripts/smoke-packaged.mjs <exe>`. CI only checks that the app starts |
| Each release, and changes to the tray or the windows | `pwsh scripts/smoke-shell.ps1 <exe>` |
| Changes to components | `pnpm --dir apps/desktop dev`, then `/dev/gallery.html` in both themes and at 420 px |
| Changes to the runner, or a new CLI version | `cargo run -p cli-runner --example version -- <exe>` |
| Changes to the HTTP client | `cargo run -p argos-desktop --example opencode_go -- check` must print `AuthExpired` |
| Changes to the OpenCode Go adapter | Same command with `add <alias>`, `sync` and `remove <alias>`, compared with the official page |
| Changes to the Codex adapter, or a new CLI version | `cargo run -p providers --example codex` (needs no account), then the numbers of a real account against the official page |
| Changes to the installer | Build it, install it in a test folder with `ARGOS_DATA_DIR` and `CLAUDE_CONFIG_DIR`, connect Claude, update, uninstall: the settings must be the original ones |
| Each release | A notification of the installed app appears, and a click opens the window |
| Changes to the prompt | `cargo run -p secrets --example prompt` with a made-up value |

## CI

Independent jobs run in parallel and all must pass: Rust format and clippy (`-D warnings`), Rust tests,
frontend lint/types/tests, dependency audit (`cargo deny`, `cargo audit`, `pnpm audit`), secret scan
(`gitleaks`), generated types and query metadata check, Windows build. Tests over 1 minute are split into
shards, never skipped. End-to-end and performance suites run on each pull request to `main` and on tags.
The Windows build makes the installer and does not publish it.

Live provider checks are manual, documented, and run only by the account owner.
