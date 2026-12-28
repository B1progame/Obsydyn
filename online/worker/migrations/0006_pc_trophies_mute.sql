-- My PC, trophies for friends, mute and block. Only sealed blobs; the server never reads a game name.
CREATE TABLE blocks (
  blocker TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  blocked TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (blocker, blocked)
);
CREATE INDEX blocks_blocked ON blocks(blocked);

-- until_at = 0 means "until I turn it on again"; conv is a friend's user id or a group id
CREATE TABLE mutes (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  conv TEXT NOT NULL,
  until_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, conv)
);

-- one sealed blob per owner, kind, writing device and reading device
CREATE TABLE sealed (
  owner TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('pc','trophies')),
  src_device TEXT NOT NULL,
  dst_device TEXT NOT NULL,
  blob TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (owner, kind, src_device, dst_device)
);
CREATE INDEX sealed_dst ON sealed(dst_device, kind);
