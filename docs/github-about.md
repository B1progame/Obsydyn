# GitHub "About" settings

Apply these on the repository page (the gear next to **About**), or run the `gh` command at the bottom.

## Description

Maximum 350 characters.

```
Controller-first game launcher for Windows and Linux/Bazzite. Finds your Steam, Epic, GOG, Ubisoft, Xbox, emulator and Minecraft games, shows them on one console-style screen and starts them directly. Profiles, trophies, a Store, phone as controller. Beta. Tauri 2, Rust, Svelte 5.
```

## Website

```
https://b1progame.github.io/Obsydyn/
```

## Topics

Twenty at most, lowercase and hyphenated.

```
game-launcher
controller
gamepad
steam
epic-games
gog
bazzite
linux
windows
flatpak
tauri
rust
svelte
big-picture
console
couch-gaming
dualsense
trophies
emulation
gaming
```

## Social preview

Repository **Settings**, then **General**, then **Social preview**, then **Edit**, then **Upload an image**. Use:

```
docs/media/social-preview.png
```

It is 1280 by 640 pixels, the size GitHub recommends. It is only uploaded through the settings page, so it cannot be set with `gh`.

## Other settings worth turning on

- **Discussions:** the issue form links to them (Settings, General, Features).
- **Releases:** show "Releases" and "Packages" in the sidebar, hide "Packages" if unused.
- **Private vulnerability reporting:** Settings, Advanced Security (the SECURITY policy points to it).
- **Pages:** the website is served from GitHub Actions (Settings, Pages, Source: GitHub Actions).

## Apply description, website and topics with gh

Run from any folder, signed in as the repository owner:

```sh
gh repo edit B1progame/Obsydyn \
  --description "Controller-first game launcher for Windows and Linux/Bazzite. Finds your Steam, Epic, GOG, Ubisoft, Xbox, emulator and Minecraft games, shows them on one console-style screen and starts them directly. Profiles, trophies, a Store, phone as controller. Beta. Tauri 2, Rust, Svelte 5." \
  --homepage "https://b1progame.github.io/Obsydyn/" \
  --enable-discussions \
  --add-topic game-launcher,controller,gamepad,steam,epic-games,gog,bazzite,linux,windows,flatpak,tauri,rust,svelte,big-picture,console,couch-gaming,dualsense,trophies,emulation,gaming
```
