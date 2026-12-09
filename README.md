# Obsydyn

A controller-first, fullscreen game launcher for Bazzite and Windows. Rust core, Tauri 2 shell, Svelte 5 interface, Remotion startup animation.

- Home, Library, Emulation, Media, Store, Captures and an Apps launcher
- Profiles with PINs, guests, sharing and daily time limits
- Control center during a game, screenshots and clips, crash and controller-lost notices
- Optional Windows key takeover (Windows) and Guide button as Home (controller)

See `docs/ROADMAP.md` and `docs/PACKAGING-AND-TESTING.md`.

```
cd app && npm install && npm run dev      # interface in a browser with demo data
cd app && npx tauri dev                   # the real app
cd anim && npm install && npm run render  # regenerate the startup clips
```
