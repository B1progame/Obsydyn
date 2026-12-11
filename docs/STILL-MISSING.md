# What is still missing

Written 2026-12-11, after beta 18. Found by reading the code: settings that save a value nobody
uses, buttons that only show a toast, and roadmap stages that are not started.

## Waiting on you
- **Xbox sign-in.** `CLIENT_ID` in `app/src-tauri/src/xboxauth.rs` is empty. It needs an app ID from
  the Microsoft Entra portal (free). Until then Xbox achievements only work with an OpenXBL key.

## Settings that do nothing yet
- **Remap buttons** (Settings, Controllers). The choices are kept until you leave the page, then
  lost, and the controller never uses them.
- **Low battery warning.** The switch is saved, but nothing reads the battery.
- **Join with a controller.** The switch is saved, but a second controller does not add a player.
- **Upscaling** (FSR). The choice is saved, but no game is started with it. DLSS and Lossless
  Scaling are not offered at all.
- **Personal Steam accounts.** The switch is saved, but every profile still uses the shared account.

## Buttons that only show a message
- **GOG sign-in** (Settings, Accounts): "GOG sign-in arrives with the GOG adapter." GOG games from
  Heroic and the GOG client are found, but there is no sign-in and no GOG achievements.

## Controller
- The touchpad shows fingers and swipes in the app, but cannot act as a mouse pointer yet.
- DualSense extras are not used: light bar colour, player lights, adaptive triggers, the
  microphone mute button.
- Rumble goes straight to PlayStation controllers on Windows and Linux, and to Xbox
  controllers on Windows. Xbox controllers on Linux still rely on the web view.

## Roadmap stages not started
- **Phone as remote and controller**, with a pairing code on the TV (stage 7).
- **Achievement toast with a screenshot**, and a rolling clip buffer (stage 7b).
- **Wi-Fi and Bluetooth inside Obsydyn.** Both open the system's own settings today (stage 5).
- **Local API** (`obsydynd`) for other apps to talk to Obsydyn (stage 3).
- **Update rollback** and a nightly update channel (stage 6b).
- **Later, not promised:** install and download queue, streaming (Moonlight, Steam Link), save
  sync and backup, plugins for new sources, handheld controls.

## Known gaps in the German translation
- `node tools/texts.js de` lists about 90 texts without German. Most are names that stay the same
  (Steam, CPU, GPU, Twitch); a handful are real sentences still to translate.
