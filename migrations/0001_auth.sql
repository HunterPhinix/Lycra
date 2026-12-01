PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS shops (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  owner_name TEXT NOT NULL,
  whatsapp_phone TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL UNIQUE,
  shop_id TEXT NOT NULL REFERENCES shops(id),
  email TEXT UNIQUE,
  google_subject TEXT UNIQUE,
  password_hash TEXT,
  created_at INTEGER NOT NULL,
  CHECK (password_hash IS NOT NULL OR google_subject IS NOT NULL)
);

CREATE TABLE IF NOT EXISTS auth_sessions (
  token_hash TEXT PRIMARY KEY NOT NULL,
  user_pk TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS auth_sessions_expiry_idx
  ON auth_sessions(expires_at);

CREATE TABLE IF NOT EXISTS google_pending_signups (
  token_hash TEXT PRIMARY KEY NOT NULL,
  email TEXT NOT NULL,
  google_subject TEXT NOT NULL,
  owner_name TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);
