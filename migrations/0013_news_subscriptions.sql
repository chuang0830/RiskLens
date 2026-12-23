CREATE TABLE news_subscriptions (
 user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 m INTEGER NOT NULL CHECK(m IN (1,2,3)),
 id TEXT NOT NULL,
 name TEXT NOT NULL,
 enabled INTEGER NOT NULL CHECK(enabled IN (0,1)),
 PRIMARY KEY(user_id,m,id)
) STRICT;

CREATE TRIGGER subscribe_new_asset AFTER INSERT ON user_assets
WHEN NEW.removed_at IS NULL
BEGIN
 INSERT OR IGNORE INTO news_subscriptions
 SELECT NEW.user_id,CASE market WHEN 'US' THEN 1 WHEN 'CRYPTO' THEN 2 WHEN 'TW' THEN 3 END,symbol,symbol,1
 FROM assets WHERE id=NEW.asset_id AND market IN ('US','CRYPTO','TW');
END;
