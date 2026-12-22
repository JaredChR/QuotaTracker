# Database design

SQLite through SQLx with compile-time checked queries. File: `%LOCALAPPDATA%\<app id>\cupo.sqlite`.
No credentials are stored, only opaque references to the OS store.

```mermaid
erDiagram
  account ||--o{ quota_window : has
  account ||--|| sync_status : has
  account ||--o| subscription : has
  quota_pool ||--o{ quota_window : groups
  quota_window ||--o{ quota_snapshot : records
  quota_window ||--o{ quota_daily : aggregates
  account ||--o{ alert_event : raises
  quota_window ||--o{ alert_event : about
```

## Schema (migration 0001)

```sql
CREATE TABLE account (
  id            TEXT PRIMARY KEY CHECK (length(id) = 36),
  provider_id   TEXT NOT NULL,
  alias         TEXT NOT NULL CHECK (length(alias) BETWEEN 1 AND 60),
  color         TEXT NOT NULL,
  secret_ref    TEXT UNIQUE,
  identity_hash TEXT,
  paused        INTEGER NOT NULL DEFAULT 0 CHECK (paused IN (0,1)),
  sort_order    INTEGER NOT NULL DEFAULT 0,
  created_at    INTEGER NOT NULL,
  UNIQUE (provider_id, alias),
  UNIQUE (provider_id, identity_hash)
) STRICT;

CREATE TABLE quota_pool (
  id   TEXT PRIMARY KEY,
  name TEXT NOT NULL
) STRICT;

CREATE TABLE quota_window (
  id             INTEGER PRIMARY KEY,
  account_id     TEXT NOT NULL REFERENCES account(id) ON DELETE CASCADE,
  pool_id        TEXT REFERENCES quota_pool(id) ON DELETE SET NULL,
  window_key     TEXT NOT NULL,
  kind           TEXT NOT NULL CHECK (kind IN ('rolling','weekly','monthly','other')),
  window_minutes INTEGER CHECK (window_minutes > 0),
  scope          TEXT NOT NULL,
  unit           TEXT NOT NULL,
  UNIQUE (account_id, window_key)
) STRICT;

CREATE TABLE quota_snapshot (
  id              INTEGER PRIMARY KEY,
  window_id       INTEGER NOT NULL REFERENCES quota_window(id) ON DELETE CASCADE,
  observed_at     INTEGER NOT NULL,
  stale_after     INTEGER NOT NULL,
  used_micros     INTEGER,
  limit_micros    INTEGER,
  remaining_micros INTEGER,
  unknown_reason  TEXT,
  resets_at       INTEGER,
  reset_precision TEXT NOT NULL CHECK (reset_precision IN ('exact','approximate','unknown')),
  source_class    TEXT NOT NULL CHECK (source_class IN ('official','local','estimated','manual')),
  CHECK (used_micros IS NOT NULL OR remaining_micros IS NOT NULL OR unknown_reason IS NOT NULL),
  CHECK ((resets_at IS NULL) = (reset_precision = 'unknown')),
  UNIQUE (window_id, observed_at)
) STRICT;

CREATE TABLE quota_daily (
  window_id       INTEGER NOT NULL REFERENCES quota_window(id) ON DELETE CASCADE,
  day_utc         TEXT NOT NULL,
  max_used_micros INTEGER,
  last_used_micros INTEGER,
  exhausted_count INTEGER NOT NULL DEFAULT 0,
  samples         INTEGER NOT NULL,
  PRIMARY KEY (window_id, day_utc)
) STRICT, WITHOUT ROWID;

CREATE TABLE sync_status (
  account_id      TEXT PRIMARY KEY REFERENCES account(id) ON DELETE CASCADE,
  last_attempt_at INTEGER,
  last_success_at INTEGER,
  failure_count   INTEGER NOT NULL DEFAULT 0,
  error_kind      TEXT,
  next_attempt_at INTEGER
) STRICT;

CREATE TABLE subscription (
  account_id     TEXT PRIMARY KEY REFERENCES account(id) ON DELETE CASCADE,
  plan           TEXT,
  price_minor    INTEGER CHECK (price_minor >= 0),
  currency       TEXT CHECK (length(currency) = 3),
  renews_on      TEXT
) STRICT;

CREATE TABLE alert_event (
  id         INTEGER PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES account(id) ON DELETE CASCADE,
  window_id  INTEGER REFERENCES quota_window(id) ON DELETE CASCADE,
  kind       TEXT NOT NULL,
  dedup_key  TEXT NOT NULL UNIQUE,
  raised_at  INTEGER NOT NULL,
  seen_at    INTEGER
) STRICT;

CREATE TABLE setting (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
) STRICT;

CREATE INDEX idx_snapshot_observed ON quota_snapshot (observed_at);
CREATE INDEX idx_alert_unseen ON alert_event (raised_at) WHERE seen_at IS NULL;
```

Times are Unix seconds in UTC. Amounts are integers in millionths, to avoid floating-point drift.
`undocumented` is missing from the `source_class` check on purpose (ADR-0005).

## Indexes and the queries they serve

| Index | Query |
|---|---|
| `UNIQUE (window_id, observed_at)` | Latest snapshot per window; history range of one window |
| `idx_snapshot_observed` | Retention delete by age |
| `idx_alert_unseen` | Badge count and alert panel |
| `UNIQUE (account_id, window_key)` | Upsert during sync; windows of an account |

## Write rules

- One transaction per sync: upsert windows, insert snapshots, update daily rows and sync status.
- A snapshot equal to the previous one updates `observed_at` and `stale_after` of that row when it is
  less than 1 h old, instead of inserting. This keeps the database under the size budget.
- Alert `dedup_key` = account + window + threshold + reset instant, so each threshold fires once per
  window cycle.

## Connection settings

`journal_mode=WAL`, `foreign_keys=ON`, `synchronous=NORMAL`, `busy_timeout=5000`,
`secure_delete=ON`. One writer connection and up to two readers.

## Retention

Daily job: delete snapshots older than 90 days (configurable 7-365) after their daily row exists.
Daily rows are kept. Unused pools are deleted. `PRAGMA optimize` weekly.

## Account deletion

1. Pause and cancel the running sync.
2. Provider `revoke`: official logout, bridge removal.
3. Delete the OS store entry.
4. Delete the profile directory, after checking that it resolves inside the app data directory.
5. Delete the account row; cascades remove history.
6. Checkpoint the WAL and show what was removed. If a step fails, say which one and offer a retry.

## Migrations, backup and recovery

Migrations are embedded, forward-only and tested from every released version. Before migrating, make a
copy with `VACUUM INTO`; keep the last three. On start-up run `PRAGMA quick_check`; if it fails, keep
the damaged file, offer the latest backup, and never delete silently. Backups contain no credentials,
so accounts must sign in again after moving to another PC.
