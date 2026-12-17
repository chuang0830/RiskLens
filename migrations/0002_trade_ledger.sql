CREATE UNIQUE INDEX accounts_owner_id ON accounts(user_id, id);

CREATE TABLE trade_plans (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL,
  account_id TEXT NOT NULL,
  asset_id TEXT NOT NULL REFERENCES assets(id),
  entry TEXT NOT NULL,
  stop TEXT NOT NULL,
  target TEXT NOT NULL,
  ratio TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'ACTIVE', 'CLOSED', 'CANCELLED')),
  created_at TEXT NOT NULL,
  UNIQUE (user_id, id),
  FOREIGN KEY (user_id, account_id) REFERENCES accounts(user_id, id)
) STRICT;

CREATE TABLE positions (
  plan_id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL,
  snapshot_json TEXT NOT NULL CHECK (json_valid(snapshot_json)),
  version INTEGER NOT NULL CHECK (version > 0),
  last_executed_at TEXT NOT NULL,
  FOREIGN KEY (user_id, plan_id) REFERENCES trade_plans(user_id, id)
) STRICT;

CREATE TABLE transactions (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL,
  plan_id TEXT NOT NULL,
  idempotency_key TEXT NOT NULL,
  request_json TEXT NOT NULL CHECK (json_valid(request_json)),
  result_json TEXT NOT NULL CHECK (json_valid(result_json)),
  expected_version INTEGER NOT NULL CHECK (expected_version >= 0),
  executed_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE (user_id, idempotency_key),
  FOREIGN KEY (user_id, plan_id) REFERENCES trade_plans(user_id, id)
) STRICT;

CREATE INDEX transactions_by_plan ON transactions(user_id, plan_id, executed_at, id);

CREATE TRIGGER apply_transaction AFTER INSERT ON transactions
BEGIN
  SELECT CASE WHEN COALESCE((
    SELECT version FROM positions WHERE plan_id = NEW.plan_id AND user_id = NEW.user_id
  ), 0) != NEW.expected_version THEN RAISE(ABORT, 'stale position version') END;
  SELECT CASE WHEN NOT EXISTS (
    SELECT 1 FROM trade_plans
    WHERE id = NEW.plan_id AND user_id = NEW.user_id AND status IN ('DRAFT', 'ACTIVE')
  ) THEN RAISE(ABORT, 'plan not open') END;
  SELECT CASE WHEN EXISTS (
    SELECT 1 FROM positions WHERE plan_id = NEW.plan_id AND last_executed_at > NEW.executed_at
  ) THEN RAISE(ABORT, 'out of order trade') END;
  INSERT INTO positions (plan_id, user_id, snapshot_json, version, last_executed_at)
  VALUES (NEW.plan_id, NEW.user_id, json_extract(NEW.result_json, '$.position'), NEW.expected_version + 1, NEW.executed_at)
  ON CONFLICT(plan_id) DO UPDATE SET
    snapshot_json = excluded.snapshot_json,
    version = excluded.version,
    last_executed_at = excluded.last_executed_at;
  UPDATE trade_plans SET status = CASE
    WHEN json_extract(NEW.result_json, '$.position.quantity') = '0' THEN 'CLOSED'
    ELSE 'ACTIVE'
  END WHERE id = NEW.plan_id AND user_id = NEW.user_id;
END;
