# Translating Obsydyn

Each language is one file in `app/src/lang`. No code has to change to add one: the app offers whatever is
there and shows how much of it is done. A text that is missing or broken appears in English.

## Add a language

1. Copy `app/src/lang/de.json` to a new file named after the language: `sv.json`, or with a region where it
   matters: `pt-BR.json`. (German is the reference: it is kept complete.)
2. Set the first lines:

   ```json
   {
    "@@name": "Svenska",
    "@@review": "machine",
   ```

   `@@name` is the language's name in that language; without it the file is not offered.
   `@@review` is `"machine"` while no native speaker has looked at the texts. Remove the line afterwards.
3. Translate the text on the **right**. The text on the left is the English original and the key: never
   change it. Entries whose key starts with `@` (such as `@tab.home`) are short names for one place; the part
   after `@` says which.
4. Check your work, in the folder `app`:

   ```
   node tools/langcheck.mjs sv
   ```

   It prints the share that is done, every missing text and every broken one.

## Rules for a good translation

- Keep every `{0}`, `{1}` exactly as it is. They are replaced by numbers or names; you may change their order.
  A text with a lost or added placeholder is not used.
- Keep buttons short. Try to stay close to the English length; the screen must fit at 1280 x 720.
- Simple words, friendly, speaking to one person.
- Do not translate names: Obsydyn, Steam, Epic Games, GOG, Minecraft, Proton, MangoHud.
- Use the words your platform uses for keys and controller buttons.
- A key may not be empty. Leave a text out if you are not sure; English shows instead.

## For developers

New texts are written in English in the code (`tr('…')`, `tf('… {0}', x)`, or plain text in a `.svelte`
file). `node tools/texts.js de` lists what German still lacks. `npm test` fails on a language file that is
not valid, has no `@@name`, or has a broken placeholder.

Three small places are outside the language files because they are shown before or without the app:
the first language step (`src/lib/setup/copy.ts`), the phone page (`src-tauri/src/phone.html`) and the
message after an automatic step back to an older version (`src-tauri/src/guard.rs`). They fall back to English.
