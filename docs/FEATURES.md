# Features

Everything Obsydyn can do in **0.2.0 beta 28**, in groups. "Windows" means the feature is Windows only today. Items marked "unverified" are built and compile on Linux but have not run on real hardware. What is planned is in the [roadmap](../ROADMAP.md).

## Library and launching

- **One library.** Steam (including non-Steam shortcuts), Epic and Legendary, GOG, Amazon, Ubisoft, Xbox and Game Pass, Heroic, Lutris, Prism, the Linux app menu, emulators, PC ports and recomps, and any program or folder you add.
- **Heroic, completely** (beta 28). Installed and owned games from Heroic, with covers and play time; games not installed yet have "Install with Heroic". Not yet tried on a PC with Heroic.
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

## New in this round (built, not yet tested in the running app)

- **A setup window of its own** (Windows): installer and uninstaller in Obsydyn's look, one borderless window, German and English, keyboard and high contrast; silent and self-update work as before. Tried with a test build only, not yet with the full build.
- **Cut and send clips** (Captures): start and end set with the controller, preview, saved as a new file; the original is only read. Windows cuts with its own media engine, Linux needs an installed ffmpeg and says so otherwise. "Send to phone" shows the download on the phone joined as this profile: one file, one download, 10 minutes, only with the pairing key.
- **Make space** (Settings, Storage): big games not played for 1 to 12 months, unknown size or last play marked as unknown. Saves can be backed up first; removing only opens the launcher's own uninstall, after a confirmation.
- **Does it run on my PC?** on Steam store pages: Windows, processor, graphics card, memory and free space line by line against the published requirements (German and English). Unknown cards and processors are never guessed. The PC data stays on the PC.
- **Screens** are noticed the moment they change; the 20 second look stays as a fallback.
- **Own background** with the controller: browse the Pictures folder and Obsydyn's screenshots (Settings, Look, Browse your pictures).
- **Wishlist price alert** also for games from other shops, on the prices the app already gets (CheapShark and GOG, at most 12 games per look).
- **Profiles** can be removed from a visible options button, a right click, O or Y, and from Settings. The question names what is deleted; PINs and family rules are enforced by the app itself.
- **Your own server.** No address is built in: type your own or a friend's Obsydyn Online site in Settings, Accounts.
- **Group chats** in the app, end-to-end encrypted. Creating and leaving groups and calls stay on the website.
- **Backup** to a folder or external drive with a checked restore, without passwords, keys or PINs.
- **PINs after a restore** stay with their profile, also after renaming. A protected profile whose PIN cannot be found stays locked until an adult sets a new one; on another PC a new adult PIN is asked before the restore.
- **A restore that fails** leaves the data unchanged and says why at the next start; an interrupted one is undone and done again.
- **Scheduled backups** keep the newest five and one for each of the three months before. Backups made by hand are never removed.
- **Removing a profile** names its saved games and keeps them unless you choose to delete them; kept ones can be removed on the storage page.
- **Long chat messages** show how many characters are left (500), and a failed send keeps the text.
- **Own shelves.** Create, rename, reorder and colour collections or give them a game cover; put several games in at once with the controller, show up to five on Home, per profile. Automatic shelves fill by genre, platform, not yet played or little played.
- **Backup drive.** A USB stick or external drive is recognised again by its volume id. Dated, checked copies of saves and settings, by hand or when the drive is plugged in (asked once). Copies Obsydyn did not write are never removed.

**Per game**

- **Volume, sound output and HDR**, put back when the game ends, also when Obsydyn is closed first. Your own changes during a game are kept, and each HDR screen is remembered on its own. An output picked in the Control Center while a game runs is remembered for that game. Not tested on hardware. VRR is left out: Windows has no way to switch it per game.
- **News** with the first sentence and an unread mark on the game page and on Home; sources can be hidden.
- **Start times** with likely reasons and tips.
- **What do I play next?** Time and mood in, three suggestions from your library out.

**Living room**

- **Phone as TV remote.** A list of games to start from the phone, volume keys, home network only. Not tested with a real phone.
- **Voice search** can start a game ("play ..."), and shows when the microphone is on (Windows; not on Linux). Not tested with a real microphone.
- **Couch co-op helper.** See the connected controllers, give them to players, remembered per game. Screen splitting is left out. Not tested with real pads.
- **Sleep and wake-up.** An offer to sleep after idle time (off by default; nothing sleeps without your press) and a check after waking. Waking is not tested.
- **Wake-up devices** (Windows). See which controllers, keyboards and mice may wake the PC and switch it per device; the change asks for administrator rights only after your press, and "undo" puts back what Obsydyn changed. On Linux it only shows the state. Switching and real sleep are not tested yet.
- **3D models** of the controllers, keyboard, mouse and screen, shown on the wake-up page and the controller test; buttons and keys move as you press them. Plain drawings are shown where 3D is not available. Not tested with real devices yet.
- **TV over HDMI-CEC** (Linux, with cec-ctl or cec-client; off by default). Windows PCs have no CEC on their graphics outputs. Not tested on hardware.
- **Streaming.** Sunshine help, start Sunshine, open Moonlight, "Play on another screen" on a game page. Pairing stays on Sunshine's own page. Not tested with a second screen.
- **Living-room help** with pictures, in the Control Center.
- **First set-up** with a controller, now with a network step. Not tried on a fresh system.

**For everyone**

- **Text size** that works, and **read aloud** of menus and game pages with the system voice. Real voices not heard yet.
- **Controller accessibility.** Hold A to confirm, colour-vision palettes, high contrast, per profile.
- **Controller layouts** as files: checked and shown before they are applied, with a backup to go back to.
- **Game round invitations** in the encrypted chat: accept or decline, a reminder, and a start button.
- **Guests.** A temporary guest is removed when Obsydyn closes or with "End guest session"; game saves kept per player stay.
- **Night mode**, per profile with an evening and a morning time: darker and warmer in a gentle fade, softer sounds and music, "off for tonight" in Settings and the notifications. Only with their own switches it also lowers the PC volume or (where the screen allows it) its brightness, and puts them back.
- **Target price** for wishlist games: told once per drop at start, in the notifications and on the phone page; optional check every six hours while open (off by default). A child's profile is not told about prices.
- **Own look.** Colour moods, and as a background a calm gradient, your own picture (screenshot or file) or the art of the game in focus, darkened enough to keep text readable.
- **TVs in the house.** A screen is recognised (EDID, else name and resolution) and can be remembered as a room: interface size, edge spacing, sound output, HDR and night mode. Asked once, announced when it switches. Not tested with a real second screen.
- **Sofa tournament.** 2 to 8 players (profiles or typed guests), an optional game from the library, knockout or everyone against everyone, byes, match plan, table and final places; it is kept after a restart. Opened from Party mode in the control center. Tried in the browser preview with keyboard.
- **Routines.** Own buttons such as "Movie night": sound output, volume, night mode, HDR, TV by CEC (Linux), open a game, app or media page. A preview before the first run; a step that fails is named and the others still run. Control center > Routines; on the phone remote they head the game list. Never changes power or security settings. Not tried on a real PC or phone.
- **Screensaver.** Off by default (Settings, Appearance). Calm moving pictures (own scenes and public domain photographs from NASA, the US National Park Service and the US Geological Survey), your own pictures, or your screenshots and game art, with an optional clock and date; any input ends it. Screenshots belong to who took them; children and guests never see others. Not tried on a TV.
- **Your own pictures from the phone.** Scan a code on the TV and pick photos; only on your home network, the code lasts 10 minutes, location data is removed. Not tried with a real phone.
- **Picture set-up.** Edges, black, white, brightness curve, white balance and colour by eye with test pictures (Settings, Display). Applying it needs your press, goes back after 15 seconds unless kept, and is removed on uninstall. Windows uses a colour profile per screen or the graphics card curve, Linux uses KDE, GNOME or X11 where possible. Not tried on a real screen.

## Obsydyn Lite

A small separate app for a second computer (Windows and Linux): your Obsydyn Online site with calls, screen sharing with a picker, notifications, a tray icon and a mute shortcut. No game launcher. Linux not tried on a real Linux PC.

## Online (your own server; tested on a local server)

- **Friends and chat in the app**, end-to-end encrypted: groups, photos and videos, stickers, reactions, effects, delete for everyone.
- **Calls** with voice, video and screen sharing, and a voice party for up to five. Linux is experimental and untested; no real devices tried yet.
- **On the website:** your year in review, game nights and two small games.
- **My PC.** See your own linked PC on the website: library with search (drawn letters, no covers), drives, downloads, what runs, last seen, and "Start on my PC". Off until switched on in the app, with one switch for showing and one for starting; a child needs the parent's PIN. Everything is sealed between your own devices.
- **Achievements for friends.** Nobody or friends; off by default. Friends see counts, showcase and the latest ones.
- **Mute and block.** Mute a chat or group for 1 hour, 8 hours or until you turn it on. A blocked person cannot reach you and is not told.
- **Notifications on iPhone and iPad** work after adding the site to the Home Screen (iOS 16.4 or newer). Not yet tried on a real iPhone.

- **Parents lock and unlock.** In Settings, Profiles, behind the parent PIN: a child profile's online account is open or locked, for today, until a time or until opened again, optionally at bedtime, with separate locks for calls and parties, new friends and groups. The account agrees once itself; the server enforces it on all its devices.
- **Info in plain words, report and block.** At sign-in: what is stored, what nobody can read, what parents can do, where to get help. Reports go to the server's owner, with only the messages the reporter ticked.

## Updates

- **Self-update** from GitHub releases with a seamless update screen, a Beta channel and a choice of when updates install. Updates need no administrator rights.
- **Fail-safes.** A finished download is kept, a version that failed twice is not retried alone.
- **App updates** for tools you use, such as Modrinth, through winget or Flatpak, with a progress bar each.

## Languages

English, Deutsch, Français, Español, Italiano, Português (Portugal), Português (Brasil), Polski, Nederlands and Türkçe. Dutch, Turkish and Brazilian Portuguese are machine translations waiting for native review. A new language is one file: [how to translate](TRANSLATING.md). The first-time set-up detects the system language and asks.

## Privacy

- Works offline. Nothing about you is sent by default.
- Optional anonymous weekly report (launchers found and how many games can start), with a screen that shows the exact content first.
- Details: [wiki, Privacy](wiki/Privacy.md).
