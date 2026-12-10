# Obsydyn

A controller-first, fullscreen game launcher for Bazzite and Windows. Rust core, Tauri 2 shell, Svelte 5 interface, Remotion startup animation.

- Home, Library, Emulation, Media, Store, Captures and an Apps launcher
- Profiles with PINs, guests, sharing and daily time limits
- Games from Steam, Epic, GOG, Ubisoft, Xbox, Heroic, Legendary, Prism, RecompLauncher, PC ports,
  the Linux menu, and any program you add; games start directly, not through a launcher page
- Per game: launch options, environment, and an editor for its real settings files (with backup)
- Moving backgrounds (slow motion, the game's Steam trailer, living scene)
- Control center during a game, real screenshots, crash and controller-lost notices
- Optional Windows key takeover (Windows) and Guide button as Home (controller)

See `docs/ROADMAP.md` and `docs/PACKAGING-AND-TESTING.md`.

```
cd app && npm install && npm run dev      # interface in a browser (no disk access, no games)
cd app && npx tauri dev                   # the real app
cd anim && npm install && npm run render  # regenerate the startup clips
```

## License

Obsydyn is source-available, not open source: you may read the code and build and run it for
your own personal use. Sharing builds, selling or reusing the code needs written permission.
See [LICENSE](LICENSE). Third-party parts keep their own licenses.

## Anonymous reports

Off unless the person turns it on (asked once after the first start; Settings, About). Once a
week a report says which launchers were found and how many of their games can start, nothing
else. Builds send nothing unless made with `OBSYDYN_TELEMETRY_URL`; the receiving Cloudflare
Worker and how to deploy it are in [telemetry/worker](telemetry/worker/README.md).

## Support

Set `VITE_SUPPORT_URL` (for example a Ko-fi page) when building to show a Support row in
Settings, About.
