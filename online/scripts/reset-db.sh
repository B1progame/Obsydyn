#!/bin/sh
# Wipes all rows of the LOCAL dev database (never touches a remote one).
cd "$(dirname "$0")/../worker" && npx wrangler d1 execute obsydyn-online --local --persist-to .wrangler/state --command "DELETE FROM users; DELETE FROM invites; DELETE FROM challenges; DELETE FROM rate; DELETE FROM link_offers; DELETE FROM messages; DELETE FROM sessions;" 2>&1 | tail -3
