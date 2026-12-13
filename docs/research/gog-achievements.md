# GOG achievements

## Route 1: GOG Galaxy's local database (read-only)

`C:\ProgramData\GOG.com\Galaxy\storage\galaxy-2.0.db` (SQLite) is the client's cache. Obsydyn copies it to a temp file and opens the copy read-only (Galaxy keeps the original locked). It reads `GamePieces` joined to `GamePieceTypes` for types whose name contains "achievement", with release keys such as `gog_1207658924`, and `originalTitle` rows for names. The JSON is read by field names (`achievement_key`, `name`, `description`, `image_url_unlocked`, `image_url_locked`, `rarity`, `date_unlocked`, `visible`), snake or camel case.

Status: the schema is not documented anywhere official, and no Galaxy install was available here, so the table and type names are an assumption built from community sources (the file path and the `GamePieces` table are mentioned on GOG's forum and by tools such as the GOG Galaxy 2.0 stats exporter). The reader gives nothing, rather than failing, when the shape differs. It is tested only against a fixture database made to that assumed schema. Confirm with DB Browser for SQLite on a PC with Galaxy.

## Route 2: gameplay.gog.com with the person's own sign-in

- Endpoint: `GET https://gameplay.gog.com/clients/{product_id}/users/{user_id}/achievements` with `Authorization: Bearer <access token>`. Answer: `total_count`, `limit`, `page_token`, `items[]` with `achievement_id`, `achievement_key`, `visible`, `name`, `description`, `image_url_unlocked`, `image_url_locked`, `rarity`, `rarity_level_slug`, `date_unlocked` (null when locked). Documented in the community GOG API docs (gogapidocs.readthedocs.io, Galaxy APIs) and used by Playnite's SuccessStory (CommonPluginsStores `GogApi`).
- Sign-in: OAuth code flow in GOG's own page, in a window of Obsydyn (`auth.gog.com/auth?client_id=46899977096215655&redirect_uri=https://embed.gog.com/on_login_success?origin=client&response_type=code&layout=galaxy`). The window watches for the redirect to `embed.gog.com/on_login_success`, takes the `code`, and exchanges it at `https://auth.gog.com/token` (`grant_type=authorization_code`, then `refresh_token`). The client id and secret are GOG Galaxy's public ones, the same Heroic's `heroic-gogdl` (`gogdl/auth.py`) uses. The user name comes from `https://users.gog.com/users/{user_id}`.
- Obsydyn keeps only the access and refresh token in its own data folder, like the Epic sign-in. It never sees the password.

Status: parsers and the token answer are tested with fixtures. The live sign-in and fetch were not run with a real GOG account.
