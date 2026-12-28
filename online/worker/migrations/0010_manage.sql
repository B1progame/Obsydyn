-- Parents can lock an account from the Obsydyn app (no separate child account type), reports about a person,
-- and which version of the info page an account has seen. Additive only: existing accounts are unmanaged.
ALTER TABLE users ADD COLUMN info_seen INTEGER NOT NULL DEFAULT 0;

-- secret_hash: SHA-256 of a secret that only the parent's app keeps (behind the parent PIN)
CREATE TABLE managed (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  secret_hash TEXT NOT NULL UNIQUE,
  pc TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  locked INTEGER NOT NULL DEFAULT 0,
  locked_at INTEGER NOT NULL DEFAULT 0,
  until_at INTEGER NOT NULL DEFAULT 0,      -- 0 = until opened again
  calls INTEGER NOT NULL DEFAULT 0,         -- 1 = locked
  friends INTEGER NOT NULL DEFAULT 0,
  groups INTEGER NOT NULL DEFAULT 0,
  schedule TEXT NOT NULL DEFAULT ''         -- '' or {"tz":..,"wake":min,"bed":[7 x min|null]}
);

-- asked by the app, waits for the account's own yes on another sign-in
CREATE TABLE manage_offers (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  id TEXT NOT NULL,
  secret_hash TEXT NOT NULL,
  pc TEXT NOT NULL,
  token_hash TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);

-- messages: only what the reporter chose and saw, as readable text
CREATE TABLE person_reports (
  id TEXT PRIMARY KEY,
  reporter TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  target TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reason TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  messages TEXT NOT NULL DEFAULT '[]',
  to_parent INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE INDEX person_reports_reporter ON person_reports(reporter, created_at);
