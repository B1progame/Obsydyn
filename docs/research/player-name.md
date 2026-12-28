
## Added later: GZDoom and 0 A.D.

- GZDoom: CVar `name` (ZDoom/gzdoom `src/d_netinfo.cpp`), section `[<game>.Player]` (`src/gameconfigfile.cpp`); file places from `src/common/platform/*/i_specialpaths.cpp`.
- 0 A.D.: `playername.singleplayer` in `config/user.cfg` (`gui/gamesetup/Controllers/PlayerAssignmentsController.js`, `gui/pregame/MainMenuItems.js`, places in `source/ps/GameSetup/Paths.cpp`).
- Windows programs on Linux: files are looked for inside the game's Proton/Wine prefix only.
