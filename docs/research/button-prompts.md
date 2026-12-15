# Button prompts: making games show the right buttons

Research for Obsydyn, 2026-12-12. No code was changed.

## Summary

- A game picks its button pictures (glyphs) from the controller type it detects. XInput cannot say what the pad is. So many PC games show Xbox buttons for every pad.
- There is no single switch that fixes this for every game. The fix is different for each game family.
- The safest, most useful thing is a small database plus a per-game "Button style" setting. At launch Obsydyn applies what the game supports: edit the game's own prompt option, set SDL environment variables, or just tell the user which in-game option to pick.
- A virtual DualShock 4 (ViGEmBus) is possible. It shows PlayStation buttons only in games that read DS4 devices. It breaks XInput-only games. Use it only as a per-game opt-in, never as default.
- Patching game files, swapping textures, or hooking Steam Input into other games is risky (anti-cheat, terms of service). Do not do it automatically.
- Most games on this PC need little. Hollow Knight and Satisfactory already show PlayStation prompts by themselves. Forza Horizon 5 is the one real gap, and it needs a mod.
- The recomps do not have a prompt option at all. They show N64 labels, not Xbox letters. What the user feels there is the A/B position, which is a binding, and Obsydyn can write that.

## 1. How games decide which glyphs to show

**XInput.** It only exposes "an Xbox 360-style pad". It has no field for brand. A PS5 pad that goes through Steam Input, DS4Windows or a Windows shim looks like an Xbox pad, so the game shows Xbox prompts. DS4Windows says this itself: an emulated Xbox pad does not make PlayStation hints appear.

**SDL2 / SDL3.** SDL reads the pad through HIDAPI drivers and knows the type. SDL3 has `SDL_GetGamepadType` and returns values such as Xbox 360, Xbox One, PS3, PS4, PS5, Switch Pro, or unknown. A game that calls this can choose glyphs. SDL can be told the type by hint `SDL_GAMECONTROLLERTYPE` (format `VID/PID=type`, types Xbox360, XboxOne, PS3, PS4, PS5, SwitchPro). That only changes the driver protocol, and it must be set before SDL starts. SDL2 also has the hint `SDL_GAMECONTROLLER_USE_BUTTON_LABELS`. Default "1" means face buttons follow the printed label (a Switch pad's A is the east button). "0" means they follow the Xbox position. Zelda64Recomp sets this to "0" in code, so the hint will not help there.

**Unity Input System.** It makes a class per device: `XInputController` on Windows, `DualShock4GamepadHID`, `DualSenseGamepadHID`, `SwitchProControllerHID` (Bluetooth only on desktop). Buttons have position names (`buttonSouth`) with aliases (A on Xbox, Cross on PlayStation). The game must still choose the picture itself. Hollow Knight (Unity) switches Xbox / PlayStation / Nintendo sets by detected type.

**Unreal.** CommonUI has a setting `bEnableAutomaticGamepadTypeDetection` and takes a gamepad name to pick icons. Many Unreal games on PC only know Xbox out of the box and need a plugin or their own code to tell PlayStation apart. Satisfactory and Forza do their own handling.

**Steam Input.** The Steam client puts an emulated Xbox pad in front of old games (it hooks XInput, DirectInput, RawInput, Windows.Gaming.Input). Games that use the Steam Input API ask Steam for the real controller type and for glyph images. Steam can also be told to show Nintendo-style layout, but one user report says the toggle only affects Steam's own UI, not the game. Old games that do not call the API still see "Xbox".

**Windows.Gaming.Input and GameInput.** Both are Microsoft APIs. They report Xbox-type devices well. Third-party pads are mostly shown as generic. They are not a reliable way to learn the brand. UWP/Xbox-store games (Forza Horizon 5 from Steam uses its own code) mostly show Xbox.

**Why PS pads show Xbox prompts.** Three reasons. (1) The game only knows XInput. (2) A wrapper (Steam Input, DS4Windows, Obsydyn's own virtual pad) hides the real device. (3) The game only checks the "last input device" as keyboard or gamepad, not brand.

**Note about Obsydyn's own virtual pad.** `app/src-tauri/src/phone.rs` creates a `vigem_client::Xbox360Wired` pad. So games will show Xbox prompts for the phone pad. That is expected, and it is correct for that pad.

## 2. Approaches

| # | Approach | Covers | Effort | Risk |
|---|----------|--------|--------|------|
| a | Edit the game's own prompt option or config file, from a database | Games that have such an option (about a third of the popular ones, unverified count) | Small per game, medium for the database | Low. Back up the file first (configs.rs already does) |
| a2 | Do not edit, only show a hint ("Set Settings, Controls, Prompts to PlayStation") | Games with an in-game option but a config we cannot safely write | Very small | None |
| b | Virtual DualShock 4 via ViGEmBus | Games that read DS4 through SDL/HID/Unity | Medium | Medium. XInput-only games stop working. Double input. Possible Steam conflict |
| c1 | SDL env vars at launch (`SDL_GAMECONTROLLERCONFIG`, `SDL_GAMECONTROLLERTYPE`, `SDL_GAMECONTROLLER_USE_BUTTON_LABELS`) | SDL games that do not override these (many emulators, some indies) | Small | Low. Only affects that process |
| c2 | Steam Input via non-Steam shortcut / `steam://` | Games that call the Steam Input API | Large. Needs Steam running, user setup | Medium. Overlay and layout surprises. Not scriptable on Windows without hacks |
| d | Recomp / decomp config writers | Few: they have no glyph options. Binding swaps only | Small per port | Low |
| e | Emulator profiles written before launch | RetroArch, Dolphin, PCSX2, RPCS3, Cemu, PPSSPP, DuckStation, Ryubing | Medium (one writer per emulator) | Low to medium. Overwriting a user's mappings. Back up |
| f | Mods and texture swaps (Nexus prompt packs, FXBOXICONS) | Specific games | Per game, manual | Medium to high. Anti-cheat bans, mod terms. Do not automate |
| f2 | Binary or memory patching, DLL injection | Anything, in theory | Very large | High. Bans, malware flags, breaks on updates. Never |
| g | Linux: Steam Input, InputPlumber, SDL env, Proton env | Bazzite users | Medium | Low to medium |

### a. Per-game config files and the database

**How common.** PCGamingWiki has data for this. Its Cargo table `Input` has these fields (read from the API `action=cargofields&table=Input`): `Xbox_prompts`, `Playstation_controller_support`, `Playstation_prompts`, `Nintendo_controllers`, `Nintendo_prompts`, `Nintendo_button_layout`, `Other_button_prompts`, `DirectInput_prompts`, `Input_prompt_override`, `Steam_Input_API_support`, `Steam_Input_prompts`, `Steam_Input_prompts_styles`. `Input_prompt_override` means the game lets you choose the prompt style by hand. Values are true / false / hackable / unknown / blank.

**API access.** `action=cargoquery` is blocked for anonymous clients ("You don't have permission to run arbitrary Cargo queries"). What works without login: `action=cargofields`, and `action=parse&page=<Game>&prop=wikitext`, which returns the `{{Input ...}}` template with notes. One request per game, fine for a cache. For a full dump, ask PCGamingWiki for a data export, or use the Steam appid mapping they publish. Use a clear User-Agent and cache for days. The wiki is CC BY-NC-SA, so keep attribution and do not bundle the whole text. Store only our own derived fields, plus a link.

**Results for the games on this PC** (read from PCGamingWiki on 2026-12-12; wiki data may be wrong):

| Game | Xbox prompts | PS prompts | Nintendo prompts | Prompt override | Note |
|------|--------------|-----------|------------------|-----------------|------|
| Hollow Knight | true | true | true | blank | "Nintendo Layout is used for Menus, while Xbox layout is used for Gameplay" |
| Satisfactory | true | true (DualSense, wired haptics) | blank | true | Controller must be enabled in the Controls section |
| Forza Horizon 5 | true | hackable | blank | false | Wiki points to the Nexus mod "FXBOXICONS" and says PS pads need an XInput wrapper |
| Cities: Skylines | unknown | none listed | blank | blank | Unknown |
| Kerbal Space Program | unknown | none listed | blank | blank | Unknown |
| Among Us | true | none listed | blank | blank | Xbox only |
| Geometry Dash | true | none listed | none | none | Xbox only |
| VTOL VR | unknown | none listed | none | none | Controller support "hackable"; it is a VR game, uses VR controllers |
| Bloons TD 6 | false | none | blank | blank | No controller support |
| Poly Bridge 2 | unknown | none | none | none | Controller support false |
| TrackMania Nations Forever | false | none | none | none | Controller support true but no controller prompts |

**Config file examples.** Keys differ for each game. Unity games often keep settings in the registry (Windows, `HKCU\Software\<company>\<game>`) or `PlayerPrefs`, which is a poor target. Unreal games keep `Saved/Config/Windows/GameUserSettings.ini` or `Input.ini`. Obsydyn's `configs.rs` already finds those folders and backs up. Real keys have to be looked up per game and tested. I did not find a ready list of key names; the database must be built by hand, one game at a time, from games that PCGamingWiki marks `Input_prompt_override = true`.

**Database format idea.** One JSON/TOML file per game, keyed by Steam appid or title:

```toml
[game."252490"]            # key: steam appid, or "title:Minecraft"
name = "Example"
how = "config-key"         # config-key | env | hint | none
file = "%LOCALAPPDATA%/Example/Saved/Config/WindowsNoEditor/GameUserSettings.ini"
format = "ini"             # ini | json | toml | registry
section = "Input"
key = "ButtonPromptStyle"
values = { xbox = "0", playstation = "1", nintendo = "2" }
auto_detects = ["ps", "nintendo"]   # game already does it, do nothing
notes = "Needs the game closed."
source = "pcgamingwiki"
verified = "2026-12"
```

### b. Presenting a DualShock 4 with ViGEmBus

ViGEmBus can create a DualShock 4 target (`vigem-client` has `DualShock4Wired`). That is verified in general, but I did not test it with games.

- Games that read DS4 through SDL (HIDAPI), Unity Input System, or raw HID will see a "DualShock 4" and can show PlayStation prompts.
- Games that only use XInput will not see it at all. They lose the controller.
- SDL used to special-case DS4Windows so that it would not read the physical and virtual pad twice (GitHub issue libsdl-org/SDL#6167). Check current behaviour in test.
- Double input is a real problem. The physical pad also shows up. HidHide is the usual fix. It is a second driver the user must install.
- Steam Input may grab the virtual pad.

Conclusion: not safe as default. Possible as an opt-in "Present as DualShock 4" per game, shown only when the database says the game reads DS4 (Unity/SDL games that list PlayStation prompts).

### c. Steam Input and SDL variables

**Steam Input.** It can give a PS pad per-game layouts, glyphs, and a Nintendo layout switch. The Steamworks doc says the real device and glyphs are reached through the Steam Input API, and that the Steam overlay injects an emulated Xbox pad into older games. I could not find official documentation for using it with a non-Steam shortcut, or for what the "Use Nintendo Button Layout" toggle does in games. Community reports say it affects Steam's own UI only. Per-game layouts are edited in the Steam UI, not by files Obsydyn should write (they are `.vdf` in the Steam userdata folder; format unverified, and Steam rewrites them). A launcher can start a Steam game with `steam://rungameid/<id>`, and Steam Input then applies to it. Obsydyn already launches Steam games. So: do not build Steam Input integration. Offer a link "Open Steam controller settings for this game" later.

**SDL env vars.** `command_in(...)` and `LaunchSpec.env` already pass environment variables, also through `flatpak-spawn --env` on Linux. Useful ones:
- `SDL_GAMECONTROLLERCONFIG` (newline-separated mapping rows) and `SDL_GAMECONTROLLERCONFIG_FILE`: must be set before SDL starts. Good for swapping A/B for SDL games. SDL docs.
- `SDL_GAMECONTROLLER_USE_BUTTON_LABELS=0/1`: SDL2 only; default 1.
- `SDL_GAMECONTROLLERTYPE=VID/PID=PS5` (SDL3 header text): changes driver protocol, so a pad that is detected wrong works better. Not a glyph switch by itself.
- `SDL_JOYSTICK_HIDAPI`, `SDL_JOYSTICK_HIDAPI_PS4`, `SDL_JOYSTICK_HIDAPI_PS5`: turn the HIDAPI drivers on or off.
- `SDL_GAMECONTROLLER_IGNORE_DEVICES`: hide a pad.

Limit: a game can overwrite these in its own code (Zelda64Recomp does for button labels), and it only touches SDL games. Env vars do not change what picture the game draws; they change what SDL reports. Where the game draws glyphs from SDL's reported type, they help.

### d. Recomps and decomps

Findings from the source (cited below):

- **Zelda64Recomp**: config files `general.json`, `graphics.json`, `controls.json`, `sound.json`. Folder: `%LOCALAPPDATA%\<program id>\` on Windows, `~/.config/<program id>/` on Linux, or next to the exe if `portable.txt` exists. `controls.json` has `"keyboard"` and `"controller"` objects mapping names (`A`, `B`, `Z`, `START`, `C_UP`, ...) to arrays of bindings. `general.json` keys include `background_input_mode`, `rumble_strength`, `gyro_sensitivity`, `joystick_deadzone`. No glyph key. Prompts are chosen by whether a controller was last used, and use N64 labels. The program id is not in the code I read; check on a real install. Binding value format also not confirmed; copy it from a file written by the game.
- **sm64coopdx** (SM64 PC port family): `key_a`, `key_b`, ... lines with hex codes (`key_a 0026 1000 1103`), plus `gamepad_number`, `stick_deadzone`, etc. No glyph or layout key. The default file name is not in the file I read.
- **Ship of Harkinian**: settings are CVars (e.g. `Controls.RightStickAim`, `DPadOnPause`). Input editor draws fixed labels ("A", "C Up"). No glyph style option in the code I read. I did not find the config file path for the current build; it was `shipofharkinian.json` in older builds (unverified).
- **2Ship, SonicMania decomp, others**: not checked. Assume the same: no option.

Since these show N64/Sonic labels on the screen, the problem is not wrong brand glyphs. It is which physical button is A. For Obsydyn a writer for `controls.json` (swap A and B bindings for Nintendo layout, or map Z/C-buttons to a PlayStation pad sensibly) is practical. Do it only for pads Obsydyn identifies. Copy the binding syntax from the game's own file to stay right.

### e. Emulators

All values below come from my knowledge unless stated. Check each on a real install before coding.

| Emulator | Where / what | From outside |
|----------|--------------|--------------|
| RetroArch | Autoconfig profiles `<autoconfig dir>/<driver>/<device>.cfg` with `input_a_btn`, `input_b_btn`, `input_vendor_id`, `input_product_id`, `input_device`. Profile is matched by driver, name, VID/PID (docs.libretro.com). `retroarch.cfg` has the menu key `menu_swap_ok_cancel_buttons` (unverified, I could not confirm from the doc page) | Write one profile file per controller type. Nintendo A/B swap is `input_a_btn` / `input_b_btn` swapped |
| Dolphin | `Config/GCPadNew.ini`, `WiimoteNew.ini`, `Config/Profiles/GCPad/*.ini`, `Dolphin.ini` (unverified, wiki fetch failed) | Write a profile ini, set it in GCPadNew.ini. Needs Dolphin closed |
| PCSX2 | `inis/PCSX2.ini` section `[Pad1]` with `Cross = SDL-0/FaceSouth` style values (unverified) | Edit the section before launch |
| RPCS3 | `config/input_configs/global/Default.yml` (unverified) | Write YAML profile |
| Ryujinx / Ryubing | `Config.json` with `input_config` array, includes `left_joycon`/`right_joycon` button maps and `controller_type` (unverified) | Edit JSON |
| Cemu | `controllerProfiles/*.xml` and `settings.xml` (unverified) | Write XML profile |
| PPSSPP | `SYSTEM/controls.ini` and `ppsspp.ini` (has a "Swap confirm and cancel buttons" style setting; unverified) | Edit ini |
| DuckStation | `settings.ini` section `[Pad1]` with SDL bindings (unverified) | Edit ini |

Emulators draw few glyphs. Their menus matter (RetroArch, Dolphin, Cemu use confirm/cancel). The most useful setting for these is "swap confirm/cancel" and the mapping from physical position (south = Cross / A).

### f. Mods, texture swaps, patching

- Nexus has prompt mods (Forza Horizon 5 "FXBOXICONS" per PCGamingWiki; Cyberpunk Switch glyph fix; Cult of the Lamb Glyph Override on Thunderstore). They are per game and depend on game version.
- They replace game files. Online games with EasyAntiCheat, BattlEye or Vanguard may flag changed files. Bans are possible; I have no source for a ban in a specific mod, but vendors state modified game files are not allowed. Store terms also usually forbid it.
- Updates overwrite them. Obsydyn would need to be a mod manager.
- Recommendation: Obsydyn may link to the mod page in the "how to" hint. It must not download, install, or patch on its own.

### g. Linux / Bazzite

- Steam Input is the main tool on Bazzite (SteamOS-like). Per-controller type glyphs are done by Steam. Same limits as above.
- InputPlumber (used on Bazzite for handhelds) is a compositor for input devices. It can present a composite device as Xbox 360 / DualSense / Deck. I did not research its config files. Check later.
- Proton: Proton uses SDL for controllers. `PROTON_ENABLE_HIDRAW` (per-device) lets Windows games see raw HID, which helps games that want DualSense directly. SDL hints in the same environment may apply to the Proton process. All unverified here; test on a Bazzite box.
- Obsydyn already passes env through `flatpak-spawn --env`, so env approaches work in the Flatpak.

## 3. Recommendation

**Build first (no patching, works for many):**

1. **Controller type awareness.** Obsydyn already reads Xbox, DualSense, DualShock 4 and Switch Pro in `pad.rs`. Expose "the pad in your hand is: Xbox / PlayStation / Nintendo".
2. **Per-game "Button style: Automatic / Xbox / PlayStation / Nintendo"** in the game settings. Default Automatic.
3. **A small database** (format above), seeded by hand from PCGamingWiki's `Input` fields for the user's own library, cached, with a link to the source page. Each entry says one of: `auto` (game already detects, do nothing), `config-key` (we can write it), `env` (SDL env), `hint` (tell the user which in-game option), `none`.
4. **At launch:** pick the style (Automatic means the pad in use). Then:
   - `config-key`: back up with the existing configs.rs backup, write the key, start the game.
   - `env`: add the SDL variables to `LaunchSpec.env`.
   - `hint`: show a one-line note on the game's page and in the launch screen once.
   - `auto`/`none`: do nothing and say so.
5. **Recomp and emulator binding writers** for A/B swap (Nintendo), starting with Zelda64Recomp `controls.json` and RetroArch autoconfig. These are safe because they are the program's own settings.

**Build later:** a "Present as DualShock 4" opt-in via ViGEmBus for Unity/SDL games with `HidHide` guidance; more emulator writers; Linux InputPlumber/Proton hints after testing on Bazzite; a community-contributed database.

**Never:** binary patching, DLL injection, automatic texture/mod installs, anything touching games with anti-cheat, or writing Steam's own `.vdf` layouts.

**What helps on this PC:**
- Hollow Knight: already shows PS and Nintendo prompts automatically. Mark `auto`. Note: its Nintendo layout is only used in menus.
- Satisfactory: has PS prompts and an override. Needs the controller enabled in its Controls section. First database candidate for `config-key` (key name still to find in `Saved/Config`).
- Forza Horizon 5: the real gap. Only a mod (FXBOXICONS) or an XInput wrapper. Show a `hint`; do not install.
- Cities: Skylines, Kerbal Space Program, Among Us, Geometry Dash: Xbox or unknown prompts only. Nothing safe to do. Mark `none`.
- Bloons TD 6, Poly Bridge 2, TrackMania Nations Forever, VTOL VR: no real controller prompts or use VR pads. Skip.
- Minecraft: Bedrock detects pad type itself (not verified). Java has no gamepad prompts without a mod.
- RecompLauncher ports (Zelda64Recomp etc.): A/B binding swap in `controls.json`, no glyph work.

Honest limit: for most of the library there is no safe fix. The feature's value is in being correct about the few games and the recomps/emulators, and honest ("this game only knows Xbox buttons") about the rest.

## Sources

- SDL3 hints header: https://raw.githubusercontent.com/libsdl-org/SDL/main/include/SDL3/SDL_hints.h
- SDL3 SDL_GetGamepadType: https://wiki.libsdl.org/SDL3/SDL_GetGamepadType
- SDL2 SDL_HINT_GAMECONTROLLER_USE_BUTTON_LABELS: https://wiki.libsdl.org/SDL2/SDL_HINT_GAMECONTROLLER_USE_BUTTON_LABELS
- SDL issue about DS4Windows special handling: https://github.com/libsdl-org/SDL/issues/6167
- Steamworks, Steam Input gamepad emulation best practices: https://partner.steamgames.com/doc/features/steam_controller/steam_input_gamepad_emulation_bestpractices
- Steamworks, Steam Input getting started: https://partner.steamgames.com/doc/features/steam_controller/getting_started_for_devs
- Steam forum thread on Nintendo layout: https://steamcommunity.com/discussions/forum/1/4751948939819709730
- Unity Input System, Gamepad: https://docs.unity3d.com/Packages/com.unity.inputsystem@1.8/manual/Gamepad.html
- Unreal CommonInput settings: https://dev.epicgames.com/documentation/unreal-engine/API/Plugins/CommonInput/UCommonInputSettings
- Unreal forum, CommonUI and multiple controller types: https://forums.unrealengine.com/t/commonui-and-multiple-controller-types/2193703
- RetroArch controller autoconfig: https://docs.libretro.com/guides/controller-autoconfiguration/
- PCGamingWiki API (fields read through the API): https://www.pcgamingwiki.com/w/api.php?action=cargofields&table=Input&format=json
- PCGamingWiki pages used: Hollow Knight, Satisfactory, Forza Horizon 5, Cities: Skylines, Kerbal Space Program, Among Us, Geometry Dash, VTOL VR, Bloons TD 6, Poly Bridge 2, TrackMania Nations Forever, and Glossary:Controller (https://www.pcgamingwiki.com/wiki/Glossary:Controller)
- PCGamingWiki forum, manual prompt switching field: https://community.pcgamingwiki.com/topic/4983-field-for-manual-switching-of-controller-button-prompts-in-input
- Zelda64Recomp: https://github.com/Zelda64Recomp/Zelda64Recomp (src/main/main.cpp, src/game/config.cpp, src/ui/ui_config.cpp)
- sm64coopdx configfile.c: https://raw.githubusercontent.com/coop-deluxe/sm64coopdx/main/src/pc/configfile.c
- Ship of Harkinian input editor: https://raw.githubusercontent.com/HarbourMasters/Shipwright/develop/soh/soh/Enhancements/controls/SohInputEditorWindow.cpp
- Mod examples: https://www.nexusmods.com/cyberpunk2077/mods/14987 , https://www.nexusmods.com/cultofthelamb/mods/59 , https://new.thunderstore.io/c/cult-of-the-lamb/p/p1xel8ted/Glyph_Override/
- DS4Windows docs (Xbox emulation does not change prompts): https://schmaldeo.github.io/DS4WindowsDocs/docs/_print
- Obsydyn code read: `app/src-tauri/src/pad.rs`, `phone.rs`, `configs.rs`, `crates/obsydyn-core/src/host.rs`, `run.rs` (LaunchSpec.env)

## Not verified (check before building)

Emulator file names and keys in section 2e other than RetroArch; Dolphin and Steam doc pages failed to load. The InputPlumber and Proton notes. Whether Steam Input's Nintendo toggle affects non-Steam shortcuts. The Zelda64Recomp program-id folder and binding syntax. Exact `DualShock4Wired` use in `vigem-client`. Ship of Harkinian's current config path.

## Update 2026-12-13: library-wide check and a larger database

**Steam app ids re-checked** against `https://store.steampowered.com/api/appdetails?appids=<id>`: 367520 Hollow Knight, 526870 Satisfactory, 1551360 Forza Horizon 5, 255710 Cities: Skylines, 220200 Kerbal Space Program, 945360 Among Us and 322170 Geometry Dash all return the right game. No id needed fixing. The ids added now were checked the same way (Death Stranding was left out: its id from PCGamingWiki returned no store data).

**Added games (22).** Each fact is read from the game's PCGamingWiki page (`action=parse&prop=wikitext`, Input section, 2026-12), unless another source is named. Almost none of them have a documented settings-file key: their option lives in the game's own menu, so they are `hint` entries. Obsydyn writes no setting for them. No engine or SDL variable is applied by guessing; engine detection (Unity, Unreal, Godot from the game folder) is shown as information only, because the research above says env variables do not change which pictures a game draws.

| Game (Steam id) | Entry | Where the option is |
|---|---|---|
| Monster Hunter: World (582010) | hint | Interface, Gamepad Button Icon Selection (Type 1 and 3 Xbox, Type 2 DualShock 4) |
| Monster Hunter Wilds (2246340) | hint | Options, Controls, Controller Button Icons (1 and 2 Xbox, 3 and 4 PlayStation, 5 Nintendo) |
| Monster Hunter Rise (1446780) | hint | Controller Button Icon Type |
| Resident Evil 4 (2050650) | hint | Button Icon Type |
| Street Fighter 6 (1364780) | hint | Button Icon Type, added 2024-02-27 (Capcom update notice cited by PCGamingWiki) |
| Dragon's Dogma 2 (2054970) | hint | System, Options, Controls |
| Control (870780) | hint | Options, Interface, Controller Button Layout = PS |
| Borderlands 3 (397540) | hint | Prompt style: Automatic, 1 Xbox, 2 PlayStation |
| Baldur's Gate 3 (1086940) | hint | Prompt style option, added in patch 1 |
| Hi-Fi RUSH (1817230) | hint | Options, Accessibility, User Interface, Controller Button Icon |
| Persona 3 Reload (2161700) | hint | CONFIG, Game System Settings, Button Display |
| Hades (1145360) | auto | Follows the controller in use |
| No Man's Sky (275850) | auto | Uses the Steam Input API's controller type |
| Stardew Valley (413150) | none + mod | Nexus Mods stardewvalley/mods/381, "Playstation Prompts Mod" |
| Skyrim Special Edition (489830) | none + mod | Nexus Mods skyrimspecialedition/mods/28825, "Playstation 4 Button Icons for SkyUI" |
| Fallout 4 (377160) | none + mod | Nexus Mods fallout4/mods/395, "Playstation 4 Buttons (Ps3 and Ps4) Mod" |
| Resident Evil 2 (883710) | none + mod | Nexus Mods residentevil22019/mods/368, "PlayStation Button Layout" |
| Sonic Mania (584400) | none + mod | GameBanana guis/33337, "PS4 HUD" (needs Mania Mod Loader) |
| Deep Rock Galactic (548430) | none + mod | mod.io drg ps5-controller-button-prompts (needs Mod Integration) |
| Terraria (105600) | none + mod | Terraria forum thread, "Halocaster's Custom Controller Button Styles" |
| Cult of the Lamb (1313140) | none + mod | Thunderstore p1xel8ted Glyph_Override (from the mod examples above) |
| Forza Horizon 5 (1551360, existing) | none + mod | Nexus Mods forzahorizon5/mods/99, linked from PCGamingWiki as the DualShock prompts mod; the page itself returned 403 to the fetch tool, so its exact title is not confirmed |

**Nintendo games in emulators (mod_hint).** Only one source-backed pair was found: Breath of the Wild in Cemu, "PS4 UI Complete - BNP Version" (https://gamebanana.com/mods/33530) and its twin "Xbox One UI Complete - BNP Version" (https://gamebanana.com/mods/33532). Both pages were fetched and the titles and game (Breath of the Wild, Wii U) match; their descriptions say nothing more. They were found through a Digital Trends article on Breath of the Wild mods (https://digitaltrends.com/?p=2751671). Searches for Super Mario Odyssey and other Switch games found no reputable prompt mod, so none was added. Obsydyn only shows the link. It never downloads or installs a mod.

**Emulator glyph options.** No emulator with a documented prompt-style option in its settings file was verified, so no emulator writer was added beyond RetroArch. A limited web search and PCGamingWiki's Cloudflare challenge on bulk queries stopped a wider sweep; the `cargoquery` and `CargoExport` routes are not usable without passing that challenge, which was not attempted.

**Behaviour.**
- Automatic apply runs only for `config-key` and `env` entries. It is refused when the entry says `anticheat: true` or `online: true`, when the game folder holds an anti-cheat file (same list as `filepatch`), and, for settings files, unless the database says `anticheat: false`.
- A settings file is backed up once (`.obsydyn-original`, `configs::write`) before its first change. Changed files are listed in the setting `buttons_log`; "Restore all" puts each back from its backup.
- `filepatch` is never called automatically.
- The library check runs after every scan and on demand; the result is saved as `buttons-check.json` in the app data folder.

## Update 2026-12-13: button helper card, recomps and ports

Read from the projects' own source on GitHub (raw files, 2026-12-13). "Verified" means the key was read in code.

### The helper card (`helper.rs`, `ButtonCard.svelte`, `public/glyphs.js`)
Shown a few seconds after a game starts when its prompts do not match the controller in the hand: the database says the game shows only Xbox or Nintendo prompts (`prompts`, or action `none`), or it is an N64, GameCube or Switch recomp, port or emulator (`system`). It maps by place on the controller (the east button is A in a Switch or GameCube game, Circle on a PlayStation pad) and follows the per-game remap (`remap:<id>`, `remap.rs`). Layouts: Xbox, Switch, N64, GameCube. The setting is `buttons_helper` (default on). It never changes any file.

N64 places follow the default bindings of the N64 recomps: A south, B west, C-left north, C-right east, Z left trigger, L left bumper, R right trigger, Start, the right stick for C
(`Zelda64Recomp/src/game/input.cpp`, `default_n64_controller_mappings`: https://github.com/Zelda64Recomp/Zelda64Recomp/blob/dev/src/game/input.cpp). With a Nintendo style chosen, Obsydyn's own `controls.json` writer moves A and B and C-right as in `buttons.rs`, and the card follows that. GameCube places (A east, B south, X north, Y west, Z on the right bumper, L and R on the triggers) are the usual pad-by-position arrangement, not read from Dolphin's defaults: not verified.

### mkw-recomp (Mario Kart World, native PC recompilation) - verified, written by Obsydyn
- Repo: https://github.com/adriadam10/mkw-recomp. README: "There is no online play"; Controls list "Nintendo, Xbox or PlayStation icons" (https://github.com/adriadam10/mkw-recomp/blob/HEAD/README.md).
- Where it is stored: `mkw.ini` beside the game's program (`find_ini` in `runtime/core/base/cfg.c` puts `mkw.ini` in the executable's folder; https://github.com/adriadam10/mkw-recomp/blob/HEAD/runtime/core/base/cfg.c). Each setting is also an environment variable `MKW_<NAME>` which wins over the file.
- Key: `BUTTON_ICONS`, section `[input]` (`S("BUTTON_ICONS", "input", "auto", "auto|nintendo|xbox|playstation|keyboard", LIVE)`, cfg.c line 132). The file's names are the variable without `MKW_`, any case.
- Values: `auto` (default; follows the last device and the controller's labels), `nintendo`, `xbox`, `playstation`, `keyboard` (`glyphs_kind` in `runtime/ui/glyphs/glyphs.c`: https://github.com/adriadam10/mkw-recomp/blob/HEAD/runtime/ui/glyphs/glyphs.c). Nintendo uses the game's own sheet; Xbox and PlayStation are redrawn.
- Related, not written: `PAD_LAYOUT` (`auto|nintendo|xbox`) decides which physical button confirms.
- Obsydyn writes `BUTTON_ICONS` with the style in force (xbox, playstation or nintendo) into `mkw.ini` when the file exists; it creates nothing. Backed up and restorable like every writer. Marked `anticheat: false`, `online: false` (README).
- Mods: the start screen's Mods page (GameBanana tab, `.zip/.rar/.7z` import); mods that replace files use `romfs/` of the game folder. No mod_hint added: no pack for prompts was found.
- The RecompLauncher id of this port is not confirmed (`mkw-recomp` is used in this app's test fixture); the entry also matches the program name `mkw` and the titles "MKW Recomp" and "Mario Kart World: Recompiled".

### Zelda 64: Recompiled - no prompt setting
Config files `general.json`, `graphics.json`, `controls.json`, `sound.json` (`src/game/config.cpp`: https://github.com/Zelda64Recomp/Zelda64Recomp/blob/dev/src/game/config.cpp). No glyph or prompt style key exists; the PromptFont font (`include/promptfont.h`) draws input names in its own menus only. Obsydyn keeps writing `controls.json` A/B. Mods and texture packs: drag onto the game window, or the Thunderstore community https://thunderstore.io/c/zelda-64-recompiled/ (README). `portable.txt` beside the program keeps config and mods beside it. No prompt pack was found, so no `mod_hint`.

### Ports checked, nothing written
- Ship of Harkinian (https://github.com/HarbourMasters/Shipwright): settings in `shipofharkinian.json` in `~/.local/share/soh/` or beside the program; asset packs `.o2r/.otr` go in the `mods` folder (README). No prompt style option was found in README or file names; not verified in source.
- 2 Ship 2 Harkinian (https://github.com/2ship2harkinian/2ship2harkinian), Starship (https://github.com/HarbourMasters/Starship), SpaghettiKart (https://github.com/HarbourMasters/SpaghettiKart): `.o2r` packs in the `mods` folder (READMEs). No prompt style key found.
- sm64coopdx (https://github.com/coop-deluxe/sm64coopdx): "online multiplayer" per its README, so never changed and not marked offline. sm64ex has no verified key either.
- Perfect Dark port (https://github.com/perfect-dark-pc-port/perfect_dark): controls rebound in `pd.ini` (README); no prompt key checked.
- RecompLauncher catalog names used for matching (https://recomplauncher.com/): zelda64recomp, shipwright, spaghettikart, banjorecomp, ghostship, starfox64recomp, super-mario-64-recomp, drmario64-recomp-plus, wave-race-64-recomp, cv64recomp, mariokart64recomp, goemon64recomp.

### Not verified
Dolphin, Cemu and Ryujinx default pad mappings (the card shows places, the emulator's own profile may differ); the RecompLauncher ids for mkw, 2 Ship, Starship and Perfect Dark; a search of each port's source for a prompt key was partly cut short by the GitHub API rate limit.

## Automatic coverage (2026-12)

- Database: `buttons.json` now holds games from PCGamingWiki's wikitext (Input section: PlayStation prompts, prompt override, Steam Input API/prompts), fetched page by page through its public API (its Cargo bulk queries and exports are closed to scripts, so no bulk dump). Unknown fields were not turned into "Xbox only"; such games get no entry.
- Folder detection (`inputdet.rs`): engine, Rewired/InControl/Unity Input System (file names, IL2CPP metadata), SDL2/3 (`SDL_GameControllerGetType` / `SDL_GetGamepadType` in the main program), XInput, Steam Input (`game_actions_*.vdf`, `steam_input` folder, `SteamAPI_SteamInput_v*` in the main program). Steam's `appinfo.vdf` adds `controller_support` and `steaminputmanifestpath`/`nativesteamcontroller`.
- States: set, ps, steam, likely, hint, helper. Only "set" and "ps" are verified; "likely" is a guess from the libraries.
