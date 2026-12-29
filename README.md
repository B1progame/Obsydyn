<div align="center">

<img src="docs/media/banner.webp" alt="Obsydyn: every game on one screen. A controller-first launcher for Windows and Bazzite, shown with the Home screen in a pane of glass." width="100%" />

<br />

**Steam, Epic, GOG, Ubisoft, Xbox, emulators, Minecraft and the folder of games you forgot about, on one screen made for the sofa.**

<br />

[![Release](https://img.shields.io/github/v/release/B1progame/Obsydyn?include_prereleases&style=flat-square&label=release&color=6f8dff&labelColor=000000)](https://github.com/B1progame/Obsydyn/releases)
[![License](https://img.shields.io/badge/license-source--available-8f9ac8?style=flat-square&labelColor=000000)](LICENSE)
[![Platforms](https://img.shields.io/badge/platforms-Windows%20%7C%20Linux%20%7C%20Bazzite-8f9ac8?style=flat-square&labelColor=000000)](#install)

[Website](https://b1progame.github.io/Obsydyn/) &nbsp;|&nbsp; [Download](https://b1progame.github.io/Obsydyn/download/) &nbsp;|&nbsp; [Setup guide](https://b1progame.github.io/Obsydyn/setup/) &nbsp;|&nbsp; [Features](docs/FEATURES.md) &nbsp;|&nbsp; [Roadmap](ROADMAP.md) &nbsp;|&nbsp; [Wiki](docs/wiki/Home.md)

<br />

<img src="docs/media/hero-loop.webp" alt="A recording of the Obsydyn Home screen: moving along the games row changes the full-screen art for each game, then the control center slides up over Home." width="100%" />

<sub>Recorded from the real Obsydyn app on Windows, not a mock-up. Game artwork belongs to its respective owners.</sub>

</div>

<br />

> [!NOTE]
> Obsydyn is in **beta**. It is built and tested on Windows. The Linux and Bazzite builds compile and pass the test suite in CI, but several parts have not run on real hardware yet. The list is under [What is tested](#what-is-tested).

## Why Obsydyn

You own games in five launchers. Each one wants a mouse, its own sign-in, and its own store page before the game starts. A console does it differently: you pick a tile and you play.

- **One row, every source.** Obsydyn reads your launchers and folders and shows one library. Nothing is imported or copied.
- **It starts the game, not a store page.** For each launcher it learns how the real game starts and runs that, so you skip the middle window wherever the game allows it.
- **Built for a controller first.** Every screen, the keyboard, the Store, Settings and the web apps work from a pad. Mouse and keyboard still work.
- **A house with more than one player.** Profiles with PINs, guests, children with daily time limits, their own saves and trophies.
- **Yours to read.** The source is public to read. Reports about you are off unless you turn them on.

## What it does

All pictures below are screenshots of the real app on Windows, with a real library.

<table>
<tr>
<td width="50%" valign="top">
<img src="docs/media/find-games.webp" alt="The Find games panel: 40 games found, counted per source with cover thumbnails" width="100%" /><br />
<b>Finds your games</b><br />
Steam, Epic, GOG, Amazon, Ubisoft, Xbox and Game Pass, Heroic, Lutris, Prism, emulators, PC ports and recomps, and any folder you point it at. <a href="docs/FEATURES.md#library-and-launching">More</a>
</td>
<td width="50%" valign="top">
<img src="docs/media/control-center.webp" alt="The control center over a game on Home: a bar of icons along the bottom and the Controllers panel above it" width="100%" /><br />
<b>A control center, like a console</b><br />
Press the Guide button anywhere, even over a running game: sound, downloads, network, controllers, performance, notes, power. <a href="docs/FEATURES.md#control-center">More</a>
</td>
</tr>
<tr>
<td valign="top">
<img src="docs/media/trophies.webp" alt="The trophy page of one game: level, gold, silver and bronze counts, progress and the list of trophies" width="100%" /><br />
<b>One trophy room</b><br />
Steam, Epic, GOG, Xbox, RetroAchievements, RPCS3, Minecraft advancements and Obsydyn's own, with a pop-up over the game when you earn one. <a href="docs/FEATURES.md#trophies">More</a>
</td>
<td valign="top">
<img src="docs/media/wrapped.webp" alt="Obsydyn Wrapped: the final card of the year with total hours, the five most played games and the trophy count" width="100%" /><br />
<b>Your year in games</b><br />
Obsydyn Wrapped is a short story of your year from your own play time and trophies. Keep the card as a picture or send it to your phone with a QR code.
</td>
</tr>
<tr>
<td valign="top">
<img src="docs/media/library.webp" alt="The library: filter chips by source and a Play together row of games" width="100%" /><br />
<b>One library, and everyone gets a profile</b><br />
Filters by source, rules and a row of games to play together. Each profile has its own games row, look, saves and trophies. PINs, guests, children's daily time and bedtime. <a href="docs/FEATURES.md#profiles-and-family">More</a>
</td>
<td valign="top">
<img src="docs/media/store.webp" alt="The Store: a featured deal and a Free now row with filters for Epic, Steam and other stores" width="100%" /><br />
<b>A store that finds the price</b><br />
Sales, free games and new releases, a wishlist per profile, and a Where to buy list that compares about 35 shops. Buying still happens in the shop itself. <a href="docs/FEATURES.md">More</a>
</td>
</tr>
<tr>
<td valign="top">
<img src="docs/media/settings.webp" alt="Settings, Controllers: test buttons, phone as a controller, button style, automatic button style, overlay and vibration" width="100%" /><br />
<b>Every controller, set up your way</b><br />
Test every button, use your phone as a controller, pick PlayStation, Xbox or Nintendo prompts and remap buttons for everything or one game. <a href="docs/FEATURES.md#controllers">More</a>
</td>
<td valign="top">
<img src="docs/media/appearance.webp" alt="Settings, Appearance: seven themes from Obsidian to Aurora, follow the seasons, wallpaper and game background" width="100%" /><br />
<b>Seven looks</b><br />
Obsidian, Winter, Autumn, Spring, Summer, Neon and Aurora, or let it follow the seasons. Game backgrounds can play slow motion or trailers, muted. <a href="docs/FEATURES.md#look-and-sound">More</a>
</td>
</tr>
</table>

Also in the box: a download queue, a phone that works as a controller (scan a QR code), a built-in browser with ad blocking for web apps, and seven languages. The whole list is in [docs/FEATURES.md](docs/FEATURES.md).

## Apple Home

<img src="docs/media/apple-home.webp" alt="Settings, Apple Home: the setup page, switched off, explaining that Obsydyn shows up as a bridge with one switch per game" width="100%" />

**New, in beta.** Obsydyn can appear in the Apple Home app as a bridge with one switch per game, so Siri, a scene or an automation can start a game. It is off by default and only works on your home network. It was tested with a simulated controller, not yet with real Apple devices. See the [Apple Home guide](docs/apple-home.md).

## How games are found

```mermaid
flowchart LR
  subgraph sources [Where Obsydyn looks]
    A[Steam, Epic, GOG, Amazon, Ubisoft, Xbox]
    B[Heroic, Lutris, Prism, Linux app menu]
    C[Emulators and PC ports]
    D[Folders you add]
  end
  sources --> E[One adapter per source<br/>name, art, how it starts]
  E --> F[(Your library<br/>local only)]
  F --> G[Home, Library, Search]
  G --> H{Play}
  H -->|knows the real game| I[Starts the game directly]
  H -->|new launcher| J[Learns the start once,<br/>then remembers it]
```

Each adapter lives in [`crates/obsydyn-adapters`](crates/obsydyn-adapters) and can be tested without a real PC. Obsydyn never reads or touches cracked games or their achievement files.

## Install

> [!IMPORTANT]
> These are beta releases. Obsydyn updates itself from Settings, Updates; turn on **Beta updates** to receive pre-releases.

### Windows 10 and 11

1. Download `Obsydyn_<version>_x64-setup.exe` from [Releases](https://github.com/B1progame/Obsydyn/releases).
2. Run it. It installs for your account and needs no administrator rights.
3. The installer is not code-signed yet, so SmartScreen may warn: choose **More info**, then **Run anyway**.

### Linux and Bazzite

**Flatpak, one line** (recommended on Bazzite and any distribution with Flatpak):

```sh
flatpak install --user https://b1progame.github.io/Obsydyn/obsydyn.flatpakref
```

The repo is signed and updates arrive through `flatpak update`. Updating through this repository is new in the beta and has not been proven on a real Bazzite PC yet. Details: [docs/flatpak-repo.md](docs/flatpak-repo.md).

Every release also carries these files:

| File | Best for |
| --- | --- |
| `Obsydyn_<version>_x86_64.flatpak` | offline install of the same Flatpak: `flatpak install --user <file>` (no update source until Obsydyn 28.1 or newer adds it) |
| `Obsydyn_<version>_amd64.AppImage` | any distribution, no install: make it executable and run it |
| `Obsydyn_<version>_amd64.deb` | Debian, Ubuntu, Mint, Pop!_OS |
| `Obsydyn-<version>-1.x86_64.rpm` | Fedora and other rpm systems |

<details>
<summary><b>Bazzite notes</b></summary>

<br />

- Bazzite is image-based, so use the Flatpak or the AppImage, not the rpm.
- Obsydyn starts games on the host through `flatpak-spawn --host`, so the Flatpak asks for host access. That is how a launcher can see your other launchers.
- `packaging/install-bazzite.sh` installs the AppImage to `~/Applications`, adds a menu entry and opens it.
- The Settings, Startup page can set up a family account that signs in by itself and opens Obsydyn. This set-up is written but has not been proven on a real Bazzite PC yet.

</details>

More: [wiki, Installing](docs/wiki/Installing.md).

## Controllers and button style

Xbox pads, DualSense, DualSense Edge, DualShock 4, Switch Pro and most XInput pads work, over USB or Bluetooth. Drifting sticks are measured and ignored.

| Xbox | PlayStation | Does |
| :---: | :---: | --- |
| A | Cross | choose |
| B | Circle | back |
| Y | Triangle | options for the selected item |
| X | Square | the screen's extra action |
| View / Menu | Create / Options | search, menus |
| Guide | PS | Home, or the control center during a game |
| LB / RB | L1 / R1 | switch tabs |

Button style: pick PlayStation, Xbox or Nintendo prompts in Settings, Controllers. For games that offer a safe setting, Obsydyn switches it before launch, keeps a backup and has a **Restore all**. Games with anti-cheat or online play are never touched. A phone works as a pad or a remote with a keyboard: scan the QR code on Home.

More: [wiki, Controllers](docs/wiki/Controllers.md).

## What is tested

Honest status of the current beta:

| Area | State |
| --- | --- |
| Rust core and adapters, interface checks | over 400 automated tests, run on Linux and Windows in CI |
| Windows 10 and 11, normal use | the main development platform |
| Linux and Bazzite | builds and packages in CI; **not yet verified on a real Bazzite PC**, including the boot-into-Obsydyn session |
| Remapping buttons inside games | **not tested on real hardware** (needs the free ViGEmBus driver on Windows) |
| PlayStation controller over Bluetooth | after using Obsydyn a game may not see it: switch it off (hold PS for about 10 seconds) and on again, or use the cable. A fix is being worked on |
| DualSense extras: light bar, mute button, touchpad as mouse | **not tested on real hardware** |
| The experimental button overlay on running games | **not tested on real games**; off by default |
| Wi-Fi and Bluetooth inside Obsydyn on Linux | **not tested on real hardware** |
| Parental limits | enforced in the interface only; hardening is on the [roadmap](ROADMAP.md) |

If something fails on your hardware, the [bug report form](https://github.com/B1progame/Obsydyn/issues/new?template=bug_report.yml) asks for the few facts needed to fix it.

## Languages

English, Deutsch, Français, Español, Italiano, Português and Polski. The system language is suggested at first start and you can change it any time. Translations are plain JSON files in [`app/src/lang`](app/src/lang); see [CONTRIBUTING.md](CONTRIBUTING.md#translate-obsydyn) to add or fix one.

## Privacy

Obsydyn works offline and sends nothing about you by default. Profile photos, PINs, play time and settings stay on your PC. If you turn on anonymous reports, it sends once a week which launchers were found and how many of their games can start, and nothing else; Settings, About shows the exact report first. The full list of network calls is in [wiki, Privacy](docs/wiki/Privacy.md).

## Build from source

You need Rust (stable), Node 20 or newer, and on Windows the WebView2 runtime. On Linux you also need the Tauri 2 dependencies (`webkit2gtk-4.1`, `libayatana-appindicator`, `librsvg`).

```sh
cd app
npm install
npm run dev          # the interface in a browser, with sample data
npx tauri dev        # the real app
npx tauri build      # installer or packages in target/release/bundle

cargo test --workspace    # Rust tests
npx svelte-check          # interface checks, run inside app/
```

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
| `crates/obsydyn-adapters` | finds games and how to start them, per launcher |
| `app/src-tauri` | the native app: windows, launching, captures, controllers, updates |
| `app/src` | the interface in Svelte 5, and `lang/` for translations |
| `packaging` | Flatpak manifest and the Bazzite install script |
| `feed` | the daily sentences Home shows |

More: [wiki, Building](docs/wiki/Building.md) and [Packaging and testing](docs/PACKAGING-AND-TESTING.md).

</details>

## Obsydyn Online: chat, calls and games

A website of your own for family and friends: end-to-end encrypted chats, photos and videos, calls and parties with camera and screen sharing, a parents' view, and four small games (Orbit, Flow, Wave, Redline). It runs in the browser, on iPhone and Android, inside Obsydyn, and as **Obsydyn Lite**, a small app without the launcher. There is no central server: one person sets one up on a free Cloudflare account and invites the others.

**You were invited?** Open the link, choose **Create account**, done. For the PC take the Obsydyn Lite installer from the [release](https://github.com/B1progame/Obsydyn/releases) and paste the link there.

**You want to run it?** You need a free Cloudflare account, [Node.js](https://nodejs.org) 22.19 or newer and about half an hour:

1. Download and unpack **Source code (zip)** from the [release](https://github.com/B1progame/Obsydyn/releases).
2. In `online/worker` run `npm ci`, then `npx wrangler login`.
3. In `online` run `node scripts/setup.mjs --lang en` and answer the questions. It ends with your address and a start code for the owner's account.
4. Create your account, then invite people under **Me, Administration, Invitations**.
5. Only if calls fail between two networks: add the relay with `node scripts/setup-turn.mjs --lang en`. Cloudflare wants a payment method for it; the first 1,000 GB a month are free.

Every step with pictures, costs, iPhone, Google sign-in, the relay and help with problems: **[set-up guide](docs/wiki/Online-Setup.md)** · **[Anleitung auf Deutsch](docs/wiki/Online-Einrichten.md)**

## Roadmap and ideas

Beta 28 brought the big part: accounts and the website, friends, chat and calls, Obsydyn Lite, speech typing and live landscapes. What each version contains is in the [release notes](docs/releases).

Everything below is an idea and can change.

**Later ideas**
- Shared controller profiles, game invites, HDR and VRR per game
- Price alerts, game news, couch co-op helper
- A smarter what-to-play-next, quick resume, voice search on TV

More detail is in [ROADMAP.md](ROADMAP.md) and [docs/IDEAS.md](docs/IDEAS.md). Release notes are in [docs/releases](docs/releases).

## Contributing

Bug reports with a log, translations and small fixes are the most useful. Read [CONTRIBUTING.md](CONTRIBUTING.md) first. Security problems go through [SECURITY.md](SECURITY.md), not public issues. Everyone taking part follows the [Code of Conduct](CODE_OF_CONDUCT.md).

## License

Obsydyn is **source-available**, not open source. You can read it, build it and run it for your own use, and host Obsydyn Online privately for your family and invited friends. Sharing builds, selling it or reusing the code needs written permission. See [LICENSE](LICENSE). Third-party parts keep their own licenses; game names and artwork belong to their owners.

<div align="center">
<br />
<sub>Obsydyn is made by one person, for the sofa.</sub>
</div>
