-- Own profile pictures (small JPEG or WebP, readable by the server: not end-to-end encrypted),
-- and when a device was last here, shown to its owner while a new device waits for approval.
CREATE TABLE avatars (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  mime TEXT NOT NULL,
  data BLOB NOT NULL,
  version INTEGER NOT NULL
);
ALTER TABLE devices ADD COLUMN last_seen INTEGER NOT NULL DEFAULT 0;
