-- more ways to sign in; the owner approves new people; new devices wait for approval; app link codes
ALTER TABLE users ADD COLUMN status TEXT NOT NULL DEFAULT 'approved';   -- approved | waiting | declined
ALTER TABLE users ADD COLUMN decided_at INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN via TEXT NOT NULL DEFAULT 'passkey';
ALTER TABLE invites ADD COLUMN max_uses INTEGER NOT NULL DEFAULT 1;
ALTER TABLE invites ADD COLUMN uses INTEGER NOT NULL DEFAULT 0;
ALTER TABLE invites ADD COLUMN revoked INTEGER NOT NULL DEFAULT 0;
UPDATE invites SET uses = 1 WHERE used_by IS NOT NULL;
ALTER TABLE devices ADD COLUMN approved INTEGER NOT NULL DEFAULT 1;
ALTER TABLE sessions ADD COLUMN method TEXT NOT NULL DEFAULT 'passkey';

CREATE TABLE identities (
  provider TEXT NOT NULL,            -- 'firebase' or 'discord'
  subject TEXT NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  via TEXT NOT NULL,                 -- google.com, github.com, microsoft.com, emailLink, discord
  created_at INTEGER NOT NULL,
  PRIMARY KEY (provider, subject)
);
CREATE INDEX identities_user ON identities(user_id);

CREATE TABLE oauth_states (state_hash TEXT PRIMARY KEY, verifier TEXT NOT NULL, user_id TEXT, expires_at INTEGER NOT NULL);

-- a proven outside identity, waiting for the browser to finish signing in
CREATE TABLE tickets (
  ticket_hash TEXT PRIMARY KEY, provider TEXT NOT NULL, subject TEXT NOT NULL, email TEXT NOT NULL,
  name TEXT NOT NULL, via TEXT NOT NULL, expires_at INTEGER NOT NULL
);

CREATE TABLE backups (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  pub TEXT NOT NULL, blob TEXT NOT NULL, updated_at INTEGER NOT NULL
);

CREATE TABLE app_links (
  code_hash TEXT PRIMARY KEY, user_code TEXT NOT NULL UNIQUE, device_pub TEXT NOT NULL, label TEXT NOT NULL,
  user_id TEXT, device_id TEXT, denied INTEGER NOT NULL DEFAULT 0, expires_at INTEGER NOT NULL
);
