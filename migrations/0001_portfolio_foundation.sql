CREATE TABLE users (
  id TEXT PRIMARY KEY NOT NULL,
  identity_subject TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL,
  role TEXT NOT NULL,
  created_at TEXT NOT NULL
) STRICT;

CREATE TABLE portfolios (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id),
  name TEXT NOT NULL CHECK (length(trim(name)) > 0),
  base_currency TEXT NOT NULL CHECK (length(trim(base_currency)) > 0),
  created_at TEXT NOT NULL,
  UNIQUE (user_id, id)
) STRICT;

CREATE TABLE accounts (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id),
  portfolio_id TEXT NOT NULL,
  name TEXT NOT NULL CHECK (length(trim(name)) > 0),
  venue TEXT NOT NULL CHECK (length(trim(venue)) > 0),
  currency TEXT NOT NULL CHECK (length(trim(currency)) > 0),
  created_at TEXT NOT NULL,
  FOREIGN KEY (user_id, portfolio_id) REFERENCES portfolios(user_id, id)
) STRICT;

CREATE INDEX accounts_by_owner_portfolio
  ON accounts(user_id, portfolio_id, created_at, id);

CREATE TABLE assets (
  id TEXT PRIMARY KEY NOT NULL,
  market TEXT NOT NULL CHECK (length(trim(market)) > 0),
  venue TEXT NOT NULL CHECK (length(trim(venue)) > 0),
  symbol TEXT NOT NULL CHECK (length(trim(symbol)) > 0),
  quote_currency TEXT NOT NULL CHECK (length(trim(quote_currency)) > 0),
  tick_size TEXT,
  lot_size TEXT,
  created_at TEXT NOT NULL,
  UNIQUE (market, venue, symbol)
) STRICT;
