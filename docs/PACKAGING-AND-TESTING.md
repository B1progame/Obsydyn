# Obsydyn: run, package, test

## Run it
- Browser preview (mock backend, demo games): `cd app` then `npm run dev`, open http://127.0.0.1:5173
- Real app: `cd app` then `npx tauri dev`
- Checks: `cargo test --workspace`, `cd app && npx svelte-check`, `npm run build`
- Startup clips: `cd anim && npm install && npm run render` (writes `app/public/anim/startup-calm.webm` and `startup-fast.webm`). Without the clips the app plays a code animation with the same timing.

## Package
- Windows: `cd app && npx tauri build` gives an installer under `src-tauri/target/release/bundle`. Own signed updater comes later.
- Bazzite: Flatpak. Sketch: runtime `org.freedesktop.Platform`, permissions `--device=all` (controllers), `--socket=wayland`, `--filesystem=home` (to read game folders), `--talk-name=org.freedesktop.Flatpak` (to start games on the host with `flatpak-spawn --host`). Needs a manifest and a test on the real machine.
- Session entry: a `obsydyn.desktop` file in `/usr/share/wayland-sessions` plus SDDM autologin for the Family user, so the PC boots straight into Obsydyn. Benji's user stays on the desktop.

## What is real and what is a preview
Real: profiles, guests, PIN storage, game scan (Steam, Legendary, Prism, recomp folders), launch with sharing and switch rules, play time, clean quit then force, settings storage, fullscreen, autostart (Windows Run key, Linux autostart file).
Preview in the UI only (needs OS or store integration): Wi-Fi/Bluetooth/Display changes, power actions, Store prices and QR purchase, Modrinth installs, update checks, Epic/GOG sign-in, achievements, controller test and remap, music (not started on purpose).

## Manual tests on the Bazzite PC
1. Scan finds Steam games, Prism instances, recomp ports (check the exe names in `adapters/recomp.rs` against the real RecompLauncher folders).
2. Launch and clean quit of one game per source. Time limit warning then quit.
3. Two profiles: owner "Ask owner" game asks for the PIN, "Block" game is refused, switching profile with a game running is blocked.
4. Legendary with one config folder per profile.
5. Autostart, fullscreen, controller navigation (DualSense and Xbox pad), control center, first-run guide.
6. Sleep and wake setting, desktop switch with Return shortcut, resolution revert after 15 seconds.
