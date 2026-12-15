-- Migration 004: riders choose their own secret code; sign in on other devices by name + code.
ALTER TABLE riders ADD COLUMN secret_salt TEXT;
ALTER TABLE riders ADD COLUMN secret_hash TEXT;
CREATE TABLE IF NOT EXISTS rider_tokens (id INTEGER PRIMARY KEY, rider_id INTEGER NOT NULL REFERENCES riders(id) ON DELETE CASCADE, key_hash TEXT NOT NULL UNIQUE, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS login_fails (name TEXT NOT NULL, at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS login_fails_name ON login_fails (name, at);
