-- How Long Will My Light Last? database (Cloudflare D1)
-- Run once: npx wrangler d1 execute <db-name> --remote --file=db/schema.sql

CREATE TABLE IF NOT EXISTS brands (
  id        INTEGER PRIMARY KEY,
  name      TEXT NOT NULL UNIQUE COLLATE NOCASE,
  approved  INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS models (
  id        INTEGER PRIMARY KEY,
  brand_id  INTEGER NOT NULL REFERENCES brands(id) ON DELETE CASCADE,
  name      TEXT NOT NULL COLLATE NOCASE,
  approved  INTEGER NOT NULL DEFAULT 1,
  msrp_cents INTEGER,                   -- typical price
  kind      TEXT,                       -- 'head' or 'tail'
  photo_url TEXT,                       -- maker's product photo, once licensed
  UNIQUE (brand_id, name)
);

-- Maker's published specs per mode, typed in from the maker's own spec pages
CREATE TABLE IF NOT EXISTS model_modes (
  id             INTEGER PRIMARY KEY,
  model_id       INTEGER NOT NULL REFERENCES models(id) ON DELETE CASCADE,
  level          TEXT NOT NULL,          -- Low, Medium, High, Max, Boost, Eco, Flash...
  lumens         INTEGER,                -- rated lumens
  rated_minutes  INTEGER,                -- maker's claimed runtime
  UNIQUE (model_id, level)
);

-- Anonymous riders: a generated display name plus a hash of their recovery code
CREATE TABLE IF NOT EXISTS riders (
  id          INTEGER PRIMARY KEY,
  name        TEXT NOT NULL UNIQUE,
  key_hash    TEXT NOT NULL UNIQUE,      -- posting key of the device that signed up
  created_at  TEXT NOT NULL,
  secret_salt TEXT,                      -- the rider's own secret code, kept only as a
  secret_hash TEXT                       -- salted PBKDF2 fingerprint
);

-- Posting keys for other devices a rider signs in on
CREATE TABLE IF NOT EXISTS rider_tokens (
  id          INTEGER PRIMARY KEY,
  rider_id    INTEGER NOT NULL REFERENCES riders(id) ON DELETE CASCADE,
  key_hash    TEXT NOT NULL UNIQUE,
  created_at  TEXT NOT NULL
);

-- Wrong sign-in tries, to slow down guessing
CREATE TABLE IF NOT EXISTS login_fails (
  name TEXT NOT NULL,
  at   TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS login_fails_name ON login_fails (name, at);

CREATE TABLE IF NOT EXISTS results (
  id             INTEGER PRIMARY KEY,
  rider_id       INTEGER NOT NULL REFERENCES riders(id) ON DELETE CASCADE,
  model_id       INTEGER NOT NULL REFERENCES models(id) ON DELETE CASCADE,
  setting_type   TEXT NOT NULL CHECK (setting_type IN ('level','percent','lumens')),
  setting_value  TEXT NOT NULL,          -- 'Low' / '10' / '400'
  flashing       INTEGER NOT NULL DEFAULT 0,
  rated_lumens   INTEGER,                -- maker's number for this setting
  est_lumens     INTEGER,                -- rider's own estimate
  temp_band      TEXT,                   -- '<32','32-50','50-70','70-85','>85' (deg F)
  place          TEXT,                   -- 'indoors' / 'outdoors'
  battery_age    TEXT,                   -- 'new','<1y','1-2y','2y+'
  price_cents    INTEGER,
  device         TEXT,                   -- 'phone','tablet','computer'
  status         TEXT NOT NULL CHECK (status IN ('out','stopped')),
  started_at     TEXT NOT NULL,
  check_seconds  INTEGER NOT NULL,
  runtime_min    REAL NOT NULL,          -- minutes: last check with the light on
  runtime_max    REAL,                   -- minutes: first check with it off (status 'out')
  readings       TEXT NOT NULL,          -- JSON [[minutes, brightness 0-100], ...]
  approved       INTEGER NOT NULL DEFAULT 1,  -- 0 while its brand or model awaits approval
  created_at     TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS results_model ON results(model_id, approved);
CREATE INDEX IF NOT EXISTS results_rider_day ON results(rider_id, created_at);
