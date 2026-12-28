-- Chat speed: a client-made id so that a retried send never stores a message twice, and when a
-- message was first received by a device of another person ("delivered").
ALTER TABLE messages ADD COLUMN cid TEXT;
ALTER TABLE messages ADD COLUMN delivered_at INTEGER;
CREATE UNIQUE INDEX messages_cid ON messages(sender_device, cid, recipient_device) WHERE cid IS NOT NULL;
CREATE INDEX messages_msg ON messages(msg_id);
