-- A code can let someone in at once, or only let them ask (the owner then accepts each person). Default: ask.
ALTER TABLE invites ADD COLUMN needs_approval INTEGER NOT NULL DEFAULT 1;
