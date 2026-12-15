# Where launchers keep their install lists

Written 2026-12-14. These file locations come from the formats the launchers and well-known open-source
library managers (Playnite's plugins, Heroic, Lutris, Minigalaxy) use, and from the launchers' own link schemes.
**No page was fetched while writing this and none of the files below was read on a real install**: each adapter
is tested against a small sample made to match the format described here. If a launcher changes its format, the
adapter finds nothing (a scan never fails) and the "Check this PC" row shows the source as installed with no games.
No adapter reads a sign-in, token or cookie file; only install lists.

| Launcher | OS | File read | What it gives | How a game starts |
| --- | --- | --- | --- | --- |
| Battle.net | Windows | `C:\ProgramData\Battle.net\Agent\product.db` (Protocol Buffers) | per product: uid (field 1), product code (2), install path (field 1 inside field 3) | `battlenet://<uid>` |
| EA app / Origin | Windows | `<install folder>\__Installer\installerdata.xml` in `Program Files\EA Games`, `Origin Games` | `contentID`, title | `origin2://game/launch/?offerIds=<contentID>` |
| Rockstar Games Launcher | Windows | folders in `Program Files\Rockstar Games` | folder name; program from a known list (`PlayGTAV.exe`, `RDR2.exe`, ...) | the program (it opens the Rockstar launcher itself) |
| Riot Client | Windows | `C:\ProgramData\Riot Games\RiotClientInstalls.json` and `Metadata\<product>.<patchline>\*.product_settings.yaml` | client path, `product_install_full_path` | `RiotClientServices.exe --launch-product=<p> --launch-patchline=<l>` |
| itch.io app | Windows, Linux (also the flatpak) | `itch/db/butler.db` (SQLite: `caves`, `games`) | title, `verdict` JSON with `basePath` and `candidates` | the candidate program, else `itch://caves/<id>/launch` |
| Humble App | Windows | `%APPDATA%\Humble App\config.json`, list `game-collection-4` | name, `status`, `filePath`, `executablePath` | the program |
| Legacy Games | Windows | one folder per game in `Legacy Games` | folder name, the only program in it | the program |
| IndieGala client | Windows | one folder per game in `IGClient\Games` | same | the program |
| Amazon Games | Windows | `%LOCALAPPDATA%\Amazon Games\Data\Games\Sql\GameInstallInfo.sqlite`, table `DbSet` | `Id`, `ProductTitle`, `InstallDirectory`, `Installed` | `amazon-games://play/<Id>` |
| Bottles | Linux (also flatpak) | `bottles/<bottle>/bottle.yml`, `External_Programs` | bottle name, program names | `bottles-cli run -p <program> -b <bottle>` (flatpak: `flatpak run --command=bottles-cli com.usebottles.bottles ...`) |
| Minigalaxy | Linux | `~/GOG Games/<game>/start.sh` and `gameinfo` (first line is the title) | title | `start.sh` |
| MultiMC / PolyMC | Linux | `instances/<name>/instance.cfg` | `name=` | `multimc -l <instance>` |
| RetroArch | Windows, Linux (also flatpak) | `playlists/*.lpl` (JSON: `items[].path`, `label`, `core_path`) | ROM, label, core; entries whose core is `DETECT` are skipped | `retroarch -L <core> <rom>` |
| Moonlight, Steam Link, Xbox Cloud Gaming | both | program on PATH, flatpak export or install folder; the web app is `https://www.xbox.com/play` | ready-made tiles | the program, or the link in the browser |

## Already covered before this round

- Non-Steam games in Steam's `userdata/<id>/config/shortcuts.vdf`: `SteamShortcutsAdapter`. Steam ROM Manager writes its
  shortcuts into that same file, so its games are found there too.
- Flatpak games and any desktop entry with the Game category on Linux: `DesktopAdapter` reads
  `~/.local/share/applications`, `/usr/share/applications` and the flatpak export folders.
- Heroic (Epic, GOG, Amazon through nile), Legendary, Lutris, Prism Launcher, Ubisoft Connect (registry), GOG Galaxy (registry),
  Epic Games Launcher (`LauncherInstalled.dat`), Xbox app, Steam libraries.

## Not added

- Other Minecraft launchers (ATLauncher, CurseForge, official launcher): no start command that picks an instance
  was confirmed, so they stay as the launcher app tiles. MultiMC and PolyMC take `-l`, so they are added.
- Game Pass and EA Play browsing: Game Pass already has a keyless catalog in `store-sources.md`; EA Play has no public
  list without sign-in, so it was skipped.

## Cloud save status

Steam keeps `userdata/<user>/<appid>/remotecache.vdf` with a `syncstate` per cloud file. Obsydyn treats all `1` as
"Cloud saved" and anything else as "Not synced yet". The meaning of the values is from community knowledge and was not
checked against Valve documentation; Epic, GOG and others have no documented local state, so they show nothing.
