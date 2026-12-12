<img src="../assets/wiki/Building.jpg" alt="Building" width="100%" />

# Building

You need Rust (stable), Node 20 or newer, and:

- **Windows:** WebView2 (part of Windows 11) and the MSVC build tools.
- **Linux:** the Tauri 2 dependencies (`webkit2gtk-4.1`, `libayatana-appindicator`, `librsvg`).

```sh
cd app
npm install
npm run dev          # interface in a browser with sample data, http://127.0.0.1:5173
npx tauri dev        # the real app
npx tauri build      # Windows: NSIS installer; Linux: AppImage, deb, rpm; in target/release/bundle
```

## Checks

```sh
cargo test --workspace
cd app && npx svelte-check
```

## Optional build settings

| Variable | Does |
| --- | --- |
| `OBSYDYN_TELEMETRY_URL` | where anonymous reports go (none without it) |
| `VITE_SUPPORT_URL` | shows a Support row in Settings, About |
| `OBSYDYN_UPDATE_REPO` | another `owner/name` for update checks (forks with permission) |

## Texts and translations

English is written in the pages themselves; each other language is one file in `app/src/lang`.
`node tools/texts.js de` (in `app`) lists the texts German still lacks.

## The pictures in this wiki

`python docs/assets/build.py` draws the README's and the wiki's pictures from the app's own icons,
logo and screenshots. It needs Google Chrome and Pillow.

## Release builds

Rewrite local folder names out of the program:

```powershell
$env:RUSTFLAGS = "--remap-path-prefix=$env:USERPROFILE=~ --remap-path-prefix=$PWD=obsydyn"
cd app; npx tauri build
```

---

<div align="center"><sub><a href="Privacy.md">← Privacy</a> &nbsp;·&nbsp; <a href="Home.md">Wiki home</a> &nbsp;·&nbsp; <a href="FAQ.md">Questions →</a></sub></div>
