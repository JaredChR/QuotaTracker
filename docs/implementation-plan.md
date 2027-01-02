# Implementation plan

Starts only after Gate 2 approval. Phases are ordered by dependency; the owner reviews each one.

**Common Definition of Done:** builds without warnings; tests, clippy and ESLint pass; no secrets in the
diff; en/es complete; keyboard accessible; docs and CHANGELOG updated; ADR for relevant decisions.

| # | Phase | Depends on | Priority | Size |
|---|---|---|---|---|
| 1 | Project and CI | - | Must | M |
| 2 | Domain and persistence | 1 | Must | L |
| 3 | Secrets and accounts | 2 | Must | M |
| 4 | Sync engine and CLI runner | 2, 3 | Must | L |
| 5 | OpenCode Go end to end | 4 | Must | S |
| 6 | Design system, tray and window shell | 1 | Must | L |
| 7 | Overview, Accounts, wizard, manual entry | 5, 6 | Must | L |
| 8a | Codex | 7 | Must | M |
| 8b | Claude bridge (later replaced, ADR-0019) | 7 | Must | M |
| 8c | Antigravity | 7 | Must | M |
| 8d | Copilot | 7 | Must | M |
| 9 | Notifications | 7 | Must | M |
| 10 | Audit, performance, packaging, updater | 8, 9 | Must | L |
| 11 | v1.x features | 10 | Should | XL |
| 12 | Two screens, without recommendations | 11 | Must | XL |

## 1. Project and CI
- **Goal:** empty app that builds, with every quality gate active.
- **Tasks:** Cargo workspace, `apps/desktop` with Vite and React, `deny.toml`, ESLint, Actions, licences.
- **Files:** `Cargo.toml`, `crates/*`, `apps/desktop`, `.github/workflows`.
- **Risks:** Tauri 3 alpha being picked up; pin 2.x.
- **Accept:** all CI jobs pass; a planted fake secret fails the scan.

## 2. Domain and persistence
- **Goal:** the model in `architecture.md` and the schema in `database-design.md`.
- **Tasks:** types and invariants, reset rules, migration 0001, repositories, retention, backup.
- **Risks:** treating unknown as zero.
- **Accept:** property tests show that no `Unknown` becomes a number; deleting an account leaves no rows.

## 3. Secrets and accounts
- **Goal:** add and delete accounts without exposing credentials.
- **Tasks:** store abstraction, native prompt, zeroizing types, profile directories, deletion flow.
- **Risks:** Credential Manager entries are limited to 2560 bytes; reject larger values.
- **Accept:** canary key never appears in files, logs or IPC; junction deletion test passes.

## 4. Sync engine and CLI runner
- **Goal:** safe, predictable updates.
- **Tasks:** scheduler, deduplication, backoff, breaker, Job Object, fake CLI.
- **Risks:** orphan processes; old CLI versions that hang.
- **Accept:** every fake CLI mode ends before the deadline with no surviving process.

## 5. OpenCode Go
- **Goal:** first real provider, proven through a developer-only command.
- **Accept:** contract tests pass; two accounts sync independently; redirect and foreign host are refused.

## 6. Design system, tray and shell
- **Goal:** tokens, components, tray, popover, window, themes, i18n.
- **Accept:** contrast script and axe pass; no webview process while only the tray runs.

## 7. Overview, Accounts, wizard, manual entry
- **Goal:** the main question is answered without a click.
- **Also:** at start-up, delete stored credentials that belong to no account (risk R9). The developer command must
  use another name for its entries first.
- **Accept:** all states from the wireframes exist; add and delete work with the keyboard only.
- From Phase 6: connect the sync engine to the windows, sync and pause in the popover, the Ctrl+R, Ctrl+N and Ctrl+K
  shortcuts, optional autostart, and restoring a backup from the damaged data message.
- **Not included:** a colour for each account. The design uses colour only for quota levels.

## 8. Remaining adapters
- **8a Codex:** two profiles; refuses plain-text credentials; windows classified by duration. Deletion can continue when
  the session cannot be closed.
- **8b Claude:** settings round trip restores the original file byte for byte; existing status line kept.
- **8c Antigravity:** built from the fixture captured with `agy` 1.6.1; unused windows show no countdown.
- **8d Copilot:** `gh` fallback aborts; `resetDate` is ignored; reset on the first of the month UTC.
- **Accept (each):** contract tests pass, and the owner confirms the number against the official page.

## 9. Notifications
- **Tasks:** thresholds 50/75/90/100, resets, expired sessions, persistent errors, grouping, quiet hours.
- **Accept:** each threshold fires once per cycle; stale or unknown data never triggers a threshold.

## 10. Audit, performance, packaging, updater
- **Tasks:** threat model review, budgets, NSIS per-user installer, updater, licence report, user docs.
- **Risks:** SmartScreen warning until signed; losing the updater key ends updates for installed users.
- **Accept:** budgets met or changed by ADR; clean uninstall.
- **Later:** the updater was added after Phase 11, with the key of the owner (ADR-0017).

## 11. v1.x
History and Analytics, Smart Account Advisor, reset calendar, subscription costs, CSV/JSON export.

## 12. Two screens, without recommendations
- **Goal:** what is left and when it comes back, at a glance. The rest is one click away. Asked for by the owner on
  2026-12-26. The target is `design-system.md` and `docs/wireframes`.
- The owner reviews each step:
  - **12a Design (approved 2026-12-26):** principles, wireframes, sizes, bars, switch, and the new row, which only the gallery shows.
  - **12b No recommendations:** remove the advisor from the page, IPC, capabilities, isolation and Rust. ADR-0020
    replaces that part of ADR-0018. The saved rules stay in the database, unused, so no migration deletes data.
  - **12c Quotas (done):** two pages; Overview and Accounts become one list in a fixed order.
  - **12d Open account (done):** limits, history, subscription and management next to the list; no Insights page. An account
    without history never shows the history of another one.
  - **12e Add account and Settings (done):** a dialog in two steps; settings by purpose; shorter texts in both languages.
  - **12f Tray panel (done):** the same rows and order as Quotas.
  - **12g Validation (2026-12-26):** axe and overflow in 71 views, real keys and focus, high contrast, 200% scale, smallest
    window, packaged app and user guides. Pending: Narrator, which only a person can judge.
  - **12h Before the first release (2026-12-26):** alerts in a bell, which can be marked as seen, filters, syncs that show each account, a better projection, a 12 or 24-hour clock, the open account in three views, a logo
    that is clear when small, less reading of the history, and the findings of a security audit. axe and overflow in 110
    views. Not tested: Windows Narrator, and a real install, update and uninstall of this version.
- **Risks:** hiding a warning while removing text. Stale, incomplete, paused, failed and unknown always stay in sight.
- **Accept:** two pages; one click to the analysis of an account; one percentage for each account in the list; nothing
  recommends; axe finds nothing at 1000 x 720 and at 420 x 480; no data is lost.

## 13. Phone access (0.2.0, local evaluation)

- Goal: read current PC quotas on Android and iPhone without a store account, manual transfers or a
  central Argos service. The owner chose Tailscale Serve on 2027-01-01 (ADR-0022).
- Scope: opt-in Windows listener, one approved browser, private read-only projection, installable
  English/Spanish page. Keep provider schedules unchanged. No background alerts or offline history.
- Accept: a new PC reading appears on the next visible refresh; failed, paused, stale and unknown
  values remain distinguishable. Revocation prevents further reads. Sharing names requires an explicit
  choice on the PC for each session. Credentials stay on the PC.
- On 2027-01-01 the owner approved shipping opt-in phone access as experimental with stable Windows
  0.2.0. Before removing that label, test installation, pairing, resume, expiry, stop and reconnection
  on both physical platforms with synthetic accounts over Wi-Fi and mobile data.
