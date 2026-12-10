<div align="center">

<img src="app/src-tauri/icons/128x128@2x.png" width="112" alt="Obsydyn" />

# Obsydyn

**Every game on your PC, on one console screen.**
A controller-first, fullscreen launcher for Windows and Bazzite.

[![Latest pre-release](https://img.shields.io/github/v/release/B1progame/Obsydyn?include_prereleases&label=pre-release&color=7a6cff)](https://github.com/B1progame/Obsydyn/releases)
![Windows](https://img.shields.io/badge/Windows-10%20%7C%2011-2ea8ff)
![Bazzite](https://img.shields.io/badge/Linux-Bazzite-a46bff)
![License](https://img.shields.io/badge/license-source--available-34d399)

[Download](https://github.com/B1progame/Obsydyn/releases) · [Wiki](docs/wiki/Home.md) · [Roadmap](docs/ROADMAP.md)

<img src="docs/screenshots/home.jpg" alt="Obsydyn home screen" width="100%" />

</div>

## Why

Your games live in Steam, Epic, GOG, Ubisoft, Xbox, Heroic, Prism and a dozen folders. Obsydyn finds
them all, shows them on one screen built for the sofa, and starts them **directly**: no launcher
page in between, no mouse needed.

## What it does

| | |
| --- | --- |
| **All your launchers** | Steam, Epic, GOG, Ubisoft, Xbox, Heroic, Legendary, Prism, RecompLauncher, PC ports, the Linux app menu, and any program you add yourself. |
| **Real data** | Real play time from Steam, real covers and icons, real news for each game, real screenshots. Nothing invented. |
| **Per game** | Launch options, environment variables, the game folder, and an editor for the game's own settings files, with a backup of the original. |
| **Profiles** | Up to the whole family: PINs, guests, daily time limits, 120 drawn profile pictures or your own photo. |
| **Living backgrounds** | Still art, slow drift, the game's own Steam trailer, or a layered scene. |
| **Controller first** | Every screen works with a pad. Guide button opens Home; drifting sticks are ignored. |
| **During a game** | Control center, screenshots to your Pictures folder, notices when a game crashes or a pad disconnects. |
| **Updates** | Checks this repository's releases. Turn on **Beta updates** to get pre-releases too. |

<table>
  <tr>
    <td><img src="docs/screenshots/library.jpg" alt="Library" /></td>
    <td><img src="docs/screenshots/game.jpg" alt="Game page" /></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/settings-editor.jpg" alt="Settings file editor" /></td>
    <td><img src="docs/screenshots/pictures.jpg" alt="Profile pictures" /></td>
  </tr>
</table>

## Install

**Windows:** download `Obsydyn_<version>_x64-setup.exe` from
[Releases](https://github.com/B1progame/Obsydyn/releases) and run it. Windows SmartScreen may warn
because the installer is not signed yet: choose *More info*, then *Run anyway*.

**Bazzite / Linux:** see [Installing on Bazzite](docs/wiki/Installing.md#bazzite).

Obsydyn updates itself from Settings, Updates. Pre-releases are marked *Pre-release* on GitHub and
only reach people who turned on **Beta updates**.

## Build it yourself

You need Rust (stable), Node 20+, and on Windows the WebView2 runtime (part of Windows 11).

```
cd app && npm install && npm run dev      # the interface in a browser, with sample data
cd app && npx tauri dev                   # the real app
cd app && npx tauri build                 # installer in target/release/bundle
cargo test --workspace                    # tests
```

More in [Building](docs/wiki/Building.md) and [docs/PACKAGING-AND-TESTING.md](docs/PACKAGING-AND-TESTING.md).

## How it is built

```
crates/obsydyn-core       profiles, settings, play time (SQLite)
crates/obsydyn-adapters   one adapter per launcher: finds games and how to start them
app/src-tauri             the native app: windows, launching, screenshots, config files, updates
app/src                   the interface, Svelte 5
anim                      the startup animation (Remotion)
telemetry/worker          the optional anonymous report receiver (Cloudflare Worker)
```

## Privacy

Obsydyn sends nothing unless you turn on anonymous reports (asked once; Settings, About). A report
says which launchers were found and how many of their games can start, once a week, and nothing
else. Update checks ask GitHub for the release list. Profile photos stay on your PC.
Details: [Privacy](docs/wiki/Privacy.md).

## Support

Obsydyn is made by one person. If it makes your sofa better, a coffee helps keep it going: the
Support row in Settings, About links there once it is set up.

## License

Source-available, not open source: read it, build it and run it for your own use. Sharing builds,
selling, or reusing the code needs written permission. See [LICENSE](LICENSE). Third-party parts
keep their own licenses. Game names and artwork belong to their owners.
