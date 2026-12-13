# Downloads: how Obsydyn installs games

Wish W72 and idea I10. One queue in Obsydyn (`app/src-tauri/src/dl.rs`, `app/src/lib/dl.svelte.ts`,
the Downloads page, the control center and the game page) for everything that installs. Obsydyn
only uses the stores' own official or open-source mechanisms. It never handles a password and never
downloads a store's content by itself where the store does not allow that.

Status key: **verified** means checked by a test or a real run in this project; **sourced** means the
behaviour comes from the documentation or source named, not run against a real install here.

## Steam (sourced, parsing verified by tests)

Obsydyn cannot download Steam content: the content servers need a signed-in Steam client and the
depots are licensed per account. What Valve documents is the `steam://` URL protocol, so:

| Action | Mechanism |
|---|---|
| Install | `steam://install/<appid>`. Steam opens its install dialog (library choice, shortcuts) and downloads. If Steam is not running, Obsydyn first starts it with `-silent` so it sits in the tray, waits a few seconds, then opens the link. |
| Uninstall | `steam://uninstall/<appid>`. Steam asks the person to confirm. |
| Pause, resume, cancel | **Not available as a URL.** Steam's Downloads page (`steam://open/downloads`) is the one place. The queue row says "Manage in Steam" and opens it. |
| Progress | Read `steamapps/appmanifest_<appid>.acf` in every library from `libraryfolders.vdf`. |

The manifest is Valve's text format (KeyValues). The keys Obsydyn reads, all on the top level:
`appid`, `name`, `StateFlags`, `BytesToDownload`, `BytesDownloaded`, `BytesToStage`, `BytesStaged`,
`SizeOnDisk`, `installdir`. Progress is `(BytesDownloaded + BytesStaged) / (BytesToDownload +
BytesToStage)`. When Steam has not written the byte counts yet, the size of `steamapps/downloading/<appid>`
is used for the bytes done (and the bar then moves without a percentage). Speed is the change in bytes
between ticks, smoothed (70/30), and the time left is remaining bytes divided by that speed.

`StateFlags` is a bit set (Valve's `EAppState`, as documented by the community in SteamKit and on
SteamDB): 2 update required, 4 fully installed, 256 update running, 512 update paused, 1024 update
started, 2048 uninstalling, 131072 validating, 262144 adding files, 524288 preallocating, 1048576
downloading, 2097152 staging, 4194304 committing. Obsydyn maps them to: working (any of the running
bits), paused (512), waiting (2 alone), installed (4 alone), removing (2048).

Downloads that begin in Steam itself are found too: every five seconds the manifests changed in the
last two minutes are read, and a game that is working or paused gets a row. A game that vanished
from Steam after it had been working is shown as cancelled.

What is **not** verified: the exact timing of Steam writing the byte counts to the manifest (the
file is rewritten every few seconds in the author's knowledge of Steam, not measured here), starting
Steam with `-silent` and handing it a link right after, and the install dialog appearing on top of the
game. Steam's own switch for downloading while playing is Steam, Settings, Downloads; Obsydyn's
"pause while I play" cannot pause Steam.

Sources: Valve Developer Community "Steam browser protocol"
(https://developer.valvesoftware.com/wiki/Steam_browser_protocol); SteamKit2 `EAppState`
(https://github.com/SteamRE/SteamKit); SteamDB app state documentation (https://steamdb.info/).

## Epic Games: legendary (sourced, command lines and parsing verified by tests)

Legendary is the open-source Epic client Heroic is built on (https://github.com/derrod/legendary).
Obsydyn runs it as a separate program, the way Heroic does, and does not link or copy it.

Command (taken from Heroic's `legendary/games.ts`):

```
legendary -y install <AppName> --base-path <dir> --skip-dlcs|--with-dlcs --skip-sdl [--max-workers N]
legendary -y uninstall <AppName>
```

Progress comes from its log lines, which Heroic parses with the same patterns:
`= Progress: 12.34% (…), Running for …, ETA: 00:01:05`, `= Downloaded: 123.4 MiB, Written: …`,
`+ Download<TAB>- 11.2 MiB/s (raw) / …`, `Download size: 1234.5 MiB`.

Pause: the process is stopped (on Windows with `taskkill /T /F` so child processes go too). Resume
starts the same command again; legendary keeps a resume file and continues with what was already
written. Cancel stops it and leaves the partly written files for the person to remove.

Sign-in: Obsydyn never signs in. It looks for legendary's `user.json` in Heroic's config
(`<heroic>/legendaryConfig/legendary/user.json`) or legendary's own (`~/.config/legendary/user.json`)
and, when it is Heroic's, points legendary at it with `LEGENDARY_CONFIG_PATH`. Without it the queue says
"Sign in to this store in Heroic first". Legendary's own `auth` command is not used.

Where the program is: `PATH`, then Heroic's bundled copy
(`<Heroic>/resources/app.asar.unpacked/build/bin/<arch>/<os>/`, in `%LOCALAPPDATA%\Programs\heroic`,
`C:\Program Files\Heroic`, `/opt/Heroic`, the Flatpak's files) and `<heroic config>/tools`.

Owned but not installed games: Heroic's cached library
`<heroic config>/store_cache/legendary_library.json`, read for `app_name`, `title`, `is_installed`.

## GOG: gogdl (sourced; flags from Heroic, output format shared with legendary)

gogdl is Heroic's GOG downloader (https://github.com/Heroic-Games-Launcher/heroic-gogdl). Its README
says it is made to be driven by other programs and that it needs a path to a JSON file with the tokens
(Heroic uses `<heroic config>/gog_store/auth.json`).

```
gogdl --auth-config-path <heroic>/gog_store/auth.json download <id> --platform windows --path <dir> --with-dlcs|--skip-dlcs [--max-workers N]
```

Taken from Heroic's `gog/games.ts` (which also passes `--support`, `--lang`, `--build`, `--branch`;
Obsydyn leaves those out so the defaults apply). Heroic reads its progress with the same patterns as
legendary. **Untested here:** whether `--skip-dlcs` exists in every gogdl release (Heroic passes it),
and that the progress lines come through the pipes without buffering. The GOG list is
`store_cache/gog_library.json`.
gogdl has no uninstall; the row says to remove the game in Heroic.

## Amazon Games: nile (sourced, same caveats)

nile (https://github.com/imLinguin/nile) is the open-source Amazon Games client Heroic uses.

```
nile install --base-path <dir> [--max-workers N] <id>      (NILE_CONFIG_PATH=<heroic>/nile_config/nile)
```

From Heroic's `nile/games.ts`. Sign-in file: `nile_config/nile/user.json`. Library cache:
`store_cache/nile_library.json`. Same pause and cancel as above. The nile README does not document its
options, so the arguments are the ones Heroic uses.

## Free games and owned DLC

Claiming stays on the store's own page (Obsydyn's Store, the Epic page, Steam). Once a game is in the
account it appears in "You own, not installed" (Epic, GOG, Amazon, from Heroic's library cache) or
installs through its Steam id, and goes through the same flow. DLC: the "Include DLC I own" setting
passes `--with-dlcs` to legendary and gogdl (nile has no such option); Steam installs DLC itself.

## When no tool is there

If none of legendary, gogdl or nile is found, or the person is not signed in, the Downloads page says
what is missing and offers Heroic (opens it, or its download page) and the Epic Games Launcher page.
The Store game page offers the store's own launcher in its "Where to open it" menu as before.

## Obsydyn's own updates

Updates of Obsydyn's other apps (winget, Flatpak) already download in parallel (`appupdates.svelte.ts`).
They appear in the same list as "App update" rows with their size when the tool reports it.

## Install location and free space

`dl_drives` lists the disks sysinfo reports (more than 4 GB, not removable) with free and total bytes
and suggests `<mount>\Games` (or `~/Games` on the home disk on Linux). The person picks one on the
Downloads page; it is remembered. Before a tool is started the free space of that drive must be
2 GB more than the size when it is known (the Store page can pass it) and 2 GB when not; a running
download is paused with a note when the room left is less than what it still has to fetch plus 200 MB.
Steam chooses its own library in its install dialog; its libraries and their free space are shown.
Steam enforces its own space check.

## Network and playing

* **Pause while I play** (default on): when a game started by Obsydyn is running, the tools are
  stopped and continue by themselves afterwards. Only what Obsydyn paused resumes; a download the
  person paused stays paused. Steam cannot be paused by Obsydyn.
* **Pause on a metered connection** (off by default): asks the system once a minute. Windows:
  `NetworkInformation.GetInternetConnectionProfile().GetConnectionCost().NetworkCostType` through
  PowerShell (Fixed or Variable counts as metered). Linux: `nmcli -g GENERAL.METERED device show`.
  This is the system's own signal for "do not download much here"; it is not the same as "Wi-Fi only".
  Not tested on a real metered connection.
* **Gentle downloads**: `--max-workers 2` for the tools. None of the three has a real speed limit
  option, so this is as close to a limit as they allow. It is not a bandwidth cap.
* **At the same time**: 1 to 3 tools at once (default 1).

## Persistence and notifications

The queue is saved to `dl_queue.json` in Obsydyn's local data. After a restart, whatever Obsydyn was
running is shown as paused ("Paused when Obsydyn closed"), ready to resume. When a download finishes
or fails, the window gets a toast (which also lands in the control center's notifications) and the
library is scanned again so the game shows as installed.

## Tests

`cargo test --lib dl::` covers the appmanifest parser, the state bits, the progress and speed maths
(smoothing, restart, time left), the line parser for the tools, the queue (order, limits, pause,
resume, cancel, holds, tidy), drive lookup, the command lines and the Heroic library reader.
Nothing was run against a real Steam, Epic, GOG or Amazon install.
