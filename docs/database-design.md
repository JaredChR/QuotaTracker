# Database design

SQLite through SQLx with compile-time checked queries. File: `%LOCALAPPDATA%\<app id>\argos.sqlite`.
No credentials are stored, only opaque references to the OS store.

```mermaid
erDiagram
  account ||--o{ quota_window : has
  account ||--|| sync_status : has
  account ||--o| subscription : has
  account ||--o| account_rule : "has, unused since ADR-0020"
  quota_window ||--o{ quota_snapshot : records
  quota_window ||--o{ quota_daily : aggregates
  account ||--o{ alert_event : raises
  quota_window ||--o{ alert_event : about
```

## Schema

The source of truth are the [migrations](../crates/storage/migrations).

Times are Unix seconds in UTC. Amounts are integers in millionths, to avoid floating-point drift.
A shared limit is only a `pool_id` on the window; it needs no table of its own.
A window that the provider stops reporting gets `listed = 0`: hidden, but with its history.
`undocumented` is missing from the `source_class` check on purpose (ADR-0005).

## Indexes and the queries they serve

| Index | Query |
|---|---|
| `idx_snapshot_window` | Latest snapshot per window; history of one window |
| `idx_alert_account`, `idx_alert_window` | Cascades when an account is deleted |
| `idx_snapshot_observed` | Retention delete by age |
| `idx_alert_unseen` | Alerts that were not cleared |
| `UNIQUE (account_id, window_key)` | Upsert during sync; windows of an account |

## Write rules

- One transaction per sync: upsert windows, insert snapshots, update daily rows and sync status.
- A value equal to the previous one, observed within 1 h of it, extends that row (`first_observed_at` to
  `observed_at`) instead of inserting. After a longer gap a new row starts.
- "Latest" means last recorded, not highest `observed_at`, so a clock correction cannot freeze a value.
- `quota_daily` uses UTC days. The history on screen uses local days, computed from the snapshots of the last 90 days;
  only older days and the export come from this table.
- `quota_daily.limit_micros` is the limit that belongs to the highest use of the day.
- Unknown values are stored with their reason and never reach `quota_daily`.
- Alert `dedup_key` = account + window + kind + reset instant. `cycle_ends_at` finds the same period when its reset
  moved a little (ADR-0016), so each threshold fires once
  per window cycle.
- `alert_event.read_at` is when the user saw an alert, which stays in the list. `seen_at` is when it was cleared.

## Connection settings

`journal_mode=WAL`, `foreign_keys=ON`, `synchronous=NORMAL`, `busy_timeout=5000`,
`secure_delete=ON`. One writer connection and up to two readers.

## Retention

Daily job (scheduled in Phase 4): delete snapshots older than 90 days (configurable 7-365), except the latest
of each window. Daily rows are written with each sync and are kept.

Measured worst case (12 windows, every sample different, 90 days of detail, one year of daily rows):
18.4 MB.

## Account life cycle

Adding writes the record first and the credential second. If the app stops in between, the user sees an account
without credential instead of leaving a hidden one. The same credential cannot be added twice; credentials are
compared in memory, because not even a hash of them is stored.

Deletion runs in this order, and each step can be repeated:

1. Pause the account.
2. Provider `revoke`: stop the running sync, official logout. If it fails, the user can retry or
   delete anyway, knowing that the session may stay open at the provider.
3. Delete the OS store entry.
4. Delete the profile directory. Links and junctions in its path are refused; links inside it are removed
   without touching their target.
5. Delete the account row; cascades remove history, and the WAL is truncated.

If a step fails, the account stays listed as paused and the result names the step.

## Migrations, backup and recovery

Migrations are embedded, forward-only and tested from every released version. Before migrating, make a
copy with `VACUUM INTO`; keep the last three. On start-up run `PRAGMA quick_check`; if it fails, keep
the damaged file, offer the latest backup, and never delete silently. Backups contain no credentials,
so accounts must sign in again after moving to another PC.

The damaged data message offers the latest backup, or a new empty file when there is none. Both keep the damaged file
and restart the app. Backups exist only after a migration, so today a new installation has none.
