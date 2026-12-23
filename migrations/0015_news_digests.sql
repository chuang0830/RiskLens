CREATE TABLE news_digests (
 id TEXT PRIMARY KEY,
 user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 market INTEGER NOT NULL CHECK(market BETWEEN 1 AND 3),
 session_day TEXT NOT NULL,
 published_at INTEGER NOT NULL,
 preview TEXT NOT NULL,
 snapshot TEXT NOT NULL CHECK(json_valid(snapshot)),
 delivery TEXT NOT NULL DEFAULT 'pending',
 read_at INTEGER,
 UNIQUE(user_id,market,session_day)
) STRICT;
CREATE INDEX recent_digests ON news_digests(user_id,published_at DESC,id DESC);
