# Roadmap

Where Obsydyn stands at **0.2.0 beta 22**, and where it goes. This file is the plan. Finished work is described in the [release notes](docs/releases); the full list of what exists today is [docs/FEATURES.md](docs/FEATURES.md); ideas that are not promised are in [docs/IDEAS.md](docs/IDEAS.md).

How to read it: **Done** is in a release. **In progress** is built in part and a named piece is missing. **Next** is the work planned before 1.0. **Later** is wanted but not scheduled. Nothing here has a date. A stage counts as done only after it passes on the real operating system, which is why the Linux items below stay open.

## Done, by release

| Release | What arrived |
| --- | --- |
| Beta 1 to 2 | 120 drawn profile pictures; updates from GitHub with a Beta channel; news per game; an editor for a game's own settings files; launch options per game; real screenshots with a gallery |
| Beta 3 to 5 | Game wiki inside Obsydyn; your own cover, background and logo for every game; text cursor in every field; store pictures fall back to smaller art |
| Beta 8 | Play opens the game, not its launcher (ports, Paradox games, `...Launcher.exe` skipping, Steam started in the background) |
| Beta 10 to 11 | Animated wallpapers drawn from scratch; four season music packs; updates that take care of themselves with fail-safes; updates without administrator rights |
| Beta 12 to 15 | Faster start video; Windows games on Linux without Steam through umu-launcher; YouTube TV view; update progress per app; a fix for getting stuck on the wallpaper at start |
| Beta 16 to 17 | 3D crystal start animation; new control center; achievements from Epic, RPCS3, Steam emulators and Obsydyn's own; trophies while you play |
| Beta 18 to 19 | Clear update failure messages; phone as controller and remote through a QR code |
| Beta 20 | Console-style first-time set-up with a language check; button style per game; calm default music; trophy pictures; hold Esc for the control center |
| Beta 21 | New Store with about 35 shops compared and a wishlist per profile; ad blockers; start sound; all demo data removed; one remote per active profile |
| Beta 22 | Liquid glass panels; button helper card; remap buttons; a second player joins with a pad; low battery warnings; DualSense extras; download queue; Wi-Fi and Bluetooth inside Obsydyn; voice search on Windows; GOG trophies; Xbox trophies with your own app ID; per-profile Steam account |

## In progress

Built, with a named piece missing.

- **Start Linux and Bazzite for real.** The app, session entry, family-account set-up and Flatpak exist. They have not been proven on a real Bazzite PC. Needs: a manual test pack with a one-page checklist and a log button.
- **Hardware checks for beta 22 features.** Remapping in games, DualSense extras, the button overlay on real games, and Wi-Fi and Bluetooth on Linux are written but unverified.
- **Trophies for every game.** Missing: more sources for emulated and recomp games. Xbox needs a registered Microsoft app ID in the shipped build.
- **Downloads.** The queue exists. Buying and first installs still hand off to the store's own tool; pause, resume and speed limits are missing.
- **Minecraft.** Instances are per profile and a Modrinth browser exists. Missing: install and update packs inside Obsydyn, and a clear per-person Microsoft sign-in.
- **Trailer rotation.** Trailers work. The 10-second wait and the rotation through up to 10 games is not confirmed.
- **Saves and backups.** Backup to a folder exists. Missing: a restore screen, and cloud sync.
- **Performance overlay.** The FPS counter shows the interface rate. A real overlay with FPS, CPU and GPU in games is missing.
- **Translations.** Seven languages. About 90 German texts are untranslated, mostly names; the checker misses some literal strings.

## Next

Planned before 1.0.

**Wishes not finished yet**
- Boot straight into a chosen game with its saved settings, from the game page.
- "Join with a controller" polish: ask who is playing, then join as a profile or guest.
- Touchpad as a mouse pointer on DualSense.
- GOG sign-in as a full account flow.
- Music of the highlighted game, as an option.
- Settings that save a value but do nothing yet: read aloud, notification sound volume, sharing default, watch ports, scheduled backups, behaviour on wake. Each one gets built or removed.
- A "Windows only" note on rows that do nothing on Linux (hold Esc, Windows key).
- Unselect action in Library filters.

**Safety and trust**
- Check parental limits, PIN and age in the native code, not only in the interface.
- Save play time per day so a restart does not reset the daily limit.
- Fix bedtime times after midnight.
- Verify updates and tool downloads (checksum or signature) before they run.
- Harden the phone connection: start it on demand, stop it when closed, limit connection attempts, protect stored PINs.
- Tighten the browser window's navigation and download rules.
- Restrict which links Obsydyn may open and which folders it may read or delete from.
- Make "delete a capture" use the trash.

**Bugs, by area**

| Area | Open items |
| --- | --- |
| Launching | Pressing Play twice can start a second copy and lose the first timer; a failed start can leave the launch screen stuck; a short game that hands over to another program can look like a crash |
| Home and state | A damaged saved setting can empty Home; toasts can replace each other by mistake; the game poll can pile up on a slow PC |
| Pages | A bad website address can break the Media card; the News empty screen has nothing the controller can focus; the Minecraft and Modrinth pages cannot be reached |
| Linux | Autostart for an AppImage can break (path with spaces, changing mount path); Sleep can hibernate on Windows when hibernate is on |
| Controller | Start and Select overlap with the Media address bar |
| Text | A few strings stay English in German (for example Close in the PC scan) |
| Accessibility | Roles and labels for screen readers are missing on overlays, toasts and switches; reduced motion is followed in only a few places |
| Visual | Uneven last row of themes; the Done button of the controller test can be cut off; dim eyebrow labels on bright art; small text at 1280 by 720; control center icons only label the selected one |
| Build | Five bundle warnings from mixed imports; one unused field warning |

## Later

Wanted, not scheduled.

- **Website** with the sentence feed and release notes.
- **Streaming cards**: Moonlight, Steam Link and Xbox Cloud as ready tiles.
- **Local API** (`obsydynd`) so a phone app, Stream Deck or Home Assistant can start games.
- **Update rollback** and a nightly channel next to beta and stable.
- **Windows code signing** and a winget package.
- **Source add-ons** for new stores such as itch.io, as small files.
- **Handheld mode** with a smaller layout and a battery chip.
- **Friends**: a family strip and Steam friends without a key.
- **Cloud saves** and save restore.
- **Your own music models** for the soundtrack.

## Ideas

Not promised, with a rough size each: [docs/IDEAS.md](docs/IDEAS.md).

## Decided against

- A "Resume where you stopped" row on Home (a Quick Resume tile in the control center is allowed).
- Anything that touches, reads or removes protection from cracked games or their achievement files.
- Random-pitch interface sounds.
