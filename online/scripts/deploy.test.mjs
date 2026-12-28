// node --test scripts/deploy.test.mjs   (empty folders, nothing is run or sent)
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";

const script = join(import.meta.dirname, "deploy.mjs");

test("says in both languages that the server is not set up, and runs nothing", () => {
  const root = mkdtempSync(join(tmpdir(), "obs-"));
  mkdirSync(join(root, "worker"));
  for (const [lang, text] of [["de", /Noch nicht eingerichtet/], ["en", /Not set up yet/]]) {
    const r = spawnSync(process.execPath, [script, "--lang", lang], { encoding: "utf8", env: { ...process.env, OBSYDYN_ONLINE_ROOT: root } });
    assert.equal(r.status, 1);
    assert.match(r.stderr, text);
    assert.equal(r.stdout, "");
  }
});
