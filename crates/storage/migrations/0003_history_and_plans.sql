-- The limit that `max_used_micros` belongs to. Without it a count cannot become a percentage.
ALTER TABLE quota_daily ADD COLUMN limit_micros INTEGER CHECK (limit_micros >= 0);

ALTER TABLE subscription ADD COLUMN kind TEXT NOT NULL DEFAULT 'paid' CHECK (kind IN ('paid', 'free', 'student'));
ALTER TABLE subscription ADD COLUMN billing TEXT NOT NULL DEFAULT 'monthly' CHECK (billing IN ('monthly', 'yearly'));

-- What the user told the advisor about an account.
CREATE TABLE account_rule (
  account_id TEXT NOT NULL PRIMARY KEY REFERENCES account (id) ON DELETE CASCADE,
  reserve    INTEGER NOT NULL CHECK (reserve BETWEEN 0 AND 100),
  priority   INTEGER NOT NULL CHECK (priority BETWEEN 1 AND 3)
) STRICT;
