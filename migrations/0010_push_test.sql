CREATE TABLE push_tests (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  requested_at INTEGER NOT NULL,
  accepted_at INTEGER
) STRICT;
