# Local API (obsydynd-lite)

Off by default. Settings, System, "Local API": "This PC only" listens on 127.0.0.1:47810; "Home network" listens on all
addresses and shows a warning. Every request needs the token shown in Settings (`Authorization: Bearer <token>`,
`X-Obsydyn-Token`, or `?token=`). "New token" makes the old one stop working. Requests from web pages (an `Origin` header)
are refused, and in local mode the `Host` header must be 127.0.0.1 or localhost.

| Request | Answer |
| --- | --- |
| `GET /games` | `{"games":[{"id","title","source"}]}` installed games |
| `GET /current` | `{"current":{"id","title"}}` or `null` |
| `POST /start/<id>` | asks Obsydyn to start the game through its normal flow (`%3A` for `:` in the id) |
| `POST /open` | brings Obsydyn to the front |

Starting goes through the interface, so profile rules (bedtime, approval) apply, and Obsydyn must be running.
The connection is plain HTTP: on a home network the token travels unencrypted.
