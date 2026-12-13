# Steam account per profile

Goal: each Obsydyn profile can use its own Steam account, without Obsydyn ever handling a password.

## What Steam keeps on a PC

- `Steam/config/loginusers.vdf` lists every account that signed in on this PC: the SteamID64, `AccountName`, `PersonaName`, `RememberPassword`, `MostRecent`, `Timestamp`. It holds no password or token. Obsydyn reads only this file.
- "Remember me" makes Steam keep the session token in its own files (`config.vdf`, `ssfn*`). Obsydyn never opens those.
- Windows: `HKCU\Software\Valve\Steam` has `AutoLoginUser` (the account to sign in as at start) and `RememberPassword`. `HKCU\Software\Valve\Steam\ActiveProcess\ActiveUser` is the 32-bit account id of the signed-in user (0 when nobody is).
- Linux: the same values live in `~/.steam/registry.vdf` (Flatpak: `~/.var/app/com.valvesoftware.Steam/.steam/registry.vdf`) under `Registry / HKCU / Software / Valve / Steam`.

## How established switchers do it

TcNo Account Switcher (github.com/TcNobo/TcNo-Acc-Switcher): its own description of the flow is that it closes the launcher if needed, swaps the local login state and restarts the launcher; for Steam it works with `loginusers.vdf` and the `AutoLoginUser` registry value, and "Forget" removes the entry from `loginusers.vdf`. It also swaps saved login files per account; Obsydyn does not, because that means copying Steam's token files.

Steam's own `-shutdown` command line switch closes the client cleanly (Valve's Steam command line options). Obsydyn uses it, waits for the process to end, and never kills Steam.

## What Obsydyn does

1. Settings, Accounts: the profile picks one of the accounts in `loginusers.vdf` that has `RememberPassword = 1`.
2. Starting a Steam game, after every other check (sharing, approval, bedtime, daily limit) passed: if `steam_personal` is on and the profile has an account, Obsydyn compares `ActiveUser` with it.
3. If different: `steam -shutdown`, wait, write `AutoLoginUser` (and `RememberPassword = 1`) and the `MostRecent` flag in `loginusers.vdf`, start `steam -silent`, wait until `ActiveUser` equals the account (90 s), then start the game. A progress screen shows each step.
4. Account not remembered: nothing is switched. The screen explains that the person signs in once in Steam with "Remember me" ticked, and offers "Open Steam".
5. If a game is running, Obsydyn refuses to switch (closing Steam would end it).

Parental controls: the account is chosen in Settings, which the family PIN protects; the switch only happens after the sharing, approval, bedtime and limit checks, so a child cannot use it to get around them.

## Verified and not verified

Unit tests cover the `loginusers.vdf` and `registry.vdf` parsing and editing and the `reg query` output parsing. The whole switch has not been run against a real second Steam account; Linux (including the Flatpak path and `ActiveUser` in `registry.vdf`) is untested.
