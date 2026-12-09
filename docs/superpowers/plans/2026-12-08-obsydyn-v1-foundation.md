# Obsydyn v1 Foundation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the first real Obsydyn: a tested Rust core (library, profiles, adapters, launching, saves, limits) and a Tauri + Svelte fullscreen client with the designed look, the control center, Settings, a guided first start, and Remotion-made startup and guide animations. No music yet.

**Architecture:** A Cargo workspace. `obsydyn-core` holds models, SQLite storage and pure logic. `obsydyn-adapters` scans each source and builds launch specs. `app/src-tauri` is a thin Tauri layer that exposes core calls as commands. `app/src` is the Svelte client. The `obsydynd` socket service and the phone remote come later; the Tauri process owns the core for now. Everything platform-specific sits behind small traits so Windows and Bazzite share the core.

**Tech Stack:** Rust 1.100, rusqlite (bundled SQLite), serde, thiserror, tempfile (tests), Tauri 2, Svelte 5 + Vite + TypeScript, Remotion (renders WebM clips).

**Spec:** `docs/superpowers/specs/2026-12-05-obsydyn-design.md`

## Global Constraints

- Bazzite (Linux) first, Windows second; macOS is out. Core code must compile and test on Windows (the dev machine).
- Launch-only: Obsydyn starts games itself and never downloads game files. Minecraft Java (Prism, Lunar) and Bedrock keep their launcher.
- Per-profile: saves, settings, look, sound, top row, favourites, hidden games, play time. Shaders and caches are shared.
- Save swaps always take a dated backup first and keep the last 5 per game.
- Sharing modes per owner and per game: Always allow (default), Ask the owner, Block. Switching profile while a game runs: Block by default.
- Time limit modes: Warn only, Warn then ask the game to quit, Hard stop. Default: 5 minute warning then clean quit.
- Close game: ask the game to quit, offer force after about 10 seconds.
- Top row: default 9 games, between 1 and 20.
- Guests are temporary with a Keep option.
- English and German; every UI string goes through the translation table.
- UI: premium, restrained, drawn icons, no emojis, original look with no Sony assets, no brand logos.
- Nothing about Bazzite behaviour is marked verified until tested on the user's machine (AMD GPU).
- No music in this plan.

## Review Focus

- Empty library and first start: no games, no profiles, no folders yet. Expected: a welcome state, never a blank crash.
- A game folder that disappears or a scan path that does not exist. Expected: the game is marked missing, not deleted, and the scan reports it.
- Two profiles launching the same game one after the other. Expected: each gets its own saves, and play time goes to the right profile.
- A save folder that is missing or empty at swap time. Expected: swap creates it, no error, backup skipped.
- A game that ignores the quit request. Expected: Force appears after 10 seconds, nothing is killed earlier.
- Time limit of 0 or a limit already used up. Expected: launch is refused with a clear reason, not a crash.
- Non-ASCII and very long game names in the UI. Expected: truncated cleanly, search still matches.

---

### Task 1: Workspace and core model

**Files:**
- Create: `Cargo.toml`, `crates/obsydyn-core/Cargo.toml`, `crates/obsydyn-core/src/lib.rs`, `crates/obsydyn-core/src/model.rs`
- Test: `crates/obsydyn-core/src/model.rs` (unit tests)

**Interfaces:**
- Produces: `Source` enum, `GameId(String)`, `Game { id, title, source, exe, args, owner, installed, art_hint }`, `Profile { id, name, kind: ProfileKind, pin: Option<String> }`, `ProfileKind::{Full, Guest{temporary}}`, `SharePolicy::{AlwaysAllow, AskOwner, Block}`.

- [ ] **Step 1: Write the failing test** `game_id_is_stable_and_source_prefixed` asserting `GameId::new(Source::Recomp, "zelda64")` renders as `recomp:zelda64` and equal inputs give equal ids.
- [ ] **Step 2: Run** `cargo test -p obsydyn-core` and confirm it fails (type not defined).
- [ ] **Step 3: Implement** the types above with serde derives.
- [ ] **Step 4: Run** the tests and confirm they pass.

### Task 2: SQLite store

**Files:**
- Create: `crates/obsydyn-core/src/store.rs`
- Test: same file

**Interfaces:**
- Consumes: Task 1 types.
- Produces: `Store::open(path: &Path) -> Result<Store>`, `Store::open_memory()`, `upsert_game(&Game)`, `list_games() -> Vec<Game>`, `mark_missing(&GameId, bool)`, `add_profile(&Profile) -> ProfileId`, `list_profiles()`, `delete_profile(id)`, `record_play(profile, game, secs: u64)`, `play_time(profile, game) -> u64`, `top_row(profile) -> Vec<GameId>` (latest played first, limited by `top_row_limit`), `set_top_row_limit(profile, n)` clamped 1 to 20, `set_setting(profile: Option<ProfileId>, key, value)` and `get_setting`.

- [ ] Tests: `empty_store_lists_nothing`, `play_time_is_per_profile` (two profiles, one game), `top_row_orders_by_latest_play_and_respects_limit`, `top_row_limit_is_clamped_to_1_20`, `missing_game_stays_in_store`, `guest_marked_temporary_can_be_purged`.
- [ ] Implement with rusqlite and a one-shot migration creating tables games, profiles, plays, settings.

### Task 3: Sharing, limits and switch policy (pure logic)

**Files:**
- Create: `crates/obsydyn-core/src/policy.rs`

**Interfaces:**
- Produces: `can_launch(policy_for_game: SharePolicy, requester_is_owner: bool, approved: bool) -> LaunchDecision::{Allow, NeedApproval, Denied(Reason)}`, `check_limit(limit: Option<Duration>, used: Duration, mode: LimitMode) -> LimitState::{Ok, Warn(Duration left), Quit, Hard}`, `can_switch_profile(game_running: bool, allow_switch: bool) -> bool`.

- [ ] Tests: allow by default, block refuses non-owner, ask-owner needs approval then allows, limit 0 refuses launch, warning at 5 minutes left, hard stop mode returns `Hard`, switch blocked while running by default.
- [ ] Implement.

### Task 4: Save swapper

**Files:**
- Create: `crates/obsydyn-core/src/saves.rs`

**Interfaces:**
- Produces: `SaveSwap::new(root: &Path)`, `activate(game: &GameId, from: Option<&ProfileId>, to: &ProfileId, live_dir: &Path) -> Result<()>` moves the live save folder into the leaving profile's store (after a backup), puts the arriving profile's saves in place, creates an empty folder if none; `backups(game, profile) -> Vec<PathBuf>`.

- [ ] Tests (tempfile): `swap_keeps_each_profiles_files_apart`, `backup_is_taken_before_swap`, `only_last_5_backups_kept`, `missing_live_dir_is_created_empty`.
- [ ] Implement with std::fs; backup name is a timestamp.

### Task 5: Adapters

**Files:**
- Create: `crates/obsydyn-adapters/` with `lib.rs`, `fake.rs`, `recomp.rs`, `steam.rs`, `legendary.rs`, `prism.rs`

**Interfaces:**
- Produces: `trait Adapter { fn source(&self) -> Source; fn scan(&self) -> Result<Vec<Game>>; }`, `LaunchSpec { program, args, cwd, env }`, `fn launch_spec(&Game) -> LaunchSpec`.

- [ ] Tests with fake folder trees: `recomp_finds_ports_by_known_executable_names`, `steam_reads_appmanifest_acf_name_and_appid`, `legendary_reads_installed_json`, `prism_lists_instances_from_instance_cfg`, `missing_scan_path_returns_empty_not_error`.
- [ ] Implement each scanner; unknown formats are skipped, never fatal.

### Task 6: Launch and supervision

**Files:**
- Create: `crates/obsydyn-core/src/run.rs`

**Interfaces:**
- Produces: `Runner::start(&LaunchSpec) -> RunHandle`, `RunHandle::request_quit()`, `RunHandle::force_kill()`, `RunHandle::try_wait() -> Option<ExitStatus>`, `RunHandle::elapsed() -> Duration`.

- [ ] Tests: start a short child process and see it exit; `force_kill` ends a sleeping child; elapsed grows.
- [ ] Implement with std::process; quit uses a polite signal on Unix and taskkill without /F on Windows.

### Task 7: Tauri shell and design system

**Files:**
- Create: `app/` (Vite + Svelte + TS), `app/src-tauri/` with commands `list_games`, `list_profiles`, `scan`, `launch`, `settings_get`, `settings_set`
- Create: design tokens, icon set, i18n table (EN, DE)

- [ ] `npm run build` and `cargo build -p obsydyn-app` succeed.
- [ ] Check in the browser: Home, Library, Settings render with real data from fake adapters.

### Task 8: Screens

Home (continue playing, shelves), top row with limit, Library with search, Game page types (standard, Minecraft, recomp, emulator), Minecraft and Modrinth tabs, Media tab, control center overlay with edit mode, Settings (look, sound off for now, controllers, profiles, PC, updates), profile picker and guest creation.

- [ ] Each screen is verified with a browser screenshot and a keyboard and gamepad navigation check.

### Task 9: First start guide

A step-by-step guide with an animated cursor that clicks through profile creation, folder scan, look and the auto start option, with checkboxes for auto start and similar choices.

- [ ] Verify the whole flow completes and writes its settings.

### Task 10: Remotion animations

Remotion project renders the calm startup, the fast startup and guide clips to WebM into `app/public/anim/`.

- [ ] Render succeeds; the app plays each clip and falls back to a code animation if the file is missing.

### Task 11: Packaging notes and manual tests

Bazzite Flatpak sketch, session entry sketch, Windows installer sketch, and a manual test list for the user's machine.

- [ ] Document what is untested.
