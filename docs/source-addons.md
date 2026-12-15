# Source add-ons

An add-on teaches Obsydyn to find games from a launcher it does not know, with one JSON file and no code.
Put the file in the `sources` folder inside Obsydyn's app data folder (it is created at start). Every `*.json` file
there is one source; it shows up in Find games and Check this PC, and its games get tiles like any other.
A file with a mistake is skipped and the reason is listed.

## Format

```json
{
  "id": "mylauncher",
  "name": "My Launcher",
  "icon": "controller",
  "platforms": ["windows", "linux"],
  "install": "https://example.com/download",
  "scan": [
    { "glob": "{home}/Games/*/game.json", "title": "{json:name}", "exe": "{dir}/{json:exe}", "args": ["--fullscreen"] }
  ]
}
```

- `id`: letters, digits, `-` and `_`; unique. `name`: shown to the person. `icon` and `install` are optional.
- `platforms`: `windows`, `linux`, or empty for both.
- `scan`: rules. Each has a `glob` and says how to start what it finds:
  - `glob`: path segments with `*` and `?` (not case sensitive, `/` or `\`). A match can be a file or a folder.
  - `title`: a template, default `{folder}` (the folder of the match, or the match itself when it is a folder).
  - `exe` (+ `args`): the program. A match whose program does not exist is left out.
  - `link`: instead of `exe`, an address the system opens (`mylauncher://play/{json:id}`).

## Templates

`{dir}` folder of the match, `{file}` the match, `{stem}` its name without extension, `{folder}` name of `{dir}`,
`{json:a.b.0}` a value in the match when it is a JSON file, `{line:Key=}` the text after `Key=` on a line of the match
(INI style), and the variables `{home}`, `{appdata}`, `{localappdata}`, `{programfiles}`, `{programfilesx86}`,
`{programdata}`, `{xdgdata}`, `{xdgconfig}`. Paths use `/`.

## Example 1: games described by JSON files, started by program

```json
{ "id": "indie-hub", "name": "Indie Hub", "platforms": ["windows"],
  "scan": [ { "glob": "{localappdata}/IndieHub/games/*/manifest.json",
              "title": "{json:title}", "exe": "{dir}/{json:launch.exe}", "args": ["{json:launch.arg}"] } ] }
```

## Example 2: a launcher that starts games through its own link

```json
{ "id": "ember", "name": "Ember Launcher", "platforms": ["linux"], "install": "https://example.com/ember",
  "scan": [ { "glob": "{xdgdata}/ember/library/*.ini",
              "title": "{line:Title=}", "link": "ember://run/{line:Id=}" } ] }
```

Games found this way get an id `addon-<id>-<hash of the path>`, so renaming nothing keeps their play time.
Links are opened with the system's link handler; `file:` and `javascript:` links are refused.
