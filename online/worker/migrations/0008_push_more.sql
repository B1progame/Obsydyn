-- Notifications: who caused the last wake-up, what each device wants to hear about, and up to where it has
-- read each chat (for the number on the app's icon). Still no message content anywhere.
ALTER TABLE push_subs ADD COLUMN peer TEXT NOT NULL DEFAULT '';
CREATE TABLE push_prefs (
  device_id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  off TEXT NOT NULL DEFAULT '',
  names INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE push_seen (
  device_id TEXT NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  conv TEXT NOT NULL,
  at INTEGER NOT NULL,
  PRIMARY KEY (device_id, conv)
);
