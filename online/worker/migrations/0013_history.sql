-- Handing the kept messages from one device of an account to another. Additive: two new tables, nothing changed.
-- The pieces are sealed from device to device; the server cannot read them. They wait until the new device has
-- picked them up, and go after a few days at the latest.
CREATE TABLE history_asks (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  dst_device TEXT NOT NULL,
  src_device TEXT NOT NULL DEFAULT '',
  state TEXT NOT NULL CHECK (state IN ('open','sending','sent','denied')),
  total INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  UNIQUE (user_id, dst_device)
);
CREATE TABLE history_parts (
  ask_id TEXT NOT NULL REFERENCES history_asks(id) ON DELETE CASCADE,
  seq INTEGER NOT NULL,
  blob TEXT NOT NULL,
  PRIMARY KEY (ask_id, seq)
);
CREATE INDEX history_age ON history_asks(expires_at);
