# What is still missing

Updated for 0.2.0 beta 28.

## Waiting on someone
- **Xbox sign-in.** `CLIENT_ID` in `app/src-tauri/src/xboxauth.rs` is empty. It needs an app ID from
  the Microsoft Entra portal (free). Until then Xbox achievements only work with an OpenXBL key.
- **Native review** of the Dutch, Turkish and Brazilian Portuguese translations (machine made).

## Built, but never tried for real
- Calls and screen sharing between two real devices; calls on Linux at all.
- Picture set-up (colour calibration) on a real screen, Windows and Linux.
- Phones and iPhones: notifications, the TV remote, picture upload, clip download.
- HDMI-CEC, sleep and wake-up, a second screen, several controllers, HDR per game, handhelds.
- Obsydyn Lite on a real Linux PC.
- The full list: `review/uebergabe/geraete-tests.md`.

## Not built
- **Nightly builds.** The update channel exists, the project's CI does not make nightlies.
- **Screen splitting** in the couch co-op helper.
- **Voice search on Linux.**
- **Game suspend and resume** (only the save backup before a start and quick resume).
- **Colour calibration per game**, and no calibration with HDR on or in gamescope game mode.
- **A tray icon** in the full app: a closed window quits Obsydyn and nothing can ring.
