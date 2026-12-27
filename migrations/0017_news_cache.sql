-- Only public articles and summaries. Account-specific snapshots stay in news_digests.
CREATE TABLE news_cache (
  cache_key TEXT PRIMARY KEY,
  payload TEXT CHECK (payload IS NULL OR json_valid(payload)),
  owner TEXT,
  expires_at INTEGER NOT NULL
) STRICT;
CREATE INDEX news_cache_expiry ON news_cache(expires_at);

CREATE TABLE news_usage (
  utc_day TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('feed','ai')),
  calls INTEGER NOT NULL CHECK (calls > 0),
  PRIMARY KEY (utc_day,kind)
) STRICT;

CREATE TRIGGER prune_news_cache AFTER INSERT ON news_usage
BEGIN
  DELETE FROM news_cache WHERE expires_at <= unixepoch('now') * 1000;
  DELETE FROM news_usage WHERE utc_day < date(NEW.utc_day,'-30 days');
END;
