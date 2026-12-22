-- The period of an alert, to tell a new period from the same one whose reset moved a little.
ALTER TABLE alert_event ADD COLUMN cycle_ends_at INTEGER;
