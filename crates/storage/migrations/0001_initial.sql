-- Times are Unix seconds in UTC. Amounts are integers in millionths. No credential is stored here.

CREATE TABLE account (
  id            TEXT NOT NULL PRIMARY KEY CHECK (length(id) = 36),
  provider_id   TEXT NOT NULL,
  alias         TEXT NOT NULL CHECK (length(alias) BETWEEN 1 AND 60),
  color         TEXT NOT NULL,
  secret_ref    TEXT UNIQUE,
  identity_hash TEXT,
  paused        INTEGER NOT NULL DEFAULT 0 CHECK (paused IN (0, 1)),
  created_at    INTEGER NOT NULL,
  UNIQUE (provider_id, alias),
  UNIQUE (provider_id, identity_hash)
) STRICT;

-- `listed` is 0 when the provider stopped reporting the window.
CREATE TABLE quota_window (
  id             INTEGER NOT NULL PRIMARY KEY,
  account_id     TEXT NOT NULL REFERENCES account (id) ON DELETE CASCADE,
  window_key     TEXT NOT NULL,
  kind           TEXT NOT NULL CHECK (kind IN ('rolling', 'weekly', 'monthly', 'other')),
  window_minutes INTEGER CHECK (window_minutes > 0),
  scope          TEXT NOT NULL,
  unit           TEXT NOT NULL,
  pool_id        TEXT,
  listed         INTEGER NOT NULL DEFAULT 1 CHECK (listed IN (0, 1)),
  CHECK ((kind = 'rolling') = (window_minutes IS NOT NULL)),
  UNIQUE (account_id, window_key)
) STRICT;

-- One row covers the period in which the same value was observed.
CREATE TABLE quota_snapshot (
  id                   INTEGER NOT NULL PRIMARY KEY,
  window_id            INTEGER NOT NULL REFERENCES quota_window (id) ON DELETE CASCADE,
  first_observed_at    INTEGER NOT NULL,
  observed_at          INTEGER NOT NULL CHECK (observed_at >= first_observed_at),
  stale_after          INTEGER NOT NULL CHECK (stale_after >= observed_at),
  used_micros          INTEGER CHECK (used_micros >= 0),
  limit_micros         INTEGER CHECK (limit_micros >= 0),
  remaining_micros     INTEGER CHECK (remaining_micros >= 0),
  unknown_reason       TEXT,
  resets_at            INTEGER,
  reset_precision      TEXT CHECK (reset_precision IN ('exact', 'approximate')),
  reset_unknown_reason TEXT,
  source_class         TEXT NOT NULL CHECK (source_class IN ('official', 'local', 'estimated', 'manual')),
  CHECK ((used_micros IS NULL AND remaining_micros IS NULL) = (unknown_reason IS NOT NULL)),
  CHECK ((resets_at IS NULL) = (reset_precision IS NULL)),
  CHECK ((resets_at IS NULL) = (reset_unknown_reason IS NOT NULL))
) STRICT;

CREATE TABLE quota_daily (
  window_id        INTEGER NOT NULL REFERENCES quota_window (id) ON DELETE CASCADE,
  day_utc          TEXT NOT NULL,
  max_used_micros  INTEGER,
  last_used_micros INTEGER,
  exhausted_count  INTEGER NOT NULL DEFAULT 0,
  samples          INTEGER NOT NULL,
  PRIMARY KEY (window_id, day_utc)
) STRICT, WITHOUT ROWID;

CREATE TABLE sync_status (
  account_id      TEXT NOT NULL PRIMARY KEY REFERENCES account (id) ON DELETE CASCADE,
  last_attempt_at INTEGER NOT NULL,
  last_success_at INTEGER,
  failure_count   INTEGER NOT NULL DEFAULT 0 CHECK (failure_count >= 0),
  error_kind      TEXT,
  next_attempt_at INTEGER
) STRICT;

CREATE TABLE subscription (
  account_id  TEXT NOT NULL PRIMARY KEY REFERENCES account (id) ON DELETE CASCADE,
  plan        TEXT,
  price_minor INTEGER CHECK (price_minor >= 0),
  currency    TEXT CHECK (length(currency) = 3),
  renews_on   TEXT
) STRICT;

CREATE TABLE alert_event (
  id         INTEGER NOT NULL PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES account (id) ON DELETE CASCADE,
  window_id  INTEGER REFERENCES quota_window (id) ON DELETE CASCADE,
  kind       TEXT NOT NULL,
  dedup_key  TEXT NOT NULL UNIQUE,
  raised_at  INTEGER NOT NULL,
  seen_at    INTEGER
) STRICT;

CREATE TABLE setting (
  key   TEXT NOT NULL PRIMARY KEY,
  value TEXT NOT NULL
) STRICT;

CREATE INDEX idx_snapshot_window ON quota_snapshot (window_id);
CREATE INDEX idx_snapshot_observed ON quota_snapshot (observed_at);
CREATE INDEX idx_alert_account ON alert_event (account_id);
CREATE INDEX idx_alert_window ON alert_event (window_id);
CREATE INDEX idx_alert_unseen ON alert_event (raised_at) WHERE seen_at IS NULL;
