> Superseded: this is the original 2026-12-05 plan and its status line is out of date. The current plan is [ROADMAP.md](../ROADMAP.md) in the repository root.

# Obsydyn roadmap

Written 2026-12-05. Essentials first, polish and sounds last. Status of everything: nothing is built yet, only the HTML mockup exists (`docs/mockups/home.html`). Each stage is only done when it passes a test on the real OS.

Platforms: Bazzite (Linux) and Windows. Bazzite comes first (decided 2026-12-05). Windows follows once Bazzite works. The core stays platform-neutral from day one so Windows is added through per-OS layers, not a rewrite.

## Stage 0: Decisions (now)
- Approve the design doc.
- Decide the name check against Obsidian, the SteamGridDB terms.
- Write the implementation plan.

## Stage 1: Core (essential)
- Rust workspace, game model, SQLite library, adapter trait with fake libraries for tests.
- Per-OS traits for paths, launching, power and settings.
- Profiles with shared library, favourites, hidden games, play time, top row order and per-profile look.

## Stage 2: Sources (essential)
1. Steam (including non-Steam shortcuts).
2. Heroic (Epic, GOG, Amazon) on Linux, and the Epic and GOG clients on Windows.
3. Minecraft Java: Prism and Lunar Client, then Modrinth browsing, mod update checks, per-pack RAM and Java.
4. Minecraft Bedrock: mcpelauncher on Linux, the official launcher on Windows.
5. Emulators with per-game settings (Dolphin, PCSX2, RPCS3, Cemu, DuckStation, PPSSPP, RetroArch).
6. Recomp ports (Zelda 64 Recompiled, Ship of Harkinian, 2 Ship, Starship, SM64, Spaghetti Kart).
7. Lutris, native and Flatpak games (Linux).

## Stage 3: Launch and service (essential)
- Launch, supervise, return to Obsydyn, play time tracking.
- Direct-boot into a game or modpack with stored settings.
- Local API in `obsydynd`.

## Stage 4: Controller and UI shell (essential)
- SDL controller input, on-screen keyboard, test and remap screen.
- UI spike on real hardware (Tauri webview against a Chromium kiosk window), under gamescope and on Windows.
- Home, games row, library shelves, game page, search, settings.

## Stage 5: PC management (essential for living-room use)
- Wi-Fi and Ethernet, Bluetooth, display and audio, power, storage and updates.
- Linux: NetworkManager, BlueZ, PipeWire, gamescope, rpm-ostree and Flatpak.
- Windows: the Windows APIs for the same.

## Stage 5b: Performance options (essential, after launching works)
- Optional FPS counter, global and per game.
- Per-game upscaling and frame generation: FSR, DLSS, Lossless Scaling (Windows), frame cap. Detect what the machine supports and grey out the rest.
- Linux: gamescope, MangoHud and Proton switches. Windows: driver and in-game settings, Lossless Scaling profile launch.

## Stage 6: Session and install
- Bazzite session entry and packaging (Flatpak or user-level).
- Windows installer and autostart or shell replacement.
- Manual test steps for each.

## Stage 6b: Self-update
- Flatpak update flow on Bazzite, own signed updater on Windows, rollback, update card, toast, notifications, nightly install setting. One Updates page for Obsydyn, system, ports and mods.

## Stage 7: Artwork and extras
- SteamGridDB client and cache, artwork picker, offline fallbacks.
- News feed, achievements and stats, downloads view.
- Phone as remote and controller, with pairing code shown on the TV.

## Stage 7b: Store, installers and capture (after launching is solid)
- Store screen for Steam, Epic and GOG that hands installs to the stores' own tools.
- Media installer from a curated list (native Flatpak or web app).
- Achievement toast with screenshot, optional rolling clip buffer.

## Stage 8: Look and feel
- Themes, wallpapers, snow, leaves and petals physics, glass styles, logo and the two startup animations (about 4 s calm, about 2 s fast).

## Stage 9: Sounds (last)
- UI sound packs and the code-made music from the mockup.
- Music made with the user's AI models in WSL, shipped as files, code music as fallback.
- Sound themes by season and by time of day.

## Later, not promised
- Install and download queue, streaming (Moonlight, Steam Link), save sync and backup, itch.io, plugin system for new sources, handheld controls.
