<img src="../assets/wiki/Adding-Games.jpg" alt="Your games" width="100%" />

# Your games

Obsydyn looks in every launcher it knows and starts each game the way that is quickest for it.

| Where | How the game starts |
| --- | --- |
| **Steam** | `steam://rungameid`, with real play time from Steam |
| **Epic** (also Legendary) | the game's own program; the launcher stays closed where possible |
| **Heroic** (Epic, GOG, Amazon, added games) | Heroic's own link, with Heroic's window kept away |
| **GOG Galaxy** | the game's program |
| **Ubisoft Connect** | `uplay://launch` |
| **Xbox and Microsoft Store** | the app's package entry |
| **Minecraft** (Prism, Modrinth, Bedrock) | the instance or the game directly |
| **Emulators** | the emulator with the game; RetroArch, Dolphin, RPCS3, PCSX2 and others |
| **RecompLauncher and PC ports** | the port's program |
| **Linux app menu** | the menu entry |

## Anything else

Press **+** in the top bar, then **Add a game**. Obsydyn suggests programs it found in common game
folders, or you pick a folder or a program yourself. Added games get their icon from the program
and art from SteamGridDB when you added a key.

> [!TIP]
> Settings, Library, **Scan folders** adds whole folders. New games in them show up by themselves.

## Heroic Games Launcher

Beta 28: the whole Heroic library shows up, installed games and owned games that are not installed
yet. Downloadable content is left out, and a game you also have elsewhere is one tile (the installed
copy wins). A game that is not installed has **Install with Heroic**: Heroic opens and asks whether
to install it. Under **Find games** you see what Heroic lists and can choose its folder when it is in
an unusual place. Obsydyn only reads Heroic's game lists, never its sign-in files, and changes
nothing there. ZOOM games are listed; starting them by link needs a Heroic newer than 2.22.4.

## Missing a game?

- Rescan from Settings, Library.
- A launcher that keeps games somewhere unusual: add the game by hand.
- Games that need their store's DRM still start through that store. Obsydyn does not get around DRM.

---

<div align="center"><sub><a href="Installing.md">← Installing</a> &nbsp;·&nbsp; <a href="Home.md">Wiki home</a> &nbsp;·&nbsp; <a href="Controllers.md">Controllers →</a></sub></div>
