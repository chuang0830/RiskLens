CREATE TABLE user_preferences (
  user_id TEXT PRIMARY KEY REFERENCES users(id) NOT NULL,
  settings TEXT CHECK(settings IS NULL OR json_valid(settings)),
  completed INTEGER NOT NULL DEFAULT 0 CHECK(completed IN (0,1)),
  revision INTEGER NOT NULL DEFAULT 0 CONSTRAINT current_revision CHECK(revision >= 0)
) STRICT;
CREATE INDEX plans_by_user_asset ON trade_plans(user_id, asset_id);
