-- W FIRE ASCEND initial D1 schema.
-- Additive migration: safe for an empty database; no existing rows are removed.
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL UNIQUE,
  username_norm TEXT UNIQUE,
  password_salt TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  recovery_salt TEXT,
  recovery_hash TEXT,
  role TEXT NOT NULL DEFAULT 'player',
  profile_json TEXT NOT NULL DEFAULT '{}',
  created_at INTEGER NOT NULL DEFAULT (CAST(strftime('%s','now') AS INTEGER) * 1000),
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL DEFAULT (CAST(strftime('%s','now') AS INTEGER) * 1000)
);

CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_expires_at ON sessions(expires_at);
CREATE INDEX IF NOT EXISTS idx_users_username_norm ON users(username_norm);

CREATE TABLE IF NOT EXISTS auth_meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS room_directory (
  code TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  pass_hash TEXT NOT NULL,
  max_players INTEGER NOT NULL CHECK(max_players BETWEEN 2 AND 10),
  bots_enabled INTEGER NOT NULL DEFAULT 0 CHECK(bots_enabled IN (0,1)),
  bot_count INTEGER NOT NULL DEFAULT 0 CHECK(bot_count BETWEEN 0 AND 9),
  bot_diff TEXT NOT NULL DEFAULT 'medium',
  players INTEGER NOT NULL DEFAULT 0 CHECK(players >= 0),
  created_at INTEGER NOT NULL DEFAULT (CAST(strftime('%s','now') AS INTEGER) * 1000)
);

CREATE INDEX IF NOT EXISTS idx_room_directory_players_created
  ON room_directory(players, created_at DESC);
