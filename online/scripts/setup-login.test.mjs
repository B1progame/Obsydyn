// node --test scripts/setup-login.test.mjs   (fake values only, works on a copy)
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, copyFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";

const script = join(import.meta.dirname, "setup-login.mjs");
const fake = `// Your web app's Firebase configuration
const firebaseConfig = {
  apiKey: "AIza${"A".repeat(35)}",
  authDomain: "fake-proj-1.firebaseapp.com",
  projectId: "fake-proj-1",
  storageBucket: "fake-proj-1.firebasestorage.app",
  messagingSenderId: "123456789012",
  appId: "1:123456789012:web:abc123def456"
};
`;
function copy() {
  const root = mkdtempSync(join(tmpdir(), "obs-"));
  mkdirSync(join(root, "worker"));
  copyFileSync(join(import.meta.dirname, "..", "worker", "wrangler.prod.example.toml"), join(root, "worker", "wrangler.prod.example.toml"));
  writeFileSync(join(root, "worker", ".dev.vars"), 'OTHER="kept"\n');
  return root;
}
const run = (root, input, args = [], lang = "de") => spawnSync(process.execPath, [script, ...args, "--lang", lang], { input, encoding: "utf8", env: { ...process.env, OBSYDYN_ONLINE_ROOT: root } });
const file = (root, name) => readFileSync(join(root, "worker", name), "utf8");

test("writes the pasted snippet for local and deployed use, twice without duplicates", () => {
  const root = copy();
  for (let i = 0; i < 2; i++) {
    const r = run(root, fake);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /bereit\s+Anmeldung für die Veröffentlichung/);
  }
  const toml = file(root, "wrangler.prod.toml");
  assert.equal(toml.match(/^FIREBASE_PROJECT_ID = "fake-proj-1"$/gm).length, 1);
  assert.ok(toml.indexOf('FIREBASE_APP_ID = "1:') > toml.indexOf("[vars]"));
  assert.match(file(root, ".dev.vars"), /OTHER="kept"/);
  assert.equal(file(root, ".dev.vars").match(/FIREBASE_API_KEY/g).length, 1);
});

test("refuses secrets and never echoes them", () => {
  for (const bad of ['{"type": "service_account", "private_key": "-----BEGIN PRIVATE KEY-----SEKRET"}', fake + '\nclientSecret: "SEKRET"\n}', "client_secret=SEKRET\n}", 'x = "GOCSPX-SEKRET"\n}']) {
    const root = copy();
    
    writeFileSync(join(root, "in.txt"), bad);
    const r = run(root, "", [join(root, "in.txt")]);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /GEHEIMNIS/);
    assert.doesNotMatch(r.stdout + r.stderr, /SEKRET/);
    assert.equal(existsSync(join(root, "worker", "wrangler.prod.toml")), false);
    assert.equal(existsSync(join(root, "worker", ".dev.vars")) && /FIREBASE/.test(file(root, ".dev.vars")), false);
  }
});

test("rejects wrong or missing values", () => {
  for (const bad of [fake.replace("AIza", "XXXX"), fake.replace('projectId: "fake-proj-1",', ""), fake.replace("fake-proj-1.firebaseapp.com", "evil.example.com"), fake.replace("fake-proj-1.firebaseapp.com", "other-proj.firebaseapp.com")]) {
    const root = copy();
    const r = run(root, bad);
    assert.equal(r.status, 1, bad);
    assert.doesNotMatch(file(root, ".dev.vars"), /FIREBASE/);
  }
});

test("says the same in English", () => {
  const ok = run(copy(), fake, [], "en");
  assert.match(ok.stdout, /Stored\./);
  assert.match(ok.stdout, /ready\s+Sign-in set up for publishing/);
  assert.match(ok.stdout, /missing\s+Cloudflare database entered/);
  assert.doesNotMatch(ok.stdout, /bereit|fehlt|Gespeichert/);
  const secret = run(copy(), "client_secret=SEKRET\n}", [], "en");
  assert.match(secret.stderr, /SECRET DETECTED/);
  assert.match(run(copy(), fake.replace("AIza", "XXXX"), [], "en").stderr, /Not stored: apiKey looks wrong/);
  assert.match(run(copy(), "", ["--check"], "en").stdout, /Status:/);
});
