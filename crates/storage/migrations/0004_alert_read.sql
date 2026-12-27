-- When the user saw an alert. `seen_at` is when it was cleared from the list.
ALTER TABLE alert_event ADD COLUMN read_at INTEGER;
