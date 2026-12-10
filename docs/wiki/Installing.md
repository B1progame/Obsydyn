# Installing

## Windows 10 and 11
1. Open [Releases](https://github.com/B1progame/Obsydyn/releases) and download `Obsydyn_<version>_x64-setup.exe`.
2. Run it. Windows asks for permission once, because Obsydyn installs for all accounts on the PC
   (so a family account can use it too).
3. SmartScreen may say the app is unrecognised; the installer is not code-signed yet. Choose
   **More info**, then **Run anyway**.
4. Obsydyn opens when the installer is done.

WebView2 is needed and is part of Windows 11; on Windows 10 the installer fetches it if missing.

## Bazzite
Releases contain the Windows installer for now. On Bazzite, build the AppImage (see
[Building](Building.md)), put it next to `packaging/install-bazzite.sh` and run:

```
bash install-bazzite.sh
```

It installs to `~/Applications`, adds a menu entry and opens Obsydyn.

## First start
The guide asks for your profile, family members (with a manager PIN and children's daily time),
the PC setup (optional family account with automatic sign-in), how Obsydyn starts, the look, and
which games to show. Everything can be changed later in Settings.

## Uninstalling
Windows: Settings, Apps, Obsydyn, Uninstall. Profiles and settings stay in
`%APPDATA%\dev.obsydyn.app` until you delete that folder.
