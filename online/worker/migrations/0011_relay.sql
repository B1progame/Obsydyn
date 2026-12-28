-- Own limit for the paid call relay (Cloudflare TURN): every handed-out credential is charged in advance
-- with a worst case. No foreign keys: deleting an account must not give budget back.
CREATE TABLE relay_leases (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  turn_user TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  charged INTEGER NOT NULL,
  reported INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX relay_leases_exp ON relay_leases(expires_at);
CREATE INDEX relay_leases_user ON relay_leases(user_id, expires_at);
-- who rang whom lately: only they (and people in a party) get relay credentials
CREATE TABLE relay_calls (
  a TEXT NOT NULL,
  b TEXT NOT NULL,
  until_at INTEGER NOT NULL,
  PRIMARY KEY (a, b)
);
CREATE INDEX relay_calls_b ON relay_calls(b);
-- sampled request counter for the owner's cost card (an estimate, not a bill)
CREATE TABLE usage_days (
  day TEXT PRIMARY KEY,
  requests INTEGER NOT NULL
);
