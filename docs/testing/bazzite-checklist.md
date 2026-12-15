# Bazzite test checklist

One page, by hand. Tick what works, write what does not. Use a fresh install of the Flatpak or AppImage, once in the desktop session and once in the Steam Deck / gamescope session.

Machine: ______________  Bazzite version: ______  Obsydyn version: ______  Session: desktop / gamescope

## Start
- [ ] Obsydyn opens, the start animation plays, Home shows games.
- [ ] Settings > Startup > Start with the system on, reboot: Obsydyn opens by itself (`~/.config/autostart/obsydyn.desktop` has `--boot`).
- [ ] A game with "Start this on boot" on (game page): after that reboot a card "Starting X" counts 5 seconds and starts it. B stays on Home.
- [ ] A normal start (not from the system) never starts that game.

## Games
- [ ] Scan finds Steam, Heroic/Lutris and Flatpak games that are installed.
- [ ] A game starts, the play time counts, closing it shows the card "Game ended, played N min" and Obsydyn comes forward (desktop and gamescope).
- [ ] Pressing the same game again while it runs does not start a second copy (Quick Resume brings it forward; in gamescope it already has the screen).
- [ ] Control center > Quick Resume lists the last 3 games; one press continues.

## Sleep
- [ ] Sleep from Power, wake with the power button: Obsydyn is in front where it was (Settings > Startup > When waking from sleep: Resume), or on Home (Go to Home).
- [ ] A running game is still running after wake and is not covered by Obsydyn.
- [ ] Controller after wake: works at once / needs one button press / needs reconnecting (circle one). Bluetooth pads usually cannot wake the PC; the power button does.

## Controller and input
- [ ] Pad moves focus on every page; A opens, B goes back, Guide opens the control center.
- [ ] Battery of a DualSense / Xbox pad shows in Settings > Controllers.
- [ ] Touch screen (Deck, laptop): a tap activates, a swipe scrolls lists.

## Handheld (Steam Deck, Ally, Legion Go)
- [ ] Settings > Startup > Handheld layout: Automatic turns it on for the device (the row names it).
- [ ] Denser top bar, battery chip with the right percent, and it shows charging.

## Network
- [ ] Wi-Fi list, connect, forget. Bluetooth pair and forget.
- [ ] Settings > Network > Add a PC to wake: enter a MAC, press Wake, the other PC starts (needs Wake on LAN allowed there).

## Support log
- [ ] Settings > About > Save a log for support: a zip appears in `~/Documents/Obsydyn Support/` and the folder opens.
- [ ] Open the zip: no user name, no `/home/<name>` anywhere (`grep -ri "$USER"` finds nothing).

## Notes
