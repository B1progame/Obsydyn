# Game language changer

Code: `gamelang.rs` (database, apply, restore), `steamlang.rs` (Steam manifests), `data/languages.json`, `GameLanguage.svelte`.

## Setting
Per game `glang:<game id>`: empty = follow Obsydyn's language (default), `off` = leave the game alone, or a code (en, de, fr, es, it, pt, pl, ru, ja, ko, zh, nl, tr, sv, cs). Applied before launch; settings files are backed up once (`.obsydyn-original`) and listed in the same log as the button-style files, so "restore all" undoes them. Anti-cheat and online entries, unknown anti-cheat status and folders with anti-cheat files are refused (same rule as `buttons.rs`).

## Steam games
- Languages: the store API `appdetails?filters=basic` field `supported_languages` (HTML with `*` for audio), mapped to Steam's own names (german, latam, koreana, schinese ...). `steam_meta.rs`/appinfo.vdf was not used: it does not exist in this repo.
- Change: Steam keeps the per-game language in `steamapps/appmanifest_<appid>.acf` under `"UserConfig" { "language" ... }` (and `"MountedConfig"`). Verified: community reports that editing `UserConfig` language works only with Steam fully closed and is reverted otherwise (Steam forum threads, e.g. https://steamcommunity.com/app/519860/discussions/0/1643167006271213106 and others found by search). `MountedConfig` was NOT confirmed by any source; Obsydyn edits it only when the section exists, and only the value, every other byte unchanged. Untested against a real Steam here.
- Steam running: the person is asked first; then `steam -shutdown`, wait for the process, edit, keep `appmanifest_<id>.acf.bak` once, start Steam. Steam downloads missing language files itself (size not known, so none is shown).
- Back to the Steam default = the `.bak` is restored.
- Fallback when the manifest is missing or has an unexpected form: opens `steam://nav/games/details/<appid>` (listed on https://developer.valvesoftware.com/wiki/Steam_browser_protocol) and says so. `steam://gameproperties/<appid>` is also allowed (same page).
- Official support page: Steam Library, right click, Properties, Language (https://help.steampowered.com/faqs/view/4984-C127-121D-B3F2).
- Games with `steam_emu.ini`, `steam_settings`, creamapi/codex/goldberg files show nothing and are never touched.

## Other games (database)
Only verified entries are shipped:
- Minecraft Java Edition: `options.txt` key `lang`, value like `de_de` (https://minecraft.wiki/w/Options.txt_(Java_Edition)); default `.minecraft` folder only.
- Engine pattern Unreal `-culture=<code>` (https://dev.epicgames.com/documentation/unreal-engine/managing-the-active-culture-at-runtime): used only for a game whose entry names `"engine": "unreal"`; none do yet, because no game has been verified to honour it (forum reports are mixed).
Not verified, so not shipped: Factorio (PCGamingWiki and the Valve wiki blocked the fetch), Source `-language`, Epic (the Epic launcher has no per-game language setting; a feature request exists), GOG Galaxy (no documented per-game config or deep link found), Legendary/Heroic config.

## Proton games
Option "Game language through Windows" sets `LANG` and `LC_ALL` (locale of the chosen language) for the umu process.
