ALTER TABLE asset_alert_events ADD COLUMN read_at INTEGER;
ALTER TABLE push_tests ADD COLUMN read_at INTEGER;

-- Do not flag old history as a new notification on first upgrade.
UPDATE asset_alert_events SET read_at=unixepoch()*1000;
UPDATE push_tests SET read_at=accepted_at;
