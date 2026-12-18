CREATE TABLE login_sessions (
  token_hash TEXT PRIMARY KEY NOT NULL,
  subject TEXT NOT NULL,
  email TEXT NOT NULL,
  expires INTEGER NOT NULL
) STRICT;
CREATE INDEX login_sessions_expiry ON login_sessions(expires);
