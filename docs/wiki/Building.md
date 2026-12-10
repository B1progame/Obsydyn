# Building

You need Rust (stable), Node 20 or newer, and:
- Windows: WebView2 (part of Windows 11) and the MSVC build tools.
- Linux: the Tauri 2 dependencies (`webkit2gtk-4.1`, `libayatana-appindicator`, `librsvg`).

```
cd app
npm install
npm run dev          # interface in a browser with sample data, http://127.0.0.1:5173
npx tauri dev        # the real app
npx tauri build      # Windows: NSIS installer; Linux: AppImage, in target/release/bundle
```

Tests and checks:

```
cargo test --workspace
cd app && npx svelte-check
```

Optional build settings:
- `OBSYDYN_TELEMETRY_URL`: where anonymous reports go (none without it).
- `VITE_SUPPORT_URL`: shows a Support row in Settings, About.
- `OBSYDYN_UPDATE_REPO`: another `owner/name` for update checks (forks with permission).

Profile pictures are drawn by `app/scripts/gen-avatars.mjs`; run it with Node to change them.

For a release build, rewrite local folder names out of the program:

```
$env:RUSTFLAGS = "--remap-path-prefix=$env:USERPROFILE=~ --remap-path-prefix=$PWD=obsydyn"
cd app; npx tauri build
```
