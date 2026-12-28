-- Game pictures for a person's own devices: sealed packs, and per device a sealed list of them.
CREATE TABLE pic_packs (
  owner TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  src_device TEXT NOT NULL,
  id TEXT NOT NULL,
  size INTEGER NOT NULL,
  data BLOB NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (owner, src_device, id)
);

CREATE TABLE pic_index (
  owner TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  src_device TEXT NOT NULL,
  dst_device TEXT NOT NULL,
  blob TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (owner, src_device, dst_device)
);
