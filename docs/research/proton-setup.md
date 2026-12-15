# Proton setup for Windows games on Linux (umu-launcher)

Code: `app/src-tauri/src/umu.rs`, per-game page `app/src/lib/ProtonSettings.svelte`, wizard `app/src/lib/ProtonSetup.svelte`.

## What umu-launcher is
`umu-run` is the unified launcher that Heroic, Lutris and Faugus use: it runs a Windows program in Proton with Steam's Linux runtime, outside Steam.
Environment variables used (umu README): `WINEPREFIX` (the prefix), `GAMEID` (an id from the umu database, default `umu-default`), `PROTONPATH` (a full path, or `GE-Proton` which makes umu download the newest GE-Proton; default UMU-Proton), `STORE` (the storefront, for the database lookup, default `none`).
Usage: `WINEPREFIX=... GAMEID=umu-... STORE=gog PROTONPATH=... umu-run "<exe>" [args]`. Installers run the same way.
`GAMEID` links the game to its protonfixes script (dependencies such as vcrun, d3dcompiler, dotnet, fonts), which umu applies at launch.

## Database
`https://raw.githubusercontent.com/Open-Wine-Components/umu-database/main/umu-database.csv`, columns `TITLE,STORE,CODENAME,UMU_ID,COMMON ACRONYM,NOTE,EXE_STRINGS` (checked against the live file). CODENAME is the store's id (the GOG product id for GOG); UMU_ID is `umu-<steam id>` or an invented `umu-name`. Obsydyn looks a game up by GOG product id (read from the installed `goggame-<id>.info`) and by title, caches the CSV for a week, and uses `umu-default` when nothing matches or offline.

## What Obsydyn does
- Detects `umu-run` (PATH, ~/.local/bin). It never downloads or installs it; it shows the install command for the distribution (pacman, dnf, rpm-ostree, nixpkgs) and the project page. Bazzite: reports say umu-launcher ships in the image from 44.20260915; older images need an update (not verified on a real Bazzite here).
- Proton: detected GE-Proton / Proton folders (`~/.steam/root/compatibilitytools.d`, `~/.local/share/Steam/compatibilitytools.d`, umu's own folder, Steam's `common`). Choice "GE-Proton" sets `PROTONPATH=GE-Proton` (umu downloads it on first start, needs a network once); this is stated in the UI.
- Prefix per game: `<app data>/prefixes/<game id with letters, digits, - only>`.
- Installer: run through umu in that prefix (`.msi` via `msiexec /i`), the installed program is proposed from `drive_c/{GOG Games,Program Files,Program Files (x86),Games}`; a GOG folder's `goggame-<id>.info` names the primary program and the product id.
- Settings per game: Proton version, DXVK/VKD3D (off sets `PROTON_USE_WINED3D=1`), FSR (`WINE_FULLSCREEN_FSR=1`, GE-Proton), MangoHud (`MANGOHUD=1`, when installed), GameMode (`gamemoderun umu-run ...`, when installed), extra variables, launch args, winetricks verbs (`umu-run winetricks <verbs>`), open/reset prefix, `LANG`/`LC_ALL` from the game language.

## Not verified
Everything Linux-side compiles by plain code paths but was never run here (Windows PC). `umu-run winetricks`, `WINE_FULLSCREEN_FSR` on current Proton, and the Bazzite default are from documentation and memory.

## Sources
- https://github.com/Open-Wine-Components/umu-launcher (README: env vars, install)
- https://github.com/Open-Wine-Components/umu-database (rules, columns)
- https://www.linuxcompatible.org/story/bazzite-linux-4420260915-ships-with-umu-launcher-and-wifi-latency-fix/ (Bazzite)
