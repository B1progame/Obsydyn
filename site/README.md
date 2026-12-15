# Obsydyn website

Plain static site, no build step. Serve or copy this folder as is (GitHub Pages: `https://b1progame.github.io/Obsydyn/`). All URLs are relative, so the base path does not matter.

Local preview: `python -m http.server 8765` inside this folder, then open `http://127.0.0.1:8765/`.

## Pages

- `index.html` Home (hero, library diagram, controllers, phone, trophies and profiles, store, extras, control center, comparison, install, privacy, FAQ).
- `flatpak/index.html` Hidden Linux install page (noindex, not linked from the nav). App ID `dev.obsydyn.app`. Expects the Flatpak job to publish `obsydyn.flatpakref` and `obsydyn.flatpakrepo` at the site root.
- `feed/sentences.json` Copy of the repo's `feed/sentences.json`. The footer reads it too. Refresh it from the repo before each deploy.
- `404.html`, `robots.txt`, `sitemap.xml`, favicons, `assets/og.jpg` (Open Graph image).

## Screenshots and clips

All page media live in `assets/shots/` (WebP stills, WebM and MP4 clips). Overwrite a file with the same name and a 16:9 image to swap it. Sources are the captures in `review/real/`.

| File | Used in |
| --- | --- |
| `hero.webp` | Hero (Home) still, 1600x900. Also the poster of the hero loop |
| `hero-loop.mp4/.webm` | Hero (Home) loop, 1280x720, 7.8 s, about 1.1 MB and 1.5 MB. Plays over the poster while in view |
| `clip-row.mp4/.webm`, `clip-row-poster.webp` | Home row recording, Library section |
| `find-games.webp` | Library section, Find games |
| `controllers-settings.webp` | Controllers, Settings |
| `control-center-controller.webp` | Controllers, control center pane |
| `trophies.webp` | Trophies |
| `store.webp`, `store-game.webp` | Store |
| `control-center-network.webp`, `control-center-downloads.webp`, `control-center-perf.webp` | In the box |
| `game-page-hub.webp` | In the box, game page |
| `clip-cc.mp4/.webm`, `clip-cc-poster.webp` | Control center recording |

Clips are muted loops with a poster. They play only while in view, have a Pause button, and stay a still poster with reduced motion. The hero loop follows the same pattern. It has no `autoplay` attribute: the observer in `js/main.js` starts it when it is in view, so with reduced motion or without JS it stays on the poster. Keep each clip under about 2 MB. Keep width and height attributes in `index.html` in step if a ratio changes.

The 42-second promo film (`promo2/renders/obsydyn-promo-real-42s.mp4`, 38 MB) is not on the page. Keep it out of `site/` unless it is re-encoded to a small size.

Release version and download links are read client-side from the GitHub API, with the plain `releases/latest` link as fallback.
