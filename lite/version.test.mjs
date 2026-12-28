// The version has one home: [workspace.package] in Cargo.toml. Every other place must say the same.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
const json = (p) => JSON.parse(read(p));
const version = /\[workspace\.package\][^[]*?\nversion = "([^"]+)"/.exec(read("../Cargo.toml"))[1];

test("Lite for Windows takes the workspace version", () => {
  assert.match(read("src-tauri/Cargo.toml"), /^version\.workspace = true/m);
  assert.equal(json("src-tauri/tauri.conf.json").version, undefined, "no second copy of the version");
});

test("Lite for Linux and the app say the workspace version", () => {
  assert.equal(json("electron/package.json").version, version);
  assert.equal(json("electron/package-lock.json").version, version);
  assert.equal(json("electron/package-lock.json").packages[""].version, version);
  assert.equal(json("../app/src-tauri/tauri.conf.json").version, version);
  assert.match(read("flatpak/dev.obsydyn.lite.metainfo.xml"), new RegExp(`<release version="${version.replace("-", "~").replaceAll(".", "\\.")}"`));
});

test("a release tag names the same version", { skip: !process.env.RELEASE_TAG }, () => {
  assert.equal(process.env.RELEASE_TAG, "v" + version);
});
