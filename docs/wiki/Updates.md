<img src="../assets/wiki/Updates.jpg" alt="Updates" width="100%" />

# Updates

## Obsydyn itself

Settings, **Updates**:

- **Check now** asks GitHub for the newest release.
- **Install** downloads the installer from this project's releases, and nowhere else, closes
  Obsydyn and updates it. Profiles and settings stay.
- **Beta updates** also offers pre-releases: new things earlier, sometimes less finished.
- **When** decides whether it installs at the next start, after a long game, or only when you say so.

A new version shows one card, once:

<table><tr><td>
<b>Obsydyn 0.2 beta 19</b> &nbsp; <sub>Beta · 19 MB · About a minute</sub><br />
<sub>What's new, then <b>Install now</b> or <b>Later</b>.</sub>
</td></tr></table>

## The apps on your PC

Settings, Updates, **Apps on this PC** keeps launchers, emulators and the rest up to date through
winget (Windows) or Flatpak (Linux), once a day when no game runs.

- Updates run side by side, each with its own progress bar.
- When one fails, the row says why in plain words.

| The row says | What happens |
| --- | --- |
| **In use by …** | close those programs, then **Try again** |
| **Waiting for the other updates** | two updates needed the same file; it tries again by itself |
| **This app updates itself** | Obsydyn leaves it to the app's own updater |
| **Reinstall** | the new version installs differently, or its folder was changed; Reinstall puts in a fresh copy |
| **Needs administrator rights** | the app is installed for every account; Windows asks for permission once |

Pre-releases have versions like `0.2.0-beta.19` and are marked *Pre-release* on
[Releases](https://github.com/B1progame/Obsydyn/releases).

---

<div align="center"><sub><a href="Personalize.md">← Make it yours</a> &nbsp;·&nbsp; <a href="Home.md">Wiki home</a> &nbsp;·&nbsp; <a href="Privacy.md">Privacy →</a></sub></div>
