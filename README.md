<div align="center">

<img src="docs/assets/hero.jpg" alt="Obsydyn: every game on your PC, on one console screen" width="100%" />

<br />

[![Download](https://img.shields.io/github/v/release/B1progame/Obsydyn?include_prereleases&label=download&style=for-the-badge&color=6f8dff&labelColor=11142a)](https://github.com/B1progame/Obsydyn/releases)
[![Windows](https://img.shields.io/badge/Windows-10%20%C2%B7%2011-7ad8ff?style=for-the-badge&labelColor=11142a)](docs/wiki/Installing.md#windows)
[![Linux](https://img.shields.io/badge/Linux-Bazzite%20%C2%B7%20Flatpak%20%C2%B7%20AppImage-c18bff?style=for-the-badge&labelColor=11142a)](docs/wiki/Installing.md#linux)
[![License](https://img.shields.io/badge/license-source--available-e08cff?style=for-the-badge&labelColor=11142a)](LICENSE)

### A controller-first launcher that turns your PC into a console.

Steam, Epic, GOG, Ubisoft, Xbox, emulators, Minecraft and the folder of games you forgot about:<br />
Obsydyn finds them all, puts them on one screen made for the sofa, and starts them **directly**.

**[Download](https://github.com/B1progame/Obsydyn/releases)** &nbsp;·&nbsp; **[Wiki](docs/wiki/Home.md)** &nbsp;·&nbsp; **[Roadmap](docs/ROADMAP.md)** &nbsp;·&nbsp; **[What's new](docs/releases)**

</div>

<br />

<img src="docs/assets/shots/home.jpg" alt="The Home screen: your games in a row, the selected game filling the screen" width="100%" />

## What you get

<table>
<tr>
<td width="33%" valign="top">
<img src="docs/assets/icons/library.svg" width="52" alt="" /><br />
<b>Every launcher, one row</b><br />
<sub>Steam, Epic, GOG, Ubisoft, Xbox, Heroic, Legendary, Prism, ports, emulators, the Linux app menu, and any program you add.</sub>
</td>
<td width="33%" valign="top">
<img src="docs/assets/icons/play.svg" width="52" alt="" /><br />
<b>Straight into the game</b><br />
<sub>No store page in between. The launcher stays closed where the game allows it.</sub>
</td>
<td width="33%" valign="top">
<img src="docs/assets/icons/pad.svg" width="52" alt="" /><br />
<b>Made for a controller</b><br />
<sub>Xbox, DualSense with touchpad, motion and rumble, Switch Pro. Drifting sticks are ignored. Mouse and keyboard work too.</sub>
</td>
</tr>
<tr>
<td valign="top">
<img src="docs/assets/icons/trophy.svg" width="52" alt="" /><br />
<b>Trophies from everywhere</b><br />
<sub>Steam, Epic, Xbox, RetroAchievements, RPCS3 and Obsydyn's own, with a notice over the game when you earn one.</sub>
</td>
<td valign="top">
<img src="docs/assets/icons/users.svg" width="52" alt="" /><br />
<b>The whole family</b><br />
<sub>Profiles with PINs, guests, daily play time for children, and 120 drawn profile pictures.</sub>
</td>
<td valign="top">
<img src="docs/assets/icons/download.svg" width="52" alt="" /><br />
<b>Keeps your PC up to date</b><br />
<sub>Updates Obsydyn and the apps you play with, side by side, with a progress bar for each.</sub>
</td>
</tr>
<tr>
<td valign="top">
<img src="docs/assets/icons/gauge.svg" width="52" alt="" /><br />
<b>Upscaling that fits your PC</b><br />
<sub>DLSS on NVIDIA RTX, FSR on Linux, Lossless Scaling. Only what your hardware can use is offered.</sub>
</td>
<td valign="top">
<img src="docs/assets/icons/film.svg" width="52" alt="" /><br />
<b>A screen that lives</b><br />
<sub>Game art, slow drift, trailers or drawn scenes, with snow, petals or fireflies. Real weather on Home.</sub>
</td>
<td valign="top">
<img src="docs/assets/icons/globe.svg" width="52" alt="" /><br />
<b>Speaks your language</b><br />
<sub>English, Deutsch, Français, Español, Italiano, Português and Polski.</sub>
</td>
</tr>
</table>

## A closer look

<table>
<tr>
<td width="50%"><img src="docs/assets/shots/library.jpg" alt="Library with filters and the Play together row" /><br /><sub><b>Library.</b> Every game, filtered by store, sorted by what you played.</sub></td>
<td width="50%"><img src="docs/assets/shots/hub.jpg" alt="A game's hub with trailer, guides, captures and stats" /><br /><sub><b>Game hub.</b> Trailer, guides, your captures and your stats for one game.</sub></td>
</tr>
<tr>
<td><img src="docs/assets/shots/control.jpg" alt="The control center over a running game" /><br /><sub><b>Control center.</b> Press the Guide button during a game: sound, captures, power and more.</sub></td>
<td><img src="docs/assets/shots/who.jpg" alt="Who is playing: the profile picker" /><br /><sub><b>Who is playing?</b> Everyone gets their own games, time and look.</sub></td>
</tr>
<tr>
<td><img src="docs/assets/shots/settings.jpg" alt="Settings" /><br /><sub><b>Settings.</b> Everything reachable with the controller, nothing buried.</sub></td>
<td><img src="docs/assets/shots/pcsetup.jpg" alt="Set up this PC for the family" /><br /><sub><b>Set up this PC.</b> A family account that starts straight into Obsydyn.</sub></td>
</tr>
</table>

<img src="docs/assets/avatars.jpg" alt="A selection of the 120 drawn profile pictures" width="100%" />

## Install

<table>
<tr>
<td width="50%" valign="top">

**Windows 10 and 11**

1. Download `Obsydyn_<version>_x64-setup.exe` from [Releases](https://github.com/B1progame/Obsydyn/releases).
2. Run it. It installs for your account, without administrator rights.
3. SmartScreen may warn because the installer is not signed yet: **More info**, then **Run anyway**.

</td>
<td width="50%" valign="top">

**Bazzite and other Linux**

Each release has a **Flatpak**, an **AppImage**, a **.deb** and an **.rpm**. On Bazzite:

```sh
flatpak install --user Obsydyn_*_x86_64.flatpak
```

More in [Installing](docs/wiki/Installing.md#linux).

</td>
</tr>
</table>

Obsydyn updates itself (Settings, Updates). Turn on **Beta updates** to get pre-releases as well.

<details>
<summary><b>Build it yourself</b></summary>

<br />

You need Rust (stable), Node 20 or newer, and on Windows the WebView2 runtime (part of Windows 11).

```sh
cd app && npm install && npm run dev      # the interface in a browser, with sample data
cd app && npx tauri dev                   # the real app
cd app && npx tauri build                 # the installer, in target/release/bundle
cargo test --workspace                    # tests
```

More in [Building](docs/wiki/Building.md) and [Packaging and testing](docs/PACKAGING-AND-TESTING.md).

</details>

<details>
<summary><b>How it is built</b></summary>

<br />

```mermaid
flowchart LR
  ui["app/src<br/>Svelte 5 interface"] <--> native["app/src-tauri<br/>Tauri 2: launching, captures,<br/>controllers, updates"]
  native --> adapters["crates/obsydyn-adapters<br/>one adapter per launcher"]
  native --> core["crates/obsydyn-core<br/>profiles, settings, play time"]
  native -. optional .-> worker["telemetry/worker<br/>anonymous weekly report"]
```

| Folder | What it holds |
| --- | --- |
| `crates/obsydyn-core` | profiles, settings, play time (SQLite) |
| `crates/obsydyn-adapters` | one adapter per launcher: finds games and how to start them |
| `app/src-tauri` | the native app: windows, launching, screenshots, controllers, config files, updates |
| `app/src` | the interface, Svelte 5 |
| `feed` | the sentences Home shows; the app fetches new ones once a day |
| `anim`, `promo` | the startup animation and the promo film |

</details>

## Privacy

Obsydyn works offline and sends nothing about you. If you turn on anonymous reports (asked once), it
sends once a week which launchers were found and how many of their games can start. Nothing else.
Profile photos, PINs, play time and settings stay on your PC. Details in [Privacy](docs/wiki/Privacy.md).

## Support and license

Obsydyn is made by one person. If it makes your sofa better, a coffee helps keep it going: the
Support row in Settings, About links there once it is set up.

The code is **source-available**, not open source. You can read it, build it and run it for your
own use; sharing builds, selling, or reusing the code needs written permission. See
[LICENSE](LICENSE). Third-party parts keep their own licenses; game names and artwork belong to
their owners.

<div align="center">
<br />
<img src="app/src-tauri/icons/128x128@2x.png" width="56" alt="" />
<br />
<sub>Obsydyn · made for the sofa</sub>
</div>
