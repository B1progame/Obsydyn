# Contributing to Obsydyn

Thanks for looking. Obsydyn is made by one person, so small, focused changes get reviewed fastest. Bug reports with a log and translations are the most useful things you can send.

## Before you start

- Read the [license](LICENSE). Obsydyn is source-available: you may fork it to prepare changes you offer back. By opening a pull request you give the project owner the right to use and relicense your change as part of Obsydyn (section 3 of the license). If that is not acceptable, please do not send code.
- For anything bigger than a fix, open an issue first so we agree on the shape. The [roadmap](ROADMAP.md) and [ideas](docs/IDEAS.md) show what is already planned.
- Security problems: do not open a public issue. See [SECURITY.md](SECURITY.md).
- Be kind. Everyone follows the [Code of Conduct](CODE_OF_CONDUCT.md).

## Report a bug

Use the [bug report form](https://github.com/B1progame/Obsydyn/issues/new?template=bug_report.yml). The facts that matter most: your operating system, the Obsydyn version (Settings, About), the controller you use, and what you expected versus what happened. A screenshot helps. Do not post anything private; Obsydyn logs never need your account names.

## Build

You need Rust (stable), Node 20 or newer, and:

- **Windows:** WebView2 (part of Windows 11) and the MSVC build tools.
- **Linux:** the Tauri 2 dependencies (`webkit2gtk-4.1`, `libayatana-appindicator`, `librsvg`).

```sh
cd app
npm install
npm run dev          # the interface in a browser at http://127.0.0.1:5173, with sample data
npx tauri dev        # the real app
npx tauri build      # installer or packages in target/release/bundle
```

Checks to run before a pull request:

```sh
cargo test --workspace      # from the repository root
cd app && npx svelte-check  # interface type checks, 0 errors and 0 warnings expected
```

CI runs the Rust checks on Ubuntu 22.04 and Windows for every push and pull request.

More: [wiki, Building](docs/wiki/Building.md) and [Packaging and testing](docs/PACKAGING-AND-TESTING.md).

## Where things live

| Folder | What it holds |
| --- | --- |
| `crates/obsydyn-core` | profiles, settings, play time (SQLite) |
| `crates/obsydyn-adapters` | one adapter per launcher: finds games and how to start them |
| `app/src-tauri` | the native app: windows, launching, captures, controllers, updates |
| `app/src` | the interface, Svelte 5 |
| `app/src/lang` | translations |
| `packaging` | Flatpak manifest and the Bazzite install script |

A new launcher belongs in `crates/obsydyn-adapters`, with a fake library in its tests so it runs without the real launcher installed.

## Translate Obsydyn

Languages live in `app/src/lang`: `de.json`, `es.json`, `fr.json`, `it.json`, `pl.json` and `pt.json`. English is the source: the English sentence itself is the key, and the value is your translation.

```json
{
  "Add a website": "Website hinzufügen",
  "{0} new free games": "{0} neue kostenlose Spiele"
}
```

Rules:

- Keep placeholders such as `{0}` exactly as they are, and in a position that reads naturally.
- Keep names (Steam, Epic, GOG, Obsydyn, game titles) untranslated.
- Use plain, short sentences. The interface is read from a sofa, on a TV.
- No emoji.
- To list missing texts for a language, run `node tools/texts.js de` inside `app/` (replace `de`). Note that it does not yet see text written as a string literal in braces, so also search for untranslated words by eye.
- A new language: copy `de.json`, translate it, and mention it in your pull request. A small change to the language list is needed in the interface; we will help.

## Code style

- **Rust:** `cargo fmt` and no new warnings from `cargo clippy` where the project already passes. Prefer a small function over a large one. Keep per-OS code behind the platform traits in `obsydyn-core`, so the core stays platform-neutral.
- **Svelte and TypeScript:** Svelte 5 runes, strict TypeScript, no new `any`. All visible text goes through the translation helper; the English text is the key.
- **Look:** premium and restrained. No emoji, no stock icon sets; icons are drawn and live in the app's icon component. Every control must be reachable with a controller and show a visible focus state.
- **Honest data:** no fake numbers, no demo games, nothing shown that the app cannot back with real data. Empty, loading and error states are part of every screen.
- **Comments** explain why, not what. Plain words, short sentences.
- **Sounds:** fixed pitch, no random pitch.

## Pull requests

- One change per pull request, and say what changed and why.
- Describe how you tested it. If it touches a controller, a Linux feature or a store, say what hardware or account you used, and what you could not test.
- Do not include screenshots that show your real names, paths or account details.
- The pull request template lists the checks.

Thank you.
