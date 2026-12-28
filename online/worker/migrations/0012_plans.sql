-- Game night, weekly tasks and favourite trophies. Everything a person wrote or chose is a sealed copy per
-- device (JSON {deviceId: blob}), so one action is one row written.
CREATE TABLE plans (
  id TEXT PRIMARY KEY,
  owner TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  group_id TEXT REFERENCES chat_groups(id) ON DELETE CASCADE,
  user_a TEXT REFERENCES users(id) ON DELETE CASCADE,
  user_b TEXT REFERENCES users(id) ON DELETE CASCADE,
  at INTEGER NOT NULL,
  src_device TEXT NOT NULL,
  copies TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX plans_group ON plans(group_id);
CREATE INDEX plans_a ON plans(user_a);
CREATE INDEX plans_b ON plans(user_b);
CREATE INDEX plans_at ON plans(at);

-- remind is the only part of an answer the server can read: 0 means "do not wake me"
CREATE TABLE plan_answers (
  plan_id TEXT NOT NULL REFERENCES plans(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  remind INTEGER NOT NULL,
  src_device TEXT NOT NULL,
  copies TEXT NOT NULL,
  PRIMARY KEY (plan_id, user_id)
);

CREATE TABLE quests (
  id TEXT PRIMARY KEY,
  owner TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  updated_at INTEGER NOT NULL
);
CREATE TABLE quest_people (
  quest_id TEXT NOT NULL REFERENCES quests(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  joined INTEGER NOT NULL DEFAULT 0,
  src_device TEXT,
  copies TEXT,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (quest_id, user_id)
);
CREATE INDEX quest_people_user ON quest_people(user_id);

-- kind 'pick': the chosen favourites, for friends. kind 'list': what the PC app offers to choose from.
CREATE TABLE showcase (
  owner TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('pick', 'list')),
  src_device TEXT NOT NULL,
  copies TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (owner, kind)
);
