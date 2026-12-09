# Obsydyn: run, package, test

## Run it
- Browser preview (mock backend, demo games): `cd app` then `npm run dev`, open http://127.0.0.1:5173
- Real app: `cd app` then `npx tauri dev`
- Checks: `cargo test --workspace`, `cd app && npx svelte-check`, `npm run build`
- Startup clips: `cd anim && npm install && npm run render` (writes `app/public/anim/startup-calm.webm` and `startup-fast.webm`). Without the clips the app plays a code animation with the same timing.

## Install
- Windows: `cd app && npx tauri build` makes an NSIS installer (`src-tauri/target/release/bundle/nsis`). It installs for all accounts (asks for permission once) so the family account can start it too, and offers to open Obsydyn when done.
- Bazzite: build on Linux to get the AppImage. Copy it next to `packaging/install-bazzite.sh` and run `bash install-bazzite.sh`: it installs to ~/Applications, adds the menu entry and opens Obsydyn.
- The first start runs the guide: your profile, family members (manager PIN, children's daily time), the PC setup, startup, look, games.

## PC setup (guide step and Settings, Startup)
- Family account: an existing account or a new one without a password (`family` on Linux, `Family` on Windows).
- Bazzite: one pkexec step installs Obsydyn to /usr/local/bin, writes the console session /usr/local/share/wayland-sessions/obsydyn.desktop (gamescope running Obsydyn), /etc/sddm.conf.d/zz-obsydyn.conf (automatic sign-in and session), /etc/xdg/autostart/obsydyn-family.desktop and /etc/obsydyn/console-users. Opens into: Obsydyn only, desktop with Obsydyn in front, or Steam Gaming Mode.
- Windows: one UAC step writes `ProgramData\Obsydyn\console-users.txt`, an HKLM Run entry with `--autostart`, and automatic sign-in (Winlogon) for an account without a password. For an account with a password the guide opens netplwiz, where the person types it; Obsydyn never handles OS passwords.
- `--autostart` exits at once for accounts not in console-users; `--console` and `--autostart` start full screen.
- No family account: removes all of the above.

## What is real and what is a preview
Real: profiles, guests, PIN storage, game scan (Steam, Legendary, Prism, recomp folders), launch with sharing and switch rules, play time, clean quit then force, settings storage, fullscreen, autostart (Windows Run key, Linux autostart file).
Preview in the UI only (needs OS or store integration): Wi-Fi/Bluetooth/Display changes, power actions, Store prices and QR purchase, Modrinth installs, update checks, Epic/GOG sign-in, achievements, controller test and remap, music (not started on purpose).

## Manual tests on the Bazzite PC
1. Scan finds Steam games, Prism instances, recomp ports (check the exe names in `adapters/recomp.rs` against the real RecompLauncher folders).
2. Launch and clean quit of one game per source. Time limit warning then quit.
3. Two profiles: owner "Ask owner" game asks for the PIN, "Block" game is refused, switching profile with a game running is blocked.
4. Legendary with one config folder per profile.
5. Autostart, fullscreen, controller navigation (DualSense and Xbox pad), control center, first-run guide.
6. Guide PC setup on both systems: new family account, reboot signs in by itself into Obsydyn; the gamescope console session starts on Bazzite; Benji's account stays a desktop.
7. Sleep and wake setting, desktop switch with Return shortcut, resolution revert after 15 seconds.
