<img src="../assets/wiki/Installing.jpg" alt="Installing" width="100%" />

# Installing

## Windows

> [!TIP]
> Obsydyn installs for your own account and needs no administrator rights.

1. Open [Releases](https://github.com/B1progame/Obsydyn/releases) and download `Obsydyn_<version>_x64-setup.exe`.
2. Run it. SmartScreen may say the app is unrecognised, because the installer is not code-signed
   yet: choose **More info**, then **Run anyway**.
3. Obsydyn opens when the installer is done.

WebView2 is part of Windows 11; on Windows 10 the installer fetches it if it is missing.

> [!NOTE]
> Older versions installed for every account on the PC. If you still have that copy, Settings,
> Updates shows **Remove the old copy**; it asks for permission once.

## Linux

Every release carries five Linux files. Pick one:

| File | Best for |
| --- | --- |
| `Obsydyn_<version>_x86_64.flatpak` | **Bazzite**, SteamOS-like systems, any distribution with Flatpak |
| `Obsydyn_<version>_amd64.AppImage` | any distribution, no install: make it executable and run it |
| `Obsydyn_<version>_amd64.deb` | Debian, Ubuntu, Mint, Pop!_OS |
| `Obsydyn-<version>-1.x86_64.rpm` | Fedora and other rpm systems (not Bazzite, which is image-based) |

### Bazzite

```sh
flatpak install --user https://b1progame.github.io/Obsydyn/obsydyn.flatpakref
flatpak run dev.obsydyn.app
```

Install it this way and not from the downloaded `.flatpak` file: a copy from the file has no source to
update from. If you already have one, this moves it over once; games, profiles and settings stay:

```sh
flatpak remote-add --user --if-not-exists obsydyn https://b1progame.github.io/Obsydyn/obsydyn.flatpakrepo
flatpak install --user --reinstall obsydyn dev.obsydyn.app
```

From beta 28.1 on, Obsydyn does this by itself when you press Update. A copy installed for the whole
system does it from beta 28.6 on; on an older one run the lines above once.

Or put the AppImage next to `packaging/install-bazzite.sh` and run `bash install-bazzite.sh`: it
installs to `~/Applications`, adds a menu entry and opens Obsydyn.

## Obsydyn Lite

A small app for a second computer: your Obsydyn Online site with calls, screen sharing and
notifications, without the game launcher. Releases carry `Obsydyn-Lite_<version>_x64-installer.exe`
for Windows and Lite files for Linux. It asks for your site's address or an invitation link.
The Linux build has not been tried on a real Linux PC yet.

## First start

The guide walks through, in this order:

| Step | What you choose |
| --- | --- |
| You | your name and picture |
| Family | family members, a manager PIN, children's daily time |
| This PC | an optional family account that signs in by itself and opens Obsydyn |
| Start | whether Obsydyn starts with the PC, fullscreen, with the Windows key |
| Look | background, effects, colours |
| Games | which launchers and folders to show |

Everything can be changed later in Settings.

## Uninstalling

- **Windows:** Settings, Apps, Obsydyn, Uninstall. Profiles and settings stay in
  `%APPDATA%\dev.obsydyn.app` until you delete that folder.
- **Flatpak:** `flatpak uninstall dev.obsydyn.app`.

---

<div align="center"><sub><a href="Home.md">← Welcome to Obsydyn</a> &nbsp;·&nbsp; <a href="Home.md">Wiki home</a> &nbsp;·&nbsp; <a href="Adding-Games.md">Your games →</a></sub></div>
