# Features

Everything Obsydyn can do in **0.2.0 beta 22**, in groups. "Windows" means the feature is Windows only today. Items marked "unverified" are built and compile on Linux but have not run on real hardware. What is planned is in the [roadmap](../ROADMAP.md).

## Library and launching

- **One library.** Steam (including non-Steam shortcuts), Epic and Legendary, GOG, Amazon, Ubisoft, Xbox and Game Pass, Heroic, Lutris, Prism, the Linux app menu, emulators, PC ports and recomps, and any program or folder you add.
- **Direct starts.** Games start the real program, not the launcher, wherever the game allows it. A per-game switch "Skip the game's launcher" is on by default.
- **Learns unknown launchers.** For launchers it has no adapter for, it learns how the game starts and remembers it; stubborn ones get a button auto-press.
- **Add a game or folder.** Pick with Explorer, drag a path in or type it. Obsydyn asks whether to move, copy or leave the game.
- **Check this PC.** An analyser lists what works, what is missing and why, for every added app.
- **Windows games on Linux** without Steam, through umu-launcher and a Proton that Steam or ProtonUp already holds (GE-Proton first).
- **Library view.** Filters by store, sort by play time, search, favourites and your own collections such as "Co-op" or "Racing".
- **Game page.** Cover, trailer, news, stats, guides, links to clips, YouTube, store and wiki.
- **Game wiki** inside Obsydyn, using the game's own fan wiki, and PCGamingWiki for fixes.
- **Your own look per game.** Change cover, background and logo; pictures from SteamGridDB (with your free key) or the web; a still, slow motion, trailer or living scene behind the game.
- **Game settings.** Launch options, environment variables, a different program per game, borderless window (Windows), DLSS and FSR choices.
- **Config editor.** Edit a game's own settings files, with a backup of the original.
- **Save handling.** Separate saves per profile for recomps, shared shaders, and daily or weekly backup of saves to a folder.
- **Play time from every launcher**, not only Steam, and a stats screen.
- **Party mode** and a "Play together" row of couch co-op games.
- **Smart updates.** Games and apps update before play only when you usually play longer than the update takes.

## Home

- **A row of your latest games** with the selected game filling the screen behind Play, the heart and the menu. Row length 4 to 20, reorderable, games can be hidden.
- **Weather and a daily sentence** on Home. The sentence list grows from a file in this repository, fetched once a day and kept offline.
- **News, storage and controller cards**, and a "My hub" shelf.
- **Search from anywhere.** Type or press the search button; works with an on-screen keyboard that hides when a real keyboard is present.
- **Start-up animation** with a 3D crystal and an optional start sound; calm, fast or off.

## Look and sound

- **Seven themes**: Obsidian, Winter, Autumn, Spring, Summer, Neon and Aurora.
- **Follow the seasons.** The scene, effects and music change with the date.
- **Animated wallpapers** drawn from scratch, one living scene per theme.
- **Effects.** Snow, petals, fireflies and more. Snow reacts to the mouse (wipe it, it falls again) and settles on bars; flick the right stick to shake it off.
- **Liquid glass.** Every floating panel shares one translucent material that turns solid with reduced transparency or high contrast.
- **Per-profile look.** Each profile keeps its own theme, wallpaper and picture.
- **Drawn icons**, no emoji and no stock icon set.
- **Sound packs.** Several selectable packs with fixed-pitch interface sounds, calm background music, season packs and a "matches the theme" mode. Music is silent while a game runs.
- **Text size, high contrast and reduce motion** settings.

## Controllers

- **Controller-first navigation** on every screen, with mouse and keyboard as well.
- **Supported pads.** Xbox, DualSense, DualSense Edge, DualShock 4, Switch Pro and most XInput pads, over USB or Bluetooth.
- **Drift protection.** Resting stick offsets are measured and ignored, and re-learned when needed.
- **Controller test.** Shows sticks, triggers, buttons, touchpad fingers and tilt, and lets you feel both rumble motors.
- **Button style per game.** Automatic, Xbox, PlayStation or Nintendo prompts, set before launch where the game has a safe setting, with a backup and "Restore all". Never applied to games with anti-cheat or online play.
- **Button helper card.** When a game's prompts do not match your pad, a card says which is which (for example A = Circle). Reopen it from the control center.
- **Remap buttons**, globally or per game. Inside Obsydyn always; inside games on Windows through the free ViGEmBus driver, with HidHide optional. Unverified on real hardware.
- **Button overlay (experimental, off by default, Windows).** Draws your pad's buttons over a running game's prompts in its own window, without reading or changing the game. Unverified on real games.
- **Second player.** A second pad joins by pressing A on Home. Low battery warnings, also over a game.
- **DualSense extras.** Light bar in your profile colour, player lights, mute button, trigger click and touchpad as a mouse, each a setting. Unverified on real hardware.
- **Vibration switch** that really turns rumble off.
- **Hold Esc for three seconds** to leave a web app or open the control center in a game (Windows; Guide button on Linux). Windows key brings Obsydyn up (Windows).
- **Mouse pointer on the stick** inside the built-in browser.

## Phone

- **Phone as controller.** Scan a QR code; no app to install. Sideways it is a full controller, upright it is a remote with swipe, tap and a keyboard.
- **Profile or guest** on the phone, with the profile's PIN.
- **Real Xbox pad in games** on Windows with the free ViGEmBus driver.
- **One remote per active profile.**

## Profiles and family

- **Profiles** with a name, one of 120 drawn pictures or your own photo, and an optional PIN.
- **Guests**, created fast.
- **Family set-up.** A manager PIN, children, a daily time limit and a bedtime with a gentle warning, and "hide games by age".
- **Set up this PC.** Create a family account that signs in by itself and starts into Obsydyn (Windows and Linux; Linux unverified).
- **Per-profile accounts.** Each profile can use its own remembered Epic login and Steam account, and its own web logins.
- **Who is playing** screen at start, or straight into one profile.

## Trophies

- **Trophy room** in the PlayStation style: level, bronze, silver, gold and platinum, and a picture for every trophy.
- **Sources.** Steam, Epic, GOG, Xbox (with your own Microsoft app ID or an OpenXBL key), RetroAchievements, RPCS3 trophies, Steam emulator saves, Minecraft Java advancements and Obsydyn's own play trophies for games with no other source.
- **Pop-up over the game** when you earn one, with a do-not-disturb option (separate window, Windows).
- Cracked games' achievement files are deliberately never read.

## Store and downloads

- **Store.** Discover banner, wishlist per profile, free games now, sales, top sellers, new releases and coming soon.
- **Find.** Search with filters for store, genre, price, controller support, "runs on Linux" and "not in my library".
- **Game pages** with screenshots, trailer, reviews, age rating and achievements.
- **Prices from about 35 stores** side by side, the cheapest marked, each opening its store. Instant Gaming is read from its public pages.
- **Alerts** at start-up when a wishlisted game gets cheaper or free, a link to SteamDB price history, and Epic free-game reminders.
- **Downloads queue** for Steam, Epic, GOG and Amazon games, and parallel app-update downloads with a progress bar each.

## Media and web

- **Media tab** with YouTube, Twitch, Netflix, Disney+, Spotify and Kodi, native apps where they exist and web apps otherwise.
- **Built-in browser** for web apps, web games and any site you add, with an accent-colour bar and logins remembered per profile.
- **Ad blocking** with several lists.
- **YouTube TV view** that stays in the TV layout.
- **Open in the system browser** as an alternative per site.

## Minecraft

- **Java and Bedrock** detected and started (Prism, Lunar Client, the official launcher on Windows, mcpelauncher on Linux).
- **Instances per profile**, a Modrinth browser, and 122 Java advancements as trophies.

## Control center

- Opens with the Guide button, also over a running game.
- Panes: home, switcher, notifications, friends, music, downloads, network, sound, controllers, performance, couch and party, profile and power.
- **Customizable**: reorder or hide the icons.
- **Performance pane** with CPU and GPU readings and the FPS counter setting.
- **Notes** and a quick switch between running apps.
- **Power menu**: sleep, restart, update and restart, turn off, switch to desktop, exit (press twice to confirm).

## System

- **Wi-Fi, Bluetooth and "Pair a controller"** inside Obsydyn (Windows; Linux unverified).
- **Sound** output and volume, **screen mode, resolution, refresh rate and HDR** (Windows and KDE).
- **Upscaling.** DLSS on NVIDIA RTX, FSR on Linux, Lossless Scaling; only what the hardware can use is offered.
- **Voice search** with a headset or microphone (Windows).
- **Clips.** "Record that" through Game Bar (Windows).
- **Screenshots** to the Pictures folder, with a gallery.
- **Desktop mode.** A button to step back to the desktop and return with Guide.
- **Start-up options.** Start with the system, fullscreen, after sleep, auto login.

## Updates

- **Self-update** from GitHub releases with a seamless update screen, a Beta channel and a choice of when updates install. Updates need no administrator rights.
- **Fail-safes.** A finished download is kept, a version that failed twice is not retried alone.
- **App updates** for tools you use, such as Modrinth, through winget or Flatpak, with a progress bar each.

## Languages

English, Deutsch, Français, Español, Italiano, Português and Polski. The first-time set-up detects the system language and asks.

## Privacy

- Works offline. Nothing about you is sent by default.
- Optional anonymous weekly report (launchers found and how many games can start), with a screen that shows the exact content first.
- Details: [wiki, Privacy](wiki/Privacy.md).
