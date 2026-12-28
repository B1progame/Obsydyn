// Makes tests/web-vectors.json with the website's own crypto.ts, so the Rust port is proven against it.
// Run: node tests/gen-vectors.mjs <path to Obsydyn/online/web>
import { writeFileSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { createHash } from "node:crypto";
import { dirname, join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath, pathToFileURL } from "node:url";

const web = resolve(process.argv[2]);
const here = dirname(fileURLToPath(import.meta.url));
const bundle = join(tmpdir(), `obsydyn-web-crypto-${process.pid}.mjs`);
const esbuild = createRequire(join(web, "package.json"))("esbuild");
esbuild.buildSync({ entryPoints: [join(web, "src/lib/crypto.ts")], outfile: bundle, bundle: true, format: "esm", platform: "neutral" });

// deterministic randomness: the web code asks crypto.getRandomValues for the ephemeral key, then the nonce
let queue = [];
const real = crypto.getRandomValues.bind(crypto);
crypto.getRandomValues = (a) => {
  if (!queue.length) return real(a);
  const next = queue.shift();
  if (next.length !== a.length) throw new Error(`unexpected random request ${a.length}`);
  a.set(next);
  return a;
};
const w = await import(pathToFileURL(bundle).href);
const bytes = (label, n) => new Uint8Array(createHash("sha512").update(label).digest().subarray(0, n));
const { x25519 } = createRequire(join(web, "package.json"))("@noble/curves/ed25519");
const key = (label) => { const priv = bytes(label, 32); return { priv, pub: x25519.getPublicKey(priv) }; };

const texts = [
  "", "Hi", JSON.stringify({ t: "text", text: "Servus! Ünïcode 🎮", to: "abc_DEF-123" }),
  "x".repeat(59), "x".repeat(60), "x".repeat(61), "y".repeat(4000),
];
const boxes = texts.map((plaintext, i) => {
  const s = key("sender" + i), r = key("rcpt" + i), eph = bytes("eph" + i, 32), nonce = bytes("nonce" + i, 24);
  queue = [eph, nonce];
  const blob = w.seal(new TextEncoder().encode(plaintext), s, r.pub);
  if (queue.length) throw new Error("the web code did not use the fixed randomness");
  if (new TextDecoder().decode(w.open(blob, r, s.pub)) !== plaintext) throw new Error("round trip");
  return { senderPriv: w.b64url(s.priv), senderPub: w.b64url(s.pub), rcptPriv: w.b64url(r.priv), rcptPub: w.b64url(r.pub), ephPriv: w.b64url(eph), nonce: w.b64url(nonce), plaintext, blob };
});
const pubs = Array.from({ length: 12 }, (_, i) => w.b64url(key("fp" + i).pub));
const safety = [[[0], [1]], [[0, 2, 3], [1, 4]], [[5, 6], [7, 8, 9, 10, 11]], [[2], [2]], [[], [3]]].map(([a, b]) => {
  const mine = a.map((i) => pubs[i]), theirs = b.map((i) => pubs[i]);
  return { mine, theirs, number: w.safetyNumber(mine, theirs) };
});
const checks = pubs.map((k) => ({ key: k, check: w.shortCheck(k) }));
writeFileSync(join(here, "web-vectors.json"), JSON.stringify({ boxes, safety, checks }, null, 1) + "\n");
rmSync(bundle);
console.log(`${boxes.length} boxes, ${safety.length} safety numbers, ${checks.length} checks`);
