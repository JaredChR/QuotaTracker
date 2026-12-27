-- Versions through 0.1.0 kept one unit per window. Preserve the recorded unit
-- and use separate keys for future Copilot billing modes, including alert keys.
UPDATE alert_event AS a
SET dedup_key = replace(a.dedup_key, '/copilot/monthly/', '/copilot/monthly/' || w.unit || '/')
FROM quota_window AS w
WHERE a.window_id = w.id AND w.window_key = 'copilot/monthly' AND w.unit IN ('requests', 'credits');

UPDATE quota_window SET window_key = window_key || '/' || unit
WHERE window_key = 'copilot/monthly' AND unit IN ('requests', 'credits');

-- Only counted windows can have a changing denominator. Keep the existing
-- peak if detail has been pruned. A compressed reading can span UTC midnight.
WITH candidates AS (
  SELECT s.window_id, d.day_utc, s.limit_micros AS size,
         coalesce(s.used_micros, max(0, s.limit_micros - s.remaining_micros)) AS used
  FROM quota_window w
  JOIN quota_snapshot s ON s.window_id = w.id
  JOIN quota_daily d ON d.window_id = s.window_id
    AND d.day_utc BETWEEN date(s.first_observed_at, 'unixepoch') AND date(s.observed_at, 'unixepoch')
  WHERE w.unit <> 'percent' AND s.limit_micros > 0 AND s.unknown_reason IS NULL
), ranked AS (
  SELECT *, row_number() OVER (PARTITION BY window_id, day_utc ORDER BY 1.0 * used / size DESC) AS pos
  FROM candidates
)
UPDATE quota_daily AS d SET max_used_micros = r.used, limit_micros = r.size
FROM ranked AS r WHERE r.pos = 1 AND d.window_id = r.window_id AND d.day_utc = r.day_utc
  AND (d.max_used_micros IS NULL OR coalesce(d.limit_micros, 0) = 0
       OR r.used * d.limit_micros > d.max_used_micros * r.size);

-- Count transitions in recording order. The first retained row may be a
-- continuation of an earlier day, so only replace counts with known coverage.
WITH observations AS (
  SELECT window_id, date(first_observed_at, 'unixepoch') AS day, first_observed_at,
         remaining_micros, lag(remaining_micros) OVER series AS previous,
         lag(resets_at) OVER series AS previous_reset
  FROM quota_snapshot WHERE remaining_micros IS NOT NULL AND limit_micros IS NOT 0
  WINDOW series AS (PARTITION BY window_id ORDER BY id)
), counts AS (
  SELECT window_id, day, count(*) AS observations, count(previous) AS predecessors,
         sum(CASE WHEN remaining_micros = 0 AND
             (previous IS NOT 0 OR previous_reset <= first_observed_at) THEN 1 ELSE 0 END) AS times
  FROM observations GROUP BY window_id, day
)
UPDATE quota_daily AS d SET exhausted_count = c.times
FROM counts AS c WHERE c.window_id = d.window_id AND c.day = d.day_utc
  AND d.exhausted_count <> c.times
  AND (c.observations = c.predecessors OR
       (c.observations = d.samples AND NOT EXISTS (
          SELECT 1 FROM quota_daily prior WHERE prior.window_id = d.window_id AND prior.day_utc < d.day_utc
       )));
