# Obsydyn: profiles, accounts and the rest (discussion)

Started 2026-12-05. Status: open for discussion, nothing decided here is built.
Purpose: decide how profiles and accounts work before the backend is planned. Edit this file freely. Write your answers under each question.

How to read it: "Known" means I am confident. "To verify" means I believe it but it must be tested on your Bazzite machine before we rely on it.

## 1. What you asked for

- Several people (profiles) on one machine, like console users.
- Several store accounts (two Steam, Epic, GOG and similar logins), each tied to a profile where the tool allows it.
- Decided earlier: do both, profiles first, store accounts second.

## 2. What a profile holds

Proposed (my call, change anything):

| Item | Per profile | Shared |
|---|---|---|
| Name, avatar colour | yes | |
| Favourites, hidden games, order | yes | |
| Play time and "last played" | yes | |
| Artwork choices | | shared |
| Game library (what is installed) | | shared |
| Minecraft account | yes | |
| Store logins (Steam, Epic, GOG) | yes, where possible | |
| Save games | depends on the tool, see section 4 | |
| Sound, controller and boot settings | yes | |
| PIN and play-time limits | optional, per profile | |

Question 2a: should hidden games and favourites be per profile, as proposed? Answer: **Yes, per profile.** (decided)

Question 2b: should one profile be allowed to have a private library the others cannot see? Answer: **Later, not now.** Start with a shared library. (decided)

## 3. Where Obsydyn stores profile data

- Known: Obsydyn keeps its own data in one SQLite database in the user's data folder, plus a cache folder for artwork.
- Obsydyn stores no store passwords. The tools (Steam, Heroic, Prism, mcpelauncher) keep their own logins. Obsydyn only chooses which login the tool uses.
- Any key Obsydyn itself needs (the SteamGridDB key) goes into the system secret store (libsecret), not into a plain file. To verify: availability of the secret service inside the gamescope session.

## 4. How each tool handles accounts

| Tool | What I believe | Switching accounts | Status |
|---|---|---|---|
| Steam | The client supports several saved accounts. | Switching logs the client out and in, and may restart Steam. | To verify |
| Heroic (Epic, GOG, Amazon) | One account per store at a time. | Swap Heroic's config folder per profile, or log out and in. | To verify |
| Prism (Minecraft Java) | Holds several Microsoft accounts natively. | Pick the account at launch. I believe the command line has a profile option. | To verify |
| mcpelauncher (Bedrock) | One Google Play login, stored in its data folder. | Swap its data folder per profile. | To verify |
| Emulators | Saves and settings live in per-emulator folders. | Point each emulator at a per-profile save folder. | To verify per emulator |
| Recomp ports | Saves in each port's own folder. | Redirect the data folder per profile. | To verify per port |

## 5. The two ways to do it (decision needed)

**A. Per-profile environment overlay.** Obsydyn starts each tool with a different config and data folder for the active profile (for example a changed `XDG_CONFIG_HOME` and `XDG_DATA_HOME`). Every login and every save is separated automatically.
- Good: one mechanism for every tool. Real separation of accounts and saves.
- Risk: game installs could be duplicated per profile unless the install folders are shared (links or bind mounts). Steam is the hardest because of its big library.

**B. Per-tool adapters.** Each adapter knows how its tool switches accounts (Prism's account option, Heroic's config swap, emulator save paths).
- Good: no duplicated installs. Each tool is handled the way it was designed.
- Risk: more code, and each tool needs its own testing.

**My recommendation:** B for Prism, Steam and emulators (their own mechanisms are enough), and A only for tools that have no switch, namely Heroic and mcpelauncher. The adapter trait gets one extra method, "prepare for profile", which the core calls before launching.

Question 5: A, B, or my mix? Answer: **My mix.** Tool-native account switching for Prism, Steam and emulators; separate folders only for Heroic and mcpelauncher. (decided)

## 6. Order of work

1. Profiles with a shared library, their own favourites, hidden games, play time and settings. No store logins involved.
2. Per-profile Minecraft account (Prism).
3. Per-profile Heroic and mcpelauncher logins (overlay).
4. Per-profile Steam login.
5. Per-profile save folders for emulators and ports.
6. PIN, play-time limits, a guest profile that keeps nothing.

Each step is only promised after it passes a test on Bazzite.

## 7. Profile switching at boot and while playing

- The "Who's playing?" screen shows at boot, unless "skip" is on, which reuses the last profile.
- Idea: the controller remembers its profile, so the person who pressed first is signed in automatically.
- Direct-boot into a game: which profile does it use? Proposal: the profile that was active at shutdown, or a profile chosen in the boot setting.
- Switching profile while a game runs: proposal is that it requires closing the game first.

Questions:
- 7a: should a controller remember its profile? Answer: **No.** The "Who's playing?" screen always decides (unless "skip" is on). (decided)
- 7b: which profile does direct-boot use? Answer: **The last active profile by default; the user can change this in Settings.** (decided)
- 7c: should a PIN protect any profile? Answer: **Optional PIN per profile, off by default, entered with the controller.** (decided)

## 8. Controllers (rest of the discussion)

- Known: SDL handles DualSense, Xbox, Switch Pro and 8BitDo pads without per-pad code.
- To verify on Bazzite: Bluetooth pairing from inside the UI, wake from sleep by controller, DualSense lightbar and haptics through the session.
- Open: should button prompts follow the last controller used, as the mockup does? Answer:
- Open: do you want a controller test screen in Settings? Answer:

## 9. Artwork and accounts

- Each user enters their own SteamGridDB key (proposed). Is the key per profile or per machine? Answer: **One key for the machine**, entered once in Settings. (decided)
- SteamGridDB terms and rate limits are still unverified. Read them before a public release.

## 10. Sound

- Current mockup: calm, techy and cinematic characters. Which one is the default? Answer: **Calm.** (decided) Still open: one sound setting for the whole machine or one per profile.
- Should each profile have its own sound setting, or one for the whole machine? Answer:

## 11. Decision log

| Date | Decision | By |
|---|---|---|
| 2026-12-05 | Profiles and store accounts are both wanted, profiles first | User |
| 2026-12-05 | Name: Obsydyn | User |
| 2026-12-05 | Rust backend, UI as a separate client | User |
| 2026-12-05 | Everything can be changed in Settings (general rule: no hidden defaults) | User |
| 2026-12-05 | Account separation: tool-native switching for Prism, Steam, emulators; separate folders for Heroic and mcpelauncher | User |
| 2026-12-05 | Controllers do not remember profiles | User |
| 2026-12-05 | Direct-boot uses the last active profile, changeable in Settings | User |
| 2026-12-05 | Optional PIN per profile, off by default | User |
| 2026-12-05 | Favourites, hidden games and play time are per profile; library shared | User |
| 2026-12-05 | Private libraries later, not in the first version | User |
| 2026-12-05 | One SteamGridDB key for the whole machine | User |
| 2026-12-05 | Default sound character: calm | User |
| 2026-12-05 | Sound packs with fixed-pitch scrolling replace the random glass sounds (user disliked them) | User |
| 2026-12-05 | Look (theme, wallpaper, accent, glass, particles, decorations) is stored per profile, with optional seasonal themes | User |
| 2026-12-05 | Search rebuilt as a full-screen overlay with fuzzy, grouped results | User |

## 12. Still open

- Should sound settings be per profile or for the whole machine?
- Should button prompts follow the last controller used (as in the mockup)?
- Do you want a controller test screen in Settings?
- Final name check against "Obsidian" before any public release.

Add new rows here as questions get answered.
