-- Several parents for one child. children.parent_user stays the one who linked the PC (nothing about existing
-- children changes); the others are rows here, invited by that parent and counted once they said yes.
CREATE TABLE child_parents (
  child_id TEXT NOT NULL REFERENCES children(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  invited_by TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending','accepted')),
  created_at INTEGER NOT NULL,
  PRIMARY KEY (child_id, user_id)
);
CREATE INDEX child_parents_user ON child_parents(user_id, status);
