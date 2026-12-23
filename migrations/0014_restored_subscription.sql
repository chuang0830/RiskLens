CREATE TRIGGER subscribe_restored_asset AFTER UPDATE OF removed_at ON user_assets
WHEN OLD.removed_at IS NOT NULL AND NEW.removed_at IS NULL
BEGIN
 INSERT OR IGNORE INTO news_subscriptions
 SELECT NEW.user_id,CASE market WHEN 'US' THEN 1 WHEN 'CRYPTO' THEN 2 WHEN 'TW' THEN 3 END,symbol,symbol,1
 FROM assets WHERE id=NEW.asset_id AND market IN ('US','CRYPTO','TW');
END;
