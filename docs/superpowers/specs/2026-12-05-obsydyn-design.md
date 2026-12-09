# Obsydyn: design

Name: **Obsydyn** (chosen by the user; one web search found no product with this name, which is not a legal clearance; it sits close to "Obsidian", the note app, and "Obsydian"). Earlier working names Vanta and Onyx were dropped (Onyx is an existing game launcher).
Date: 2026-12-05. Status: approved by the user on 2026-12-08 ("you can start"). Nothing is built.

Marking: items the user decided are plain. Items marked **(my call)** are proposals the user has not confirmed.

## Intent and why

A console-style game launcher for Bazzite (immutable Fedora, gaming-focused). The machine boots straight into it with no desktop. It is fullscreen, driven only by a controller, and looks, sounds and feels like a PS5 home screen without copying Sony's branding, fonts, icons or sounds. One library holds every game from every store and launcher, so the user never opens separate launchers.

Direct-boot lets a chosen game or Minecraft modpack start immediately with its saved settings, skipping the UI.

## Goals

1. **One unified library:** Steam (including non-Steam shortcuts), Epic, GOG and Amazon (via Heroic), Minecraft Java (via Prism Launcher, with Modrinth modpacks as individual entries), Minecraft Bedrock (via mcpelauncher), recomp ports (Zelda 64 Recompiled, Ship of Harkinian, 2Ship, Starship, the SM64 ports and similar), emulators (RetroArch, Dolphin, PCSX2, RPCS3, Cemu, DuckStation, PPSSPP and similar) with per-game settings, Lutris, native and Flatpak games. itch.io later.
2. **Controller-only operation**, including text entry, settings, Bluetooth pairing and error recovery.
3. **Boots into Obsydyn on Bazzite** as its own session.
4. **Direct-boot** into one chosen game or modpack with stored settings, returning to the launcher on exit.
5. **PS5-like presentation** (see Design).
6. **Sound**: UI sounds and background music (see Sound).
7. **Profiles**: multiple users on one machine (see Profiles).
8. **Artwork from SteamGridDB**, cached locally (see Artwork).

## Non-goals

- Not a new operating system or distro image. It is an app plus a session entry on Bazzite.
- No reimplementation of store protocols. Existing tools do the work through adapters.
- No macOS support. Windows is supported too (decided 2026-12-05), see Platforms.
- No piracy tooling. Emulators, recomp ports and Bedrock need the user's own files, dumps and account. The launcher guides setup but supplies no game data or keys.
- No Sony fonts, icons, sounds or logos.

## Anti-goals

- A launcher that needs a keyboard or mouse to recover from an error.
- A UI that is slow or janky under gamescope, even if the features work.
- A cluttered, emoji-filled or generic "gamer" look. The look is premium, restrained and uncrowded, with drawn icons.
- Failing silently: when a tool is missing, the user sees a clear controller-reachable message.

## Constraints

- Targets are Bazzite (Linux) and Windows. Bazzite ships first (decided 2026-12-05); Windows follows once the Bazzite version works. Immutable Bazzite base: install as a user-level or Flatpak app, with the session entry placed where Bazzite permits. The exact session mechanism must be verified on Bazzite.
- Development is on Windows. Core logic must be testable there with fake libraries. Real launching, gamescope and the boot session can only be verified on the user's Bazzite machine, so each backend milestone ships with short manual test steps.
- Backend is Rust (decided by the user).
- Releases follow the user's rule of shipping Rust releases only.
- SteamGridDB's own terms of use were not found online and are unverified. Read them before any public release.

## Approaches considered

1. **Rust backend service with a local API, plus a Tauri and Svelte UI. Chosen.** The backend does scanning, launching, supervision, direct-boot, input and profiles. The UI is a separate fullscreen client, so it can be replaced if it performs badly under gamescope. It gives the easiest route to a polished PS5-style look, animation and audio.
2. Qt/QML, fully native. Fast and proven on handhelds, but harder to make look premium, and animation costs more effort. Rejected.
3. Godot. Strong on animation, audio and controllers, but awkward for long lists and settings, and heavyweight for a launcher. Rejected.

Risk with the chosen approach: WebKitGTK can be slow under gamescope. Mitigation: an early spike on real hardware decides between Tauri's webview and a Chromium kiosk window.

## Design (look)

Modelled on the PS5 home screen structure, with an original identity (own icons, font, glass effects, obsidian palette).

- Tab strip at the top (Games, Library, Minecraft, Emulation), with clock, controller and profile indicators.
- Full-bleed hero art of the selected game with a dark gradient toward the bottom.
- Game logo, last played and total time, then a Play button and a menu button.
- Bottom row of tiles, with the selected tile larger. Colours shift to match the selected game's art.
- A game page with hero, logo, play, info cards and art picker.
- A quick menu opened by holding the Home button: return to Obsydyn, close game, sleep, volume, controller info.

## Artwork (SteamGridDB)

- Image types: heroes (backgrounds), logos (title art), grids (tile covers), icons (lists and menus).
- Matching by Steam app ID when available, otherwise by name search. Non-Steam entries (modpacks, recomp ports, emulated games) use name matching.
- Downloaded once, cached locally, so the home screen loads instantly and works offline.
- Fallbacks in order: art from the store (Steam, Heroic, Modrinth, Prism), then a generated dark-glass cover with the title.
- On a game's page, a button cycles through alternative heroes and covers with the controller. The choice is saved per game.
- API key: each user enters their own key in settings. No shared key is shipped. **(my call)**

## Sound

- **UI sounds:** hover and move, select, back, tab switch, game start, error, startup, notification. All tuned to one musical key, generated in code (no licensing issues, tiny files), soft attack, glassy tone. **(my call)**
- **Background music:** an ambient, slowly shifting layer in the same key that never repeats exactly. Its mood follows the selected game's colours. Fades out on game launch, ducks during previews. The user can add their own tracks, which replace the generated music.
- **Controls:** separate volumes for music and UI sounds, and an off switch. No UI sounds at all in direct-boot mode.
- **Mood:** calm (deep pads, soft bells) is the recommended default. **(my call; the user has not chosen between calm, techy and cinematic)**

### Sound update (2026-12-05, after mockup v5)

- The user disliked the random-pitch glass sounds for moving and selecting. UI sounds are now **sound packs** (Soft default, Glass, Wood, Pop, Classic). Every pack uses one fixed pitch for scrolling. The pack is a setting.
- Background music is a seeded composer (slow chords in F major, soft electric-piano melody, low bass, rare bells) with warm reverb. Game themes use the same composer with another key and style. It is measured offline in the mockup (level, clipping, brightness, pitch classes). It was not listened to by the builder, so taste feedback from the user is the final check.
- Option "play game music while browsing". The real app should use the game's own soundtrack files when it finds them. Where they come from is still open.

- **Later option (user offer):** the user has music AI models in WSL that can generate the real background music. Plan: generate tracks offline, ship them as audio files, keep the code composer as fallback. Check each model's license and output terms before a public release.

## Appearance (themes, wallpapers, per profile)

- Each profile has its own look: theme, wallpaper, accent colour (game colours, theme colour or a fixed swatch), glass style (clear, frosted, tinted), floating particles, seasonal decorations on or off.
- Themes: Obsidian (default), Winter (snow caps on the tab bar, the right icon capsule and the hint bar, icicles, falling snow, frost edge), Autumn (leaves), Spring (blossoms and petals), Summer (fireflies), Neon (glow outlines), Aurora (stars).
- "Follow the seasons" picks winter, spring, summer or autumn by the date. Ben has it on in the mockup.
- Wallpapers for home, settings and the profile screen: Obsidian, Aurora, Frostline, Dunes, Sakura, Liquid, Galaxy, Summit, Tide, Glade, Night city, Ember, Nebula. A theme brings its own wallpaper unless one is picked. All are drawn in code in the mockup. The real app can ship drawn or licensed images, and can let users add their own. Open: whether users may add image files.

## Search

- Full-screen glass overlay. Controller on-screen keyboard (X deletes, Y clears), physical keyboard works too.
- Fuzzy matching on title, source, subtitle, loader and system, with highlighted matches. Results are grouped into games and settings. Filter chips: All, Steam, Heroic, Minecraft, Emulation, Ports. With no text it shows recent games and suggestions.

## Controllers

- Supported through SDL: DualSense, DualShock 4, Xbox, Switch Pro, 8BitDo and similar.
- DualSense extras, optional: lightbar colour matching the selected game, small haptic taps on focus and select.
- Button glyphs adapt to the controller in the user's hands, using Obsydyn's own drawn symbols.
- The first controller pressed at boot becomes the active one. Hot-plug supported.
- Bluetooth pairing and connecting inside the UI, no terminal. Controller wake from sleep where the hardware allows.
- Confirm and back buttons are swappable (PlayStation versus Xbox layout).
- On-screen keyboard for search, logins and addresses.
- Holding Home opens the quick menu.
- Per-game controller mapping applied at launch, for emulators and games that need it.

## Profiles

- A "Who's playing?" screen at boot, like a console.
- Each profile has: avatar and name, recent games, hidden and favourite games, playtime, art choices, a Minecraft account, and linked store logins where the tool allows it.
- **(my call)** The game library is shared by default. Each profile has its own favourites, hidden games and playtime. A per-profile private library can be added later.
- Store accounts are the hard part. Heroic supports one account per store, so switching means swapping its config per profile. Steam supports several accounts but switching restarts Steam. Prism holds several Microsoft accounts natively. mcpelauncher has a single account. Each of these must be tested on Bazzite before it is promised.
- Order: profiles with shared library first; per-profile store logins second; simultaneous multiple accounts of the same store later, if at all.
- Decided by the user: "multiple account support" means both Obsydyn profiles and multiple store accounts, in the order above.

## Architecture

- `obsydyn-core` (Rust library): game model, library database (SQLite), launch configuration, per-game settings, profiles.
- Source adapters, one per provider, behind a common trait: scan, list, launch, detect-missing. Steam, Heroic, Prism, mcpelauncher, emulators, recomp ports, Lutris, Flatpak.
- `obsydynd` (background service): owns the library, runs launches, supervises processes, handles direct-boot and return-to-launcher, artwork cache, and exposes a local API (Unix socket).
- Input layer (SDL gamepad): one navigation model shared with the UI.
- `obsydyn-ui` (Tauri and Svelte): the fullscreen client. Built after the backend.
- Session: a Bazzite session entry that starts gamescope with `obsydynd` and the UI, plus a direct-boot mode that skips the UI.

## Build order

1. Core model, database and adapter trait, tested with fake libraries.
2. Profiles and per-profile settings.
3. Adapters one at a time: Steam, Heroic, Prism and Modrinth, mcpelauncher, emulators, recomp ports.
4. Launch and process supervision, plus play-time tracking.
5. SteamGridDB artwork client and cache.
6. Direct-boot with per-game settings.
7. Controller input layer.
8. Bazzite install and session entry, with manual test steps.
9. UI, starting with a hardware spike to confirm performance. Sound is built together with the UI.

## Ideas for later

- Trailer or video preview on the hero when a game stays selected for a few seconds.
- Collections and smart shelves ("Minecraft modpacks", "Short games", "Couch co-op").
- Play-time stats and a yearly recap screen.
- Achievements and trophies pulled from Steam, Heroic and RetroAchievements, shown in one place.
- Save-file backup and sync between machines, including Minecraft worlds and emulator saves.
- Remote control from a phone browser (type text, add games, queue downloads).
- Game-update indicators and a download queue across all launchers.
- Per-game performance profiles (frame cap, power mode, upscaling) applied at launch.
- Controller-only theme and wallpaper store, including a time-of-day background.
- Party mode: quickly pick a game for several players from a shortlist.
- Parental limits per profile: play-time caps and age filters.
- Handheld mode: battery, brightness and TDP controls in the quick menu.
- Streaming client tab (Moonlight, Steam Link) for games on other machines.
- Cloud-style "continue where you left off" that resumes the last game and state on boot.
- itch.io, Ryujinx-successor and other emulator adapters as plugins, so new sources can be added without changing the core.

## More sources and snow (2026-12-05, user request)

- **Lunar Client** is added as a Minecraft Java launcher entry next to Prism. Obsydyn starts it and signs in through the Microsoft account. How Lunar handles accounts and command-line launch must be verified on Bazzite.
- **Recomp ports** now include Starship (Star Fox 64), 2 Ship 2 Harkinian (Majora's Mask), Super Mario 64 PC and Spaghetti Kart (Mario Kart 64), besides Zelda 64: Recompiled and Ship of Harkinian. Each port needs the user's own game file. All are listed in the mockup as examples; the real adapter detects installed ports.
- **Leaves and petals** use the same physics as snow (Autumn and Spring themes). The static snow caps on the bars were replaced by real piles.
- **Snow physics (Winter theme):** flakes react to the mouse, land on the floor and on top of the bars, pile up, and can be swept away and fall again. Mouse only; with a controller the snow just falls and piles up.

## Home, library, modpacks, controllers (2026-12-05, user answers)

- **Home page:** continue playing, news and updates, achievements and stats, downloads and system status (all four, as in the mockup).
- **Library:** smart shelves (Recently played, Minecraft modpacks, Short games, Couch co-op and similar) plus the user's own collections.
- **Modpacks:** browse and install Modrinth packs inside Obsydyn (creates a Prism instance), mod update checks with a one-button update, and per-pack RAM and Java settings. World backup before launch was not chosen.
- **Controllers:** a test and remap screen (live buttons and sticks, dead zones, per-game mapping).
- **Backend consequence:** the Modrinth part needs the Modrinth API plus Prism instance creation, which must be verified on Bazzite. News needs outside sources whose terms are not checked yet.

## Top row (2026-12-05, user request)

- The top row shows the latest played games, newest first. Default 9 games, changeable from 1 to 20 in Settings, Appearance, Top row.
- Playing a game moves it to the front and pushes the others one place right. The oldest drops off the row.
- In a game's options menu: move left, move right, and "never show in the top row" (and back). A Settings button restores all excluded games.
- A game opened from the library or search that is not in the row is shown at the front for that visit.
- The order is stored per machine in the mockup. Whether it should be per profile is open; recent games per profile fits the profile design.

## Platforms: Linux and Windows (2026-12-05, user request)

- Obsydyn runs on Bazzite and on Windows. The Rust core stays platform-neutral. Everything that differs sits behind small per-OS traits: paths and data folders, launching and process supervision, system settings, session or autostart, and power.
- **Same on both:** the UI (Tauri and Svelte), the game model, profiles, themes, sounds, search, SQLite, SteamGridDB, SDL controller input. Steam, Heroic, Prism, Lunar Client, emulators and recomp ports exist on both.
- **Linux only:** gamescope session, NetworkManager and BlueZ over D-Bus, PipeWire, rpm-ostree and Flatpak updates, mcpelauncher for Bedrock.
- **Windows only:** autostart or shell replacement instead of a gamescope session, Windows APIs for Wi-Fi, Bluetooth, display, audio and power, and the official Minecraft Bedrock launcher instead of mcpelauncher. Needs checking: Windows 11 Home cannot replace the shell the easy way, so a fullscreen app started at login is the safe start.
- **Consequence:** development is easier, because core and UI can be tested on the Windows dev machine. Real Bazzite behaviour still needs the Bazzite machine.
- Open: whether the mockup-to-real UI must handle Windows-specific things such as the taskbar, game overlays and anti-cheat launchers.

## Sounds by season and time of day (2026-12-05, user request, written down only)

- Different sound themes for the seasons (winter, spring, summer, autumn) and for the time of day you play (morning, day, evening, night). The music and the interface sound packs follow the season theme and the clock, with a setting to turn each off or pin one.
- Not designed yet. Built last, see the roadmap. The music AI models in WSL can produce the tracks.

## Media tab (2026-12-05, user request)

- A fifth tab, Media, like the PS5: streaming and music apps as big tiles (video, music, and "add an app" for any web address). Each opens as a web app in a fullscreen kiosk window with controller support; the PS button returns to Obsydyn.
- Tiles in the mockup are drawn with initials, not brand logos. Real logos need a licence check before shipping.
- Which apps are on by default, and Plex/Jellyfin server setup, are open. Streaming sites may need a DRM-capable browser (to verify on Bazzite).
- **Control center (user confirmed):** the PS-button bar at the bottom, like the PS5. Ten icons: Notifications, Downloads, Music, Sound, Network, Bluetooth, Controller, Performance (FPS counter, upscaling), Profile, Power. Each opens a small panel above the bar. Sound, Network and Bluetooth drive the real PC settings later.
- **How the PS5 does it (from Sony's support pages, checked 2026-12-06):** the PS button opens the bar over whatever is on screen, game or menu. A top section holds cards for the running game (trophies, challenges). The icons include Game Base, Switcher, Notifications, Music, Sound, Mic, Accessories, Profile and Power. Options on a highlighted icon lets you move or hide it, hidden ones sit in a Hidden Controls area, and some cannot be hidden. Accessibility and Network are hidden by default.
- **Obsydyn copy:** an overlay that keeps the screen visible, a Switcher (recent games), Accessibility hidden by default, press O or Y on an icon to move or hide it, Sound, Profile and Power cannot be hidden. Game cards for a running game and a Mic card are not built yet. Game Base (friends) has no equivalent yet.

## Direct launching, accounts, guests and saves (2026-12-06, user request, PROPOSAL, answers pending)

**Direct launching.** Obsydyn starts the game itself and does not open another launcher window. Exceptions are allowed per source, chosen by the user: Minecraft Java (Prism or Lunar for Modrinth packs) and Minecraft Bedrock (mcpelauncher) keep their launcher. Everything else (recomp ports, Epic games, emulators) starts directly.
- *Recomp ports:* RecompLauncher is a catalogue and installer. It downloads each port's release and applies shared settings, and the games are separate executables (to verify on the user's install). Obsydyn should find those executables and run them directly, not use RecompLauncher to start them. Each port needs its own list of where it keeps saves and settings.
- *Epic games:* Heroic does not support more than one Epic account and ignores per-account config folder variables (Heroic GitHub discussion 3638). Legendary, the tool underneath, can be run by itself. Proposal: Obsydyn runs Legendary directly with a separate config folder per Obsydyn profile, so each profile has its own Epic login. Needs testing on Bazzite.

**Who is playing.** Every Obsydyn profile is one of: a full profile (own look, favourites, play time, saves, store logins) or a guest. Guests are created in a few seconds (name, avatar), have no store logins, and can be temporary (deleted when the session ends) or kept. A game session has a host profile (whose Epic or Steam login starts the game) and extra local players mapped to controllers.
- *PlayStation reference:* console guests are offline-only in Rocket League. Fortnite does not support guests at all and wants a linked Epic account for player two (Epic help pages). So split-screen with a guest works only for games whose local multiplayer needs no second login. Obsydyn should show which games support guests, not promise it for all.

**Saves.** Saves and game state are per profile. Shaders and caches are shared on the machine. For ports that keep saves in one fixed folder, Obsydyn swaps in the profile's save folder before launch and back after (to verify per port, and with backups).

**Control bar additions.** A Close game control (ask first, then end the process cleanly), and a Desktop mode switch (close the game and Obsydyn, return to the KDE desktop session). Both live in the control bar and the game menu.

**Bazzite users and boot.** Bazzite has OS users, which are not the same thing as Obsydyn profiles. Autologin is a single user plus a session, set in an SDDM config file under `/etc/sddm.conf.d/`, and the exact file differs between image versions (Bazzite issues and forum threads, unverified). Proposal: one shared OS user for the family that autologins into the Obsydyn gamescope session, and Obsydyn asks "who is playing". The owner's own OS user stays for the desktop. This must be verified on the user's machine.

**Decided by the user (2026-12-06):**
- Bazzite: the Family OS user autologins into Obsydyn, Obsydyn asks who is playing, the Benji OS user stays for the desktop.
- Epic: Legendary run directly with one config folder per profile (to verify on Bazzite).
- Guests that need a second login (like Fortnite): show a clear note and offer a sign-in. Games are marked as guest-friendly or not.
- Saves and settings are per profile, shaders and caches shared.
- Steam: each profile links its own Steam account, Obsydyn switches the signed-in account before launching (restart cost to verify).
- Guests are temporary with a Keep button.
- Family controls wanted: PIN for protected profiles, daily play time limit, hide games per profile by age. Details later.
- Controllers: join the PS5 way. On the PS5, pressing the PS button on a controller lets you pick a user for it (Sony support page on second controllers). Obsydyn copies that: press the button on a controller, pick a profile or guest.
- Close game: ask first, request a clean quit, offer Force close after about 10 seconds.
- Desktop mode: ask, then switch to the KDE desktop for the same OS user, with a Return to Obsydyn shortcut.
- Look, sound, top row and favourites are all per profile. Wi-Fi, display and controller pairings stay machine-wide.
- Port detection: auto-scan known folders plus user-added folders. The real RecompLauncher install location still has to be checked on Bazzite.
- Disk: games and per-profile saves live in the Family user's home folder.
- Save swaps: a dated backup before every swap, last 5 per game.
- **Game sharing (replaces the earlier locked-game idea, user's change):** like the PS5's Console Sharing, where one account buys a game and everyone on the console can play it (Sony support page). In Obsydyn every installed game is playable by every profile. It is a setting with three values, Always allow, Ask the owner, Block, set per owner account (default for their games) and overridable per game. Default is Always allow. Each player still gets their own saves. Caveat to verify: a shared Epic or Steam game runs under the owner's store login, so online play, achievements and store playtime may be recorded on the owner's account. Obsydyn should tell the player this once.
- RecompLauncher: the user keeps installing with it. Obsydyn detects the installed ports and launches them directly (launch-only).
- Approval for 'Ask the owner': PIN on the TV, phone approval once the phone remote exists.
- Expired Steam or Epic login: Obsydyn shows its own sign-in card before launching, code or QR logins finish on the phone.
- First start: a guided, controller-driven setup wizard (profiles, store logins per profile, folder scan, look).
- Switching profile while a game runs: a setting with Allow and Block. My reading of the user's answer ("like I already said", the setting should be changeable, always allow and block). Default Block (confirmed by the user), with a warning shown when Allow is chosen that saves and logins can be affected.
- Play time: every player in a shared session gets the time.
- Time limit: all modes are offered per profile, Warn only, Warn then ask the game to quit, and Hard stop. Default is a 5 minute warning, then a clean quit. A parent PIN can add time.
- Guest-friendly marks: a curated list ships with Obsydyn and the user can edit it per game.

**Open questions are in the discussion file and in chat.**

## Updating Obsydyn (2026-12-06, user request)

- **Bazzite:** Obsydyn ships as a Flatpak. The Update card checks for a new version and runs the Flatpak update; rollback comes from Flatpak. **Windows:** Obsydyn's own updater downloads a signed release, checks it, installs it and can roll back. Two update paths, as the user chose.
- **When:** the user is asked first (card in Settings, System, a note in the control center Notifications, and a toast at the top). The user also wanted nightly install when the PC is on, so there is a setting, on by default in the mockup, that installs at night when no game is running. Never during a game.
- **Channel:** Stable only at first. Beta can come after the public release.
- **One Updates page** lists Obsydyn, the Bazzite system update (Bazzite does the install), recomp ports (Obsydyn only points to RecompLauncher) and Modrinth mod updates.
- Open: signing keys and the release host, and whether the nightly install should stay on by default.

## Store, Media installer, capture and emulation (2026-12-06, user request)

- **Store (changes the earlier launch-only rule, later stage):** a Store screen under Games to browse and search Steam, Epic and GOG. Install is handed to the store's own tool (steam://install links, Legendary, GOG tooling), progress shows in Downloads. Obsydyn does not download game files itself. To verify per store which install links work without the store's window.
- **Media apps:** each tile is marked native or web app. Native app where one exists (Spotify, Plex, Jellyfin, Kodi, usually from Flathub), web app where not (Netflix, Disney+, Prime Video, YouTube, Twitch have no official Linux app as far as known, unverified). A Media installer installs from a curated list with one press. Web apps need a browser with the Widevine copy-protection component, to verify on Bazzite.
- **Capture on achievements:** a toast, an automatic screenshot, and optionally a short clip from a rolling 15 to 30 second buffer. Clips are a setting because they cost GPU and disk. Needs a capture method that works under gamescope, to verify.
- **Store look and prices:** big featured banner plus shelves like the PS Store. Prices, discounts and wishlist across all stores, Steam, Epic, GOG and others (the user wants more than Steam, maybe Xbox). Buying: both the phone route (QR code) and the store's own checkout window are offered, as chosen. A PIN or the owner's approval should guard buying on protected profiles (to confirm).
- **Captures:** a Captures gallery per profile, later sharing to the phone.
- **Xbox (research, 2026-12-06):** Xbox One and Series games have no Linux route except Xbox Cloud Gaming in a browser, as a Media-style web app (unverified). The original Xbox has the xemu emulator, which runs on Linux (xemu.app). Xbox 360 has Xenia, but Linux support is experimental or through Proton only, and sources disagree. Xbox PC store games work only if they run on Windows, so on Bazzite they are out for now. Compatibility numbers in sources conflict, treat as unverified.
- **Xodus (user's link, 2026-12-06, read via a fetch, unverified by me):** an open-source, community project (xodus-gaming on GitHub, GPL-3.0, not affiliated with Microsoft) that tries to run Xbox PC and Game Pass games on Linux. Its README says it can log in, download packages and get licences, but it has no releases, still calls itself scattered, and lists Minecraft Bedrock as "soon". Treat it as a later, optional adapter to watch, not something to build on yet.
- **Achievements:** one combined page per profile (Steam, Epic, GOG, emulators), Epic and GOG are harder than Steam, to verify.
- **Game updates:** shown in the Updates page, installed on command or at night, downloading done by Steam and Legendary.
- **Compatibility badges:** ProtonDB and Steam Deck verified data on Store games, terms of use to check.
- **Xbox on the roadmap:** only Xodus later, as a watched adapter. No cloud, xemu or Xenia work yet.
- **Controller loss:** a low-battery toast first, then pause the game and show a reconnect card if it drops.
- **Sleep and wake:** both behaviours are offered in Settings, Resume where you left, or Return to Home on wake. Default: resume.
- **Phone:** remote and controller via pairing code, later (stage 7).
- **First-day Home:** setup tips and the Store banner.
- **Game page:** news, patch notes and DLC where the store provides them (Steam has a public news feed, others to check).
- **Languages:** English and German from the start, more later. All text goes through a translation system from day one.
- **Accessibility:** larger text, high contrast, reduced motion, remap every button, and screen reader or read-aloud. The user suggested the VoiceStudio tool in WSL for read-aloud (offline generated voices, licences to check, and it must work on Bazzite without WSL, so a lighter built-in speech engine is the fallback).
- **Play together:** a Home shelf of local multiplayer and split-screen games using the guest-friendly marks.
- **Friends:** later, Steam friends first, shown as a Game Base-style card in the control center. Other stores are not planned.
- **Backups:** local backups per profile on a schedule, plus a daily copy to a folder or second drive the user picks. No cloud sync.
- **Offline:** installed games, library, saves and settings work offline with an Offline badge. Store, news, updates and artwork downloads wait. Some store games need an online login, and Obsydyn says so.
- **Launch screen:** game art, a short step line and a Cancel button, until the game window appears.
- **Crashes:** return to Obsydyn with a card (Retry, View log), logs are saved.
- **Tabs (user, 2026-12-06):** Minecraft and Modrinth become two separate tabs. Minecraft holds instances, worlds and the Lunar and Bedrock entries. Modrinth is its own tab to browse, install and update packs and mods. Other-game mods are out of scope, but every game page type can differ.
- **Game pages:** each game can have its own page layout. Normal games use the standard page, special games (Minecraft, recomp ports, emulators) get custom page types with their own sections, such as instances, save states or ports settings. Not a hand-designed page for every single game.
- **Test hardware:** the user's Bazzite desktop PC. GPU is AMD (confirmed). First capture, upscaling (FSR, gamescope) and driver steps target AMD on Mesa. Exact model not needed yet.
- **AMD frame generation:** only options Linux supports are offered, clearly labelled. FSR upscaling through gamescope and Proton is the dependable part. Frame generation shows only where the game and driver can do it.
- **Display:** resolution, refresh rate and HDR in Settings and the control center, with a 15 second confirm and automatic revert. HDR is a per-display setting, off by default, with a test image (to verify on the user's AMD setup).
- **Stats:** simple GPU, CPU, RAM and temperature in the Performance panel, also available in the optional FPS overlay.
- **Default Steam account (user's idea, 2026-12-06):** Settings has a "default account" per store. A profile with no account of its own uses it, like the PS5. It can be any account. A dedicated family Steam account is optional; recommended with Steam Families so it can play the family's shared games without touching the owner's achievements and friends. Facts from search results: up to 6 members, one player per copy at a time, leaving a family blocks joining another for a year, some games are excluded. Open: all profiles on the default account share Steam Cloud saves and achievements, which can fight with Obsydyn's per-profile save swap. Obsydyn must handle Steam Cloud per game, to verify.
- **One Steam account for everyone (user's question, 2026-12-06, proposal, awaiting confirmation):** one shared Steam account stays signed in, installs and updates games and starts them; Obsydyn keeps saves and settings per profile by swapping the save folders, with Steam Cloud turned off for those games and backups before each swap. Personal Steam accounts become optional, only for people who want their own achievements and friends. Limits: achievements, Steam play time and online name belong to the shared account. Games that are DRM-free (many GOG titles, some Steam titles) can be started directly without Steam. Games with Steam DRM need Steam running and an account that owns them. Obsydyn will not bypass or emulate Steam's protection.
- **Achievement sources (research, 2026-12-06, proposal):** no ready-made Rust library found. Achievement Watcher Next (Shirowwww, LGPL-3.0, Electron, Linux AppImage in beta) and Unified Achievement Manager (MIT, Electron, Windows) are the closest apps. Proposal: Obsydyn builds its own small achievement module in Rust on official sources (Steam, RetroAchievements, GOG, Epic where possible) and uses those projects only as reference. Reading cracked-game or Steam-emulator files is not included. A combined list does not remove Steam's once-per-account limit.
- **Achievement decision (user, "my own but as an option"):** Obsydyn's own achievement module is the built-in choice. Achievement Watcher Next can be connected as an optional extra that the user installs separately (off by default; no code copied, and Obsydyn does not set up its emulator or cracked-file tracking). My reading of the answer, to be confirmed. Whether it offers a way to read its data is to verify.
- **Emulation:** the user provides the game files (ROMs and BIOS), Obsydyn does not obtain them. The user said the hard part is getting the games themselves, not recomp ports, and that this is not something Obsydyn should do. Obsydyn scans folders, matches systems to emulators and launches directly. How emulators get installed is still open.

## FPS counter and upscaling (2026-12-05, user request)

- **FPS counter:** optional, off by default. One global setting plus a per-game override. Shows FPS, frame time and optionally GPU/CPU load and temperature.
- **Upscaling and frame generation:** chosen in the per-game settings, with a machine-wide default. Obsydyn does not implement the techniques itself. It sets the right launch options and environment for whichever tool the game and hardware support, and only offers options that are available on the current machine.
- **Linux (all to verify on Bazzite):** FSR through gamescope (upscale and sharpness settings) or Proton's own FSR option, Nvidia DLSS through Proton's NVAPI switches, FPS counter through MangoHud or gamescope's overlay, frame cap and refresh rate through gamescope.
- **Windows (all to verify):** DLSS and FSR are in-game or driver features, so Obsydyn can only show whether the game and GPU support them and point to the setting. Lossless Scaling (a separate paid Steam app) can be started alongside a game with a stored profile. FPS counter through an external overlay such as RTSS or MangoHud-like tooling, or Obsydyn's own overlay.
- **Hardware rules:** DLSS only on Nvidia RTX, FSR on any GPU, AMD frame generation only on supported AMD cards, Lossless Scaling on Windows. Unsupported options are greyed out with a short reason.
- Open: whether Obsydyn bundles any of these tools or only detects them (leaning detect-only), and licensing of Lossless Scaling integration.

## Backend decisions (2026-12-05, user answers)

- **Installing:** launch only in the first version. Installing and downloading stays in Steam, Heroic and Prism. An install queue is a later stage.
- **Hardware:** desktop PC with AMD GPU, desktop PC with Nvidia GPU, and a Steam Machine or living-room TV. So 4K, HDR and VRR matter, and the Nvidia gamescope path must be tested early. Handheld controls are not a first target.
- **Phone:** a phone browser works as remote (text entry, adding games) and also as a controller. The service therefore needs a local web or WebSocket endpoint with pairing. Security question: pairing must be by a code shown on the TV, never open on the network.
- **Streaming (Moonlight, Steam Link) and save sync:** not chosen, so not in the first versions.
- **Release:** public open source, Rust releases only. Before release: name check against Obsidian, read the SteamGridDB terms, and keep Sony fonts, icons and sounds out.

## Logo, startup and PC settings (2026-12-05, user answers)

- **Logo:** keep the current faceted gem and refine it: cleaner facets, a light sweep, a better wordmark.
- **Startup animation:** two versions, a calm one of about 4 seconds and a fast one of about 2 seconds, chosen in Settings. Both are skippable and run as live code in the app, so they follow the profile's theme and wallpaper. HyperFrames is used to design and preview them, and can render an MP4 for sharing later.
- **PC management inside Settings, controller only:** Wi-Fi and Ethernet (scan, join with the on-screen keyboard, saved networks), Bluetooth (pair and remove controllers, headphones, keyboards), display and audio (resolution, refresh rate, HDR, VRR, output device), power, storage and updates (sleep, restart, shut down, disk space, Bazzite and Flatpak updates).
- **Backend consequence:** `obsydynd` needs a system-settings layer: NetworkManager and BlueZ over D-Bus, PipeWire for audio, display control through gamescope, and update commands for Bazzite (`ujust`/rpm-ostree and Flatpak). Which of these work from inside a gamescope session and which need elevated rights must be tested on Bazzite. Mark all as "to verify".

## Left to the builder

- Final name legal check, and whether to keep a two-word form to separate it from Obsidian.
- Exact Bazzite session mechanism and packaging (Flatpak or user-level install).
- SteamGridDB terms and rate limits.
- Sound synthesis details and the exact key and scale.
- Local API schema.
