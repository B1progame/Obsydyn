# Steam Workshop and the developer's start options

Goal: on a Steam game's page, show the game's Workshop items and the start options the developer shipped (for example "Play without anti-cheat"), using only Steam's own local files and public data. Obsydyn never downloads Workshop files, never reads Steam credential files, and never touches anti-cheat files.

## Workshop

### Local files (read-only)

- `steamapps/workshop/appworkshop_<appid>.acf` (Valve text key-values), in each Steam library. Keys seen on this PC's real files:
  - top level: `appid`, `SizeOnDisk`, `NeedsUpdate`, `NeedsDownload`, `TimeLastUpdated`, `TimeLastFullCheck`, `TimeLastAppRan`, `LastBuildID`.
  - `WorkshopItemsInstalled` > `<publishedfileid>` > `size`, `timeupdated`, `manifest`.
  - `WorkshopItemDetails` > `<publishedfileid>` > `manifest`, `timeupdated`, `timetouched`, `subscribedby`, `latest_timeupdated`, `latest_manifest`.
- `steamapps/workshop/content/<appid>/<publishedfileid>/` holds the item's files.
- "Pending downloads": `NeedsDownload` or `NeedsUpdate` is `1`, an item in the details whose `latest_manifest` differs from the installed `manifest`, or an item that is subscribed (in the details) but not yet installed. The acf has no titles, so titles come from the public API.
- `subscribedby` holds an account id; Obsydyn does not read or show it.

### Public metadata

- `POST https://api.steampowered.com/ISteamRemoteStorage/GetPublishedFileDetails/v1/` with form fields `itemcount` and `publishedfileids[0..n]`; no key needed for public items (Steamworks Web API, `ISteamRemoteStorage`). Only the title is kept, cached in `steam_workshop.json` in the app's local data folder, so each item is asked once.
- Whether a game has a Workshop at all, when no local Workshop files exist: the store's `appdetails?filters=categories` lists category id 30 (Steam Workshop). Cached per game.

### Subscribing

Steam itself does it. Obsydyn opens:

- `steam://url/SteamWorkshopPage/<appid>` (the game's Workshop)
- `steam://url/CommunityFilePage/<publishedfileid>` (one item)

These are Steam browser protocol links (Valve Developer Community, "Steam browser protocol", https://developer.valvesoftware.com/wiki/Steam_browser_protocol). The ids are checked to be digits only before anything is opened.

## Start options

### Where they live

`<Steam>/appcache/appinfo.vdf`, a binary file Steam keeps for every app it knows. Format (SteamDatabase/SteamAppInfo, https://github.com/SteamDatabase/SteamAppInfo, and confirmed against this PC's file):

- header: magic `u32` (the low byte is the version: `0x27`, `0x28`, `0x29`, ...; `0x07564400 | version`), universe `u32`; from `0x29` also the string table offset (`u64`).
- per app: appid `u32` (0 ends the list), size `u32`, then `size` bytes: state `u32`, last updated `u32`, PICS token `u64`, SHA-1 of the text form (20 bytes), change number `u32`, from `0x28` the SHA-1 of the binary data (20 bytes), then the binary key-values.
- binary key-values: type byte, key, value. Types: `0` object, `1` string, `2` int32, `3` float, `4` pointer, `5` wide string, `6` color, `7` uint64, `8` end of object, `10` int64. Keys are inline C strings up to `0x28`; in `0x29` they are `u32` indexes into the string table at the header's offset (`u32` count, then C strings).
- newer layouts (`0x2A` and later, split into shard files) are not read; Obsydyn then shows no start options.

The launch list is `appinfo > config > launch > "0","1",...`, each with `executable`, `arguments`, `description`, `description_loc.<language>`, `type` (`default`, `option1`, `vr`, `none`, ...), `workingdir` and `config` (`oslist`, `osarch`, `betakey`, `ownsdlc`). These are the developer's own entries, as set up in the Steamworks partner site (Launch Options).

Obsydyn reads only this. On this PC (v`0x29` file) the parser read every app in the file: 745 apps, 190 with launch entries, 382 entries in total, 89 apps with two or more.

### What is shown

Only the developer's entries that apply here: no `betakey` or `ownsdlc` entries, and only the ones for this OS (Linux: Windows entries when the game has no native one, since Steam runs those through Proton). A game with fewer than two such entries shows nothing. The label is the developer's `description` (in the app language if the developer gave it), else the program and options. Nothing is added, renamed or hidden: if the developer ships a "no anti-cheat" entry it shows with their own words; if not, nothing about anti-cheat is shown, and Obsydyn has no way to switch it off.

### How an option is started

Through Steam, never directly:

- `steam://launch/<appid>/<anything>/<index>`: the index is the 0-based place in the list of options Steam shows. Reported by Steam users (Steam Community forums; GameHub issue #256 "Support for Steam games with multiple options to launch"): "steam://launch/<appid>/client/<n>", the middle segment is a placeholder. This form is not in Valve's official docs. Obsydyn uses a placeholder (`obsydyn`) and the index among the options it lists.
- `steam://launch/<appid>/dialog`: reported to ask Steam's launch-option chooser, and to respect the default set in the game's properties; `steam://run/<appid>//<args>/` ignores launch-option entries (same forum reports). Not used.
- `steam://rungameid/<appid>` is the usual start, unchanged when no option is chosen.

Valve documents `-applaunch <appid>` for starting through the client, but it takes plain arguments, not an entry of the launch list, so it cannot select an option.

The chosen option is stored as the global setting `steamopt:<game id>` (an index). When it is set, Play starts the game with that link instead of the usual one; "Start" on an option row starts it once and puts the default back.

### Beta branches

`appinfo > depots > branches` lists a game's beta branches and whether they need a password; reading them is possible without credentials. Not shown: switching branch is Steam's own setting and Obsydyn has nothing safe to do with the list.

## Not verified

- The `steam://launch/<appid>/x/<index>` form and which entries Steam counts in its index (it may differ from "the entries that apply here") rely on community reports, not on a live test with an installed game on this PC.
- Linux/Proton index behavior.
