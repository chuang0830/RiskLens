-- Move the existing local monitor tables into the shared schema, retaining prior alerts.
CREATE TABLE IF NOT EXISTS local_btc_alert_state (
  plan_id TEXT PRIMARY KEY,
  observed_at INTEGER NOT NULL,
  zone TEXT NOT NULL,
  stop TEXT NOT NULL,
  target TEXT NOT NULL,
  should_notify INTEGER NOT NULL CHECK (should_notify IN (0, 1))
);

CREATE TABLE IF NOT EXISTS local_btc_alert_events (
  plan_id TEXT NOT NULL,
  observed_at INTEGER NOT NULL,
  zone TEXT NOT NULL,
  delivery TEXT NOT NULL CHECK (delivery IN ('pending', 'sent', 'rejected', 'unconfirmed')),
  PRIMARY KEY (plan_id, observed_at)
);

ALTER TABLE local_btc_alert_state RENAME TO btc_alert_state;

ALTER TABLE local_btc_alert_events RENAME TO btc_alert_events;
