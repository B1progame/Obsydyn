// Takes the public Firebase web config (the console's snippet, pasted as it is) and writes it where the
// server reads it: worker/.dev.vars for local runs and worker/wrangler.prod.toml (both git-ignored).
//
//   node scripts/setup-login.mjs              paste the snippet, it goes on by itself after the closing }
//   node scripts/setup-login.mjs file.txt     read the snippet from a file
//   node scripts/setup-login.mjs --check      only report what is ready and what is missing
//   node scripts/setup-login.mjs --detect     ask Firebase which providers are switched on, show only those
//   --lang en | --lang de                     language of the messages (default: the system's)
//
// It refuses anything that looks like a secret and never prints what was pasted.
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";

const at = process.argv.indexOf("--lang");
const lang = at >= 0 ? process.argv[at + 1] : Intl.DateTimeFormat().resolvedOptions().locale;
const say = (de, en) => (String(lang).startsWith("de") ? de : en);
/** what was typed besides --lang and its value: a file name or --check / --detect */
const rest = process.argv.slice(2).filter((a, i, all) => a !== "--lang" && all[i - 1] !== "--lang");

const KEYS = {
  apiKey: ["FIREBASE_API_KEY", /^AIza[0-9A-Za-z_-]{35}$/],
  authDomain: ["FIREBASE_AUTH_DOMAIN", /^[a-z0-9-]+\.firebaseapp\.com$/],
  projectId: ["FIREBASE_PROJECT_ID", /^[a-z][a-z0-9-]{4,28}[a-z0-9]$/],
  appId: ["FIREBASE_APP_ID", /^\d+:\d+:web:[0-9a-f]+$/],
};
const SECRET = /private_key|service_account|BEGIN [A-Z ]*PRIVATE KEY|client_?secret|refresh_?token|GOCSPX-|\bgh[pousr]_[A-Za-z0-9]{20,}/i;

export function parseConfig(text) {
  if (SECRET.test(text)) throw new Error(say("GEHEIMNIS ERKANNT: Das ist kein Web-Config-Text. Nichts wurde gespeichert. Füge nur den Block `const firebaseConfig = { ... }` ein. Ein Geheimnis, das du hier eingefügt hast, solltest du beim Anbieter neu erzeugen.",
    "SECRET DETECTED: this is not a web config. Nothing was stored. Paste only the block `const firebaseConfig = { ... }`. Create a new secret at the provider for the one you pasted here."));
  const out = {}, wrong = [];
  for (const [key, [, shape]] of Object.entries(KEYS)) {
    const m = new RegExp(`["']?\\b${key}\\b["']?\\s*[:=]\\s*["']([^"'\\r\\n]*)["']`).exec(text);
    if (!m) wrong.push(say(`${key} fehlt`, `${key} is missing`));
    else if (!shape.test(m[1])) wrong.push(say(`${key} sieht falsch aus`, `${key} looks wrong`));
    else out[key] = m[1];
  }
  if (!wrong.length && out.authDomain !== `${out.projectId}.firebaseapp.com`) wrong.push(say("authDomain passt nicht zu projectId", "authDomain does not match projectId"));
  if (wrong.length) throw new Error(say("Nicht gespeichert: ", "Not stored: ") + wrong.join(", ") + ".");
  return out;
}

const read = (file) => (existsSync(file) ? readFileSync(file, "utf8").replace(/\r\n/g, "\n") : "");

/** sets NAME = "value" inside one TOML table, replacing a commented or earlier line */
function setInTable(toml, table, values) {
  const lines = toml.split("\n");
  const start = lines.findIndex((l) => l.trim() === table);
  if (start < 0) throw new Error(say(`${table} fehlt in wrangler.prod.toml`, `${table} is missing in wrangler.prod.toml`));
  let end = lines.findIndex((l, i) => i > start && /^\s*\[/.test(l));
  if (end < 0) end = lines.length;
  const names = Object.keys(values);
  const body = lines.slice(start + 1, end).filter((l) => !names.some((n) => new RegExp(`^\\s*#?\\s*${n}\\s*=`).test(l)));
  while (body.length && !body.at(-1).trim()) body.pop();
  lines.splice(start + 1, end - start - 1, ...body, ...names.map((n) => `${n} = "${values[n]}"`), "");
  return lines.join("\n");
}

/** the live config: the ignored file, or the committed example until it exists */
const prodToml = (root) => read(join(root, "worker", "wrangler.prod.toml")) || read(join(root, "worker", "wrangler.prod.example.toml"));

export function apply(root, config, providers) {
  const values = Object.fromEntries(Object.entries(KEYS).map(([k, [name]]) => [name, config[k]]));
  if (providers) values.FIREBASE_PROVIDERS = providers.join(",");
  const toml = join(root, "worker", "wrangler.prod.toml");
  // prepare both before writing, so a broken wrangler.toml leaves everything as it was
  const nextToml = setInTable(prodToml(root), "[vars]", values);
  const dev = join(root, "worker", ".dev.vars");
  const kept = read(dev).split("\n").filter((l) => l.trim() && !Object.keys(values).some((n) => l.trim().startsWith(n + "=")));
  writeFileSync(dev, [...kept, ...Object.entries(values).map(([k, v]) => `${k}="${v}"`)].join("\n") + "\n");
  writeFileSync(toml, nextToml);
}

export function status(root) {
  const prod = prodToml(root);
  const dev = read(join(root, "worker", ".dev.vars"));
  const names = Object.values(KEYS).map(([n]) => n);
  const has = (text) => names.every((n) => new RegExp(`^\\s*${n}\\s*=\\s*"[^"]+"`, "m").test(text));
  return [
    [has(dev), say("Anmeldung lokal eingerichtet (worker/.dev.vars)", "Sign-in set up locally (worker/.dev.vars)"), say("Web-Config mit diesem Skript einfügen", "paste the web config with this script")],
    [has(prod), say("Anmeldung für die Veröffentlichung eingerichtet (worker/wrangler.prod.toml)", "Sign-in set up for publishing (worker/wrangler.prod.toml)"), say("Web-Config mit diesem Skript einfügen", "paste the web config with this script")],
    [!prod.includes("PUT-D1-DATABASE-ID-HERE"), say("Cloudflare-Datenbank eingetragen", "Cloudflare database entered"), "node scripts/setup.mjs"],
    [!prod.includes("YOUR-SUBDOMAIN"), say("Website-Adresse eingetragen (RP_ID, ORIGINS)", "Website address entered (RP_ID, ORIGINS)"), "node scripts/setup.mjs"],
  ];
}

function report(root) {
  console.log(say("\nStand:", "\nStatus:"));
  for (const [ok, what, todo] of status(root)) console.log(ok ? say(`  bereit   ${what}`, `  ready    ${what}`) : say(`  fehlt    ${what} -> ${todo}`, `  missing  ${what} -> ${todo}`));
  console.log(say("\nNicht von hier prüfbar (in der Firebase-Konsole): Anbieter eingeschaltet, Domain freigegeben.", "\nCannot be checked from here (Firebase console): providers switched on, domain authorised."));
}

function paste() {
  console.log(say("Füge den Block `const firebaseConfig = { ... };` ein:", "Paste the block `const firebaseConfig = { ... };`:"));
  return new Promise((done) => {
    const rl = createInterface({ input: process.stdin });
    let text = "";
    rl.on("line", (line) => {
      text += line + "\n";
      // stop at the closing brace; a secret file is refused no matter where it ends
      if (/^\s*\};?\s*$/.test(line) || /\{.*apiKey.*appId.*\}|\{.*appId.*apiKey.*\}/.test(line)) rl.close();
    });
    rl.on("close", () => done(text));
  });
}

/** Asks Firebase which social providers answer. Creates nothing and sends no mail. The email link cannot be
 *  asked about this way, it stays as the guide sets it up. */
async function detect(root) {
  const dev = read(join(root, "worker", ".dev.vars"));
  const value = (name) => new RegExp(`^${name}="([^"]+)"`, "m").exec(dev)?.[1];
  const config = Object.fromEntries(Object.entries(KEYS).map(([k, [name]]) => [k, value(name)]));
  if (!config.apiKey) throw new Error(say("Erst die Web-Config einfügen.", "Paste the web config first."));
  const on = [];
  for (const id of ["google", "microsoft", "github"]) {
    const r = await fetch("https://identitytoolkit.googleapis.com/v1/accounts:createAuthUri?key=" + config.apiKey, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ providerId: id + ".com", continueUri: "http://localhost:8787/" }),
    });
    const j = await r.json();
    if (j.authUri) on.push(id);
    else if (!String(j.error?.message).startsWith("OPERATION_NOT_ALLOWED")) throw new Error(say("Firebase antwortet unerwartet: ", "Unexpected answer from Firebase: ") + j.error?.message);
  }
  apply(root, config, [...on, "email"]);
  console.log(say("\nEingeschaltet: ", "\nSwitched on: ") + [...on, say("email (nicht abfragbar)", "email (cannot be asked)")].join(", "));
}

async function main() {
  const root = process.env.OBSYDYN_ONLINE_ROOT ?? resolve(fileURLToPath(import.meta.url), "..", "..");
  const arg = rest[0];
  if (arg === "--detect") await detect(root).catch((e) => { console.error("\n" + e.message); process.exitCode = 1; });
  else if (arg !== "--check") {
    try {
      apply(root, parseConfig(arg ? readFileSync(arg, "utf8") : await paste()));
      console.log(say("\nGespeichert. Diese vier Werte sind öffentlich, keine Geheimnisse.", "\nStored. These four values are public, not secrets."));
    } catch (e) {
      console.error("\n" + e.message);
      process.exitCode = 1;
    }
  }
  report(root);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
