CREATE TABLE asset_alert_settings (
  user_id TEXT NOT NULL REFERENCES users(id),
  asset_id TEXT NOT NULL REFERENCES assets(id),
  quantity TEXT,
  cost TEXT,
  risk_percent TEXT,
  reward_ratio TEXT NOT NULL,
  stop TEXT,
  target TEXT,
  stop_status TEXT NOT NULL CHECK (stop_status IN ('off', 'armed', 'triggered')),
  target_status TEXT NOT NULL CHECK (target_status IN ('off', 'armed', 'triggered')),
  stop_arm TEXT NOT NULL,
  target_arm TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, asset_id)
) STRICT;

CREATE TABLE asset_alert_events (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  asset_id TEXT NOT NULL REFERENCES assets(id),
  side TEXT NOT NULL CHECK (side IN ('stop', 'target')),
  armed_id TEXT NOT NULL,
  observed_at INTEGER NOT NULL,
  delivery TEXT NOT NULL CHECK (delivery IN ('pending', 'sent', 'rejected', 'unconfirmed')),
  UNIQUE (user_id, asset_id, side, armed_id)
) STRICT;

INSERT INTO asset_alert_settings (
  user_id, asset_id, cost, reward_ratio, stop, target, stop_status,
  target_status, stop_arm, target_arm, updated_at
)
SELECT p.user_id, p.asset_id,
  COALESCE(json_extract(pos.snapshot_json, '$.averageCost'), p.entry),
  p.ratio, p.stop, p.target,
  CASE WHEN s.zone = 'stop_reached' THEN 'triggered' ELSE 'armed' END,
  CASE WHEN s.zone = 'target_reached' THEN 'triggered' ELSE 'armed' END,
  lower(hex(randomblob(16))), lower(hex(randomblob(16))), unixepoch() * 1000
FROM trade_plans p
LEFT JOIN positions pos ON pos.plan_id = p.id AND pos.user_id = p.user_id
LEFT JOIN btc_alert_state s ON s.plan_id = p.id
WHERE p.notifications_enabled = 1 AND p.status = 'ACTIVE'
  AND NOT EXISTS (
    SELECT 1 FROM user_assets ua WHERE ua.user_id = p.user_id
      AND ua.asset_id = p.asset_id AND ua.removed_at IS NOT NULL
  )
ORDER BY p.created_at DESC, p.id
ON CONFLICT(user_id, asset_id) DO NOTHING;
