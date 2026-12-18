# Obsydyn website

Plain static site, no build step. Serve or copy this folder as is (GitHub Pages: `https://b1progame.github.io/Obsydyn/`). All URLs are relative, so the base path does not matter. `.github/workflows/pages.yml` copies this folder to the site root and adds `repo/`, `obsydyn.flatpakref`, `obsydyn.flatpakrepo` and `assets/screenshots/`.

Local preview: `python -m http.server 8765` in the parent folder of a folder named `Obsydyn` that contains this one, or simply inside this folder and open `http://127.0.0.1:8765/`.

## Pages

- `index.html` Home: hero with a real recording, library, control center, controller and phone, stores, household, Wrapped, platforms, privacy, source, FAQ.
- `download/index.html` Download. The visitor's system comes first. The release list is read from the GitHub API (the only external request on the site); without JavaScript, or when GitHub cannot be reached, every button opens `releases/latest`. Hooks used by `js/site.js`: `data-release`, `data-main`, `.sys-btn[data-sys]`, `data-asset` (file ending), `data-size`, `data-digest`, `data-name`, `data-notes`, `data-rel-line`, `data-rel-state`.
- `setup/index.html` Setup guide: install, first start, stores, controller, phone, Apple Home, updates, background recorder, troubleshooting. Each chapter has an id; the table of contents marks the chapter in view.
- `flatpak/index.html` Flatpak commands. noindex, not linked from the nav, but linked from Download and Setup.
- `404.html` Not found page. Uses `<base href="/Obsydyn/">` so it works at any depth. noindex.
- `feed/sentences.json` Copy of the repo's `feed/sentences.json`, read by the app. Refresh it from the repo before each deploy.
- `robots.txt`, `sitemap.xml`, favicons, `assets/og.jpg` (1200x630 Open Graph image).

## Design

`css/site.css` is the only stylesheet, `js/site.js` the only script (accent picker, system detection, release lookup, reveals, pane tilt, lens refraction in Chromium, guide contents). Display face Newsreader (OFL, `fonts/OFL-Newsreader.txt`), text face Inter. Everything works without JavaScript; motion respects `prefers-reduced-motion`.

## Media

`assets/media/` holds captures of the real Obsydyn app on Windows (muted, profile "Player", city Berlin): `home-row` and `control-center` as mp4/webm with a poster, and the stills `home`, `find-games`, `store`, `settings`, `trophies`, `apple-home`, `site-wrapped` (webp). Videos load only when visible; posters come first. The MP4 is listed first on purpose: some graphics drivers fail to decode VP9 in Chrome and a browser does not fall back after a decode error.

The site describes only what the newest released beta contains. Update the copy when a release adds a feature.
