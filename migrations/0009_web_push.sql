CREATE TABLE push_subscriptions (
 endpoint TEXT PRIMARY KEY,
 user_id TEXT NOT NULL REFERENCES users(id),
 p256dh TEXT NOT NULL,
 auth TEXT NOT NULL,
 updated_at INTEGER NOT NULL
) STRICT;
CREATE INDEX push_owner ON push_subscriptions(user_id);
ALTER TABLE asset_alert_events ADD COLUMN level TEXT;
ALTER TABLE asset_alert_events ADD COLUMN observed_price TEXT;
CREATE INDEX inbox_by_time ON asset_alert_events(user_id, observed_at DESC);

-- Edits to the other side or to the ledger must not reset an active window.
ALTER TABLE asset_alert_settings ADD COLUMN stop_since INTEGER;
ALTER TABLE asset_alert_settings ADD COLUMN target_since INTEGER;
UPDATE asset_alert_settings SET stop_since=updated_at,target_since=updated_at;
CREATE TRIGGER alert_window_insert AFTER INSERT ON asset_alert_settings
BEGIN
  UPDATE asset_alert_settings SET stop_since=NEW.updated_at,target_since=NEW.updated_at
    WHERE user_id=NEW.user_id AND asset_id=NEW.asset_id;
END;
CREATE TRIGGER alert_window_rearm AFTER UPDATE OF stop_arm,target_arm ON asset_alert_settings
WHEN NEW.stop_arm<>OLD.stop_arm OR NEW.target_arm<>OLD.target_arm
BEGIN
  UPDATE asset_alert_settings SET
    stop_since=CASE WHEN NEW.stop_arm<>OLD.stop_arm THEN NEW.updated_at ELSE OLD.stop_since END,
    target_since=CASE WHEN NEW.target_arm<>OLD.target_arm THEN NEW.updated_at ELSE OLD.target_since END
    WHERE user_id=NEW.user_id AND asset_id=NEW.asset_id;
END;
