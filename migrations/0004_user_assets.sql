ALTER TABLE assets ADD COLUMN is_catalog INTEGER NOT NULL DEFAULT 1
  CHECK (is_catalog IN (0, 1));

CREATE TABLE user_assets (
  user_id TEXT NOT NULL REFERENCES users(id),
  asset_id TEXT NOT NULL REFERENCES assets(id),
  display_name TEXT,
  PRIMARY KEY (user_id, asset_id)
) STRICT;
