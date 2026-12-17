# Obsydyn website

Plain static site, no build step. Serve or copy this folder as is (GitHub Pages: `https://b1progame.github.io/Obsydyn/`). All URLs are relative, so the base path does not matter.

Local preview: `python -m http.server 8765` inside this folder, then open `http://127.0.0.1:8765/`.

## Pages

- `index.html` Home (hero, library diagram, controllers, phone, trophies and profiles, store, extras, control center, comparison, install, privacy, FAQ).
- `flatpak/index.html` Hidden Linux install page (noindex, not linked from the nav). App ID `dev.obsydyn.app`. Expects the Flatpak job to publish `obsydyn.flatpakref` and `obsydyn.flatpakrepo` at the site root.
- `feed/sentences.json` Copy of the repo's `feed/sentences.json`. The footer reads it too. Refresh it from the repo before each deploy.
- `404.html`, `robots.txt`, `sitemap.xml`, favicons, `assets/og.jpg` (Open Graph image).

## Screenshots and clips

All page media live in `assets/shots/`: captures of the real Obsydyn app on Windows (hidden desktop, muted, profile "Player", city Berlin). No drawn or mock-up screens.

| File | Used in |
| --- | --- |
| `row.mp4/.webm`, `row-poster.webp` | Home: the screen that grows under the headline (1280x720, 9 s, about 1.6 and 1.5 MB) |
| `cc.webm/.mp4`, `cc-poster.webp` | Chapter 02, control center (7.6 s, about 0.3 MB) |
| `s-find-games`, `s-trophies`, `s-wrapped`, `s-store`, `s-settings`, `s-home`, `s-apple-home` (`.webp`) | Chapters 01, 03 to 08, each about 40 to 100 KB |

`s-trophies.webp` is cropped to the game's trophy list on purpose. Do not use the trophy room's "Next easiest" strip or the "Button style for your games" overview: both show cut-off text.

The home page has two modes, chosen by a small script in `<head>` (class `stage` or `no-grow` on `<html>`). Wide and tall windows with motion allowed get the growing screen and the sticky stage. Phones, narrow windows, reduced motion and no JavaScript get a plain order: picture, then text. Clips are muted loops that load and play only while visible, with a Pause button. `js/v2.js` does all of this and the release lookup; `css/v2.css` is the shared style. `css/site.css` is only used by `flatpak/index.html` and `404.html`.

`download/index.html` is the download page. It puts the visitor's system first and reads the version and file links from the GitHub API (`#ver`, `#rel-line`, `data-asset`, `data-notes`); without it the links go to `releases/latest`. Old anchors on the home page (`#launchers`, `#controllers`, `#store`, `#phone`, `#people`, `#more`, `#try`, `#install`, `#faq`, `#compare`) still exist.

The 42-second promo film (`promo2/renders/obsydyn-promo-real-42s.mp4`, 38 MB) is not on the page. Keep it out of `site/` unless it is re-encoded to a small size.

Release version and download links are read client-side from the GitHub API, with the plain `releases/latest` link as fallback.

The MP4 is listed first on purpose: some graphics drivers fail to decode VP9 in Chrome (seen in headless Chrome here), and a browser does not fall back after a decode error. WebM stays as a second source.
