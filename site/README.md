# Obsydyn website

Plain static site, no build step. Serve or copy this folder as is (GitHub Pages: `https://b1progame.github.io/Obsydyn/`). All URLs are relative, so the base path does not matter. `.github/workflows/pages.yml` copies this folder to the site root and adds `repo/`, `obsydyn.flatpakref`, `obsydyn.flatpakrepo` and `assets/screenshots/`.

Local preview: `python -m http.server 8765` in the parent folder of a folder named `Obsydyn` that contains this one, or simply inside this folder and open `http://127.0.0.1:8765/`.

## Pages

- `index.html` Home: hero with a real recording, library, control center, controller and phone, stores, household, Wrapped, platforms, privacy, source, FAQ.
- `download/index.html` Download. One card for the detected system, three install steps, "Every file" collapsed. Version, date, sizes, links and checksums are written into the HTML (`pages.yml` rewrites them at deploy time), so downloads work without JavaScript and without the GitHub API; `js/site.js` also asks the API for something newer (the only external request). Hooks: `data-release`, `data-main`, `.sys-btn[data-sys]`, `data-asset`, `data-size`, `data-digest`, `data-name` (all with the file ending), `data-version`, `data-date`, `data-notes`, `data-news` (hand written, shown only for that version), `data-send`.
- `setup/index.html` Setup guide: install, first start, stores, controller, phone, Apple Home, updates, background recorder, troubleshooting. Each chapter has an id; the table of contents marks the chapter in view.
- `flatpak/index.html` Flatpak commands. noindex, not linked from the nav, but linked from Download and Setup.
- `404.html` Not found page. Uses `<base href="/Obsydyn/">` so it works at any depth. noindex.
- `feed/sentences.json` Copy of the repo's `feed/sentences.json`, read by the app. Refresh it from the repo before each deploy.
- `robots.txt`, `sitemap.xml`, favicons, `assets/og.jpg` (1200x630 Open Graph image).

## Design

`css/site.css` is the stylesheet and `js/site.js` the script of every page. The start page adds `css/cc.css` and `js/cc.js`: the operable control center, rebuilt from `app/src/lib/ControlCenter.svelte` (mouse, touch, keyboard, Gamepad API; keep it in step with the released app). Display face Newsreader (OFL, `fonts/OFL-Newsreader.txt`), text face Inter. Everything readable works without JavaScript; motion respects `prefers-reduced-motion`.

## Media

`assets/media/` holds captures of the real Obsydyn app on Windows (muted, profile "Player", city Berlin): `home-row` as mp4/webm with a poster, and the stills `control-center-still`, `home`, `find-games`, `store`, `settings`, `trophies`, `apple-home`, `site-wrapped` (webp). Videos load only when visible; posters come first. The MP4 is listed first on purpose: some graphics drivers fail to decode VP9 in Chrome and a browser does not fall back after a decode error.

The site describes only what the newest released beta contains. Update the copy when a release adds a feature.
