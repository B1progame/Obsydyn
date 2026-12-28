import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import TEXTS from "./texts.mjs";
import { pick } from "./lang.mjs";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");

test("every sentence of the shell is there in every language", () => {
  const wanted = new Set();
  const sources = (dir, end) => readdirSync(new URL(dir, import.meta.url)).filter((name) => name.endsWith(end) && !name.includes(".test.")).map((name) => dir + name);
  for (const file of [...sources("../src-tauri/src/", ".rs"), ...sources("../electron/", ".mjs")])
    for (const [, en] of read(file).matchAll(/\bsay\(\s*"(?:[^"\\]|\\.)*",\s*("(?:[^"\\]|\\.)*")\s*\)/g)) wanted.add(JSON.parse(en));
  const page = /en: \{([\s\S]*?)\},\s*\n\s*de:/.exec(read("./app.js"))[1];
  for (const [, en] of page.matchAll(/\w+: ("(?:[^"\\]|\\.)*")/g)) wanted.add(JSON.parse(en));
  assert.ok(wanted.size > 35);
  assert.equal(Object.keys(TEXTS).length, 8);
  for (const [lang, table] of Object.entries(TEXTS)) {
    assert.deepEqual([...wanted].filter((en) => !table[en]), [], lang + " lacks");
    assert.deepEqual(Object.keys(table).filter((en) => !wanted.has(en)), [], lang + " has too much");
  }
});

test("the website's choice wins over the system", () => {
  assert.equal(pick("", ["pt-BR"]), "pt-BR");
  assert.equal(pick("", ["pt-PT"]), "pt");
  assert.equal(pick("tr", ["de-DE"]), "tr");
  assert.equal(pick("", ["sv", "nl-BE"]), "nl");
  assert.equal(pick("xx", ["ja"]), "en");
});
