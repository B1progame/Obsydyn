// One guided command that puts your own Obsydyn Online on your own Cloudflare account.
//   node scripts/setup.mjs              first time (asks, confirms, then creates and publishes)
//   node scripts/setup.mjs --update     existing server: build, migrate the database, publish
//   node scripts/setup.mjs --dry-run    show every step; nothing is created, written or sent
//   --lang en | --lang de               language of the questions
// Your values go into worker/wrangler.prod.toml (git-ignored). Secrets go to Cloudflare through stdin only.
import { execSync, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";

const root = process.env.OBSYDYN_ONLINE_ROOT ?? join(import.meta.dirname, "..");
const args = process.argv.slice(2);
const dry = args.includes("--dry-run");
const update = args.includes("--update");
const lang = args.includes("--lang") ? args[args.indexOf("--lang") + 1] : Intl.DateTimeFormat().resolvedOptions().locale;
const say = (de, en) => (String(lang).startsWith("de") ? de : en);
const prodFile = join(root, "worker", "wrangler.prod.toml");
const exampleFile = join(root, "worker", "wrangler.prod.example.toml");
const CONFIG = "--config wrangler.prod.toml";

const lines = createInterface({ input: process.stdin })[Symbol.asyncIterator]();
async function ask(question, fallback = "") {
  process.stdout.write(question + (fallback ? ` [${fallback}]` : "") + ": ");
  const { value, done } = await lines.next();
  if (done) fail(say("Keine Eingabe mehr, nichts wurde veröffentlicht.", "No more input, nothing was published."));
  return value.trim() || fallback;
}
/** like ask, but what is typed or pasted is not shown */
async function askHidden(question) {
  process.stdout.write(question + ": ");
  process.stdin.setRawMode?.(true);
  let { value, done } = await lines.next();
  process.stdin.setRawMode?.(false);
  process.stdout.write("\n");
  if (done || value.includes("\x03")) return "";
  while (/[^\x08\x7f][\x08\x7f]/.test(value)) value = value.replace(/[^\x08\x7f][\x08\x7f]/, ""); // backspace
  return value.replace(/[^\x21-\x7e]/g, "");
}
function fail(message) {
  console.error("\n" + message);
  process.exit(1);
}
const step = (text) => console.log(`\n== ${text}`);

/** runs a command in one of the two folders; in a dry run it is only shown */
function run(folder, command, { input, quiet } = {}) {
  console.log(`> (${folder}) ${command}`);
  if (dry) return "";
  const out = execSync(command, { cwd: join(root, folder), input, encoding: "utf8", stdio: [input === undefined ? "inherit" : "pipe", "pipe", "inherit"] });
  if (!quiet) process.stdout.write(out);
  return out;
}

const value = (toml, name) => new RegExp(`^${name}\\s*=\\s*"([^"]*)"`, "m").exec(toml)?.[1] ?? "";
function set(toml, name, to) {
  const line = `${name} = "${to}"`;
  return new RegExp(`^${name}\\s*=`, "m").test(toml) ? toml.replace(new RegExp(`^${name}\\s*=.*$`, "m"), () => line) : toml.trimEnd() + "\n" + line + "\n";
}
const save = (toml) => { if (!dry) writeFileSync(prodFile, toml); };
const unfinished = (toml, name) => /PUT-D1-DATABASE-ID-HERE|YOUR-SUBDOMAIN/.test(value(toml, name)) || !value(toml, name);
function databaseId(name) {
  const list = JSON.parse(run("worker", "npx wrangler d1 list --json", { quiet: true }) || "[]");
  return list.find((d) => d.name === name)?.uuid ?? "";
}
/** the names of the stored secrets; before the very first publish there is no Worker yet, so none */
function firstSecrets() {
  const r = spawnSync(`npx wrangler secret list ${CONFIG}`, { cwd: join(root, "worker"), shell: true, encoding: "utf8" });
  if (r.status === 0) return r.stdout;
  if (/Worker "[^"]*" not found|\[code: 10007\]/.test(r.stdout + r.stderr)) return "";
  fail(r.stderr || r.stdout);
}
function setAddress(toml, address) {
  const host = new URL(address).hostname;
  return set(set(toml, "RP_ID", host), "ORIGINS", `https://${host}`);
}

step(say("Werkzeuge prüfen", "Checking the tools"));
const [major, minor] = process.versions.node.split(".").map(Number); // wrangler 4 asks for 22.19
if (major < 22 || (major === 22 && minor < 19)) fail(say("Node.js 22.19 oder neuer wird gebraucht.", "Node.js 22.19 or newer is needed."));
console.log(`Node.js ${process.versions.node}`);
for (const folder of ["web", "worker"]) if (!existsSync(join(root, folder, "node_modules"))) run(folder, "npm ci");
run("worker", "npx wrangler --version");
if (!dry && /not authenticated/i.test(run("worker", "npx wrangler whoami", { quiet: true }))) fail(say("Bitte zuerst im Ordner worker anmelden: npx wrangler login", "Please sign in first, inside the worker folder: npx wrangler login"));

if (update && !existsSync(prodFile)) fail(say("Noch keine worker/wrangler.prod.toml: starte ohne --update.", "No worker/wrangler.prod.toml yet: run without --update."));
let toml = readFileSync(existsSync(prodFile) ? prodFile : exampleFile, "utf8").replace(/\r\n/g, "\n");
let adminEmails = "", domain = "";
// the owner address may already sit in the ignored local secrets file; it is never shown
const devVars = join(root, "worker", ".dev.vars");
const localAdmin = existsSync(devVars) ? /^ADMIN_EMAILS="?([^"\r\n]*)"?/m.exec(readFileSync(devVars, "utf8"))?.[1] ?? "" : "";

if (!update) {
  step(say("Deine Angaben", "Your values"));
  const name = (await ask(say("Name deines Servers (sehen deine Gäste)", "Name of your server (your guests see it)"), value(toml, "SERVER_NAME"))).replace(/["\\]/g, "").slice(0, 60);
  toml = set(toml, "SERVER_NAME", name);
  if (/PUT-D1-DATABASE-ID-HERE/.test(value(toml, "database_id"))) {
    const random = "hub-" + randomBytes(4).toString("hex");
    const worker = (await ask(say("Technischer Name (steht in der Adresse, nimm nichts Persönliches)", "Technical name (part of the address, use nothing personal)"), value(toml, "name") === "obsydyn-online" ? random : value(toml, "name"))).toLowerCase();
    if (!/^[a-z0-9][a-z0-9-]{2,40}$/.test(worker)) fail(say("Nur a-z, 0-9 und Bindestrich, 3 bis 41 Zeichen.", "Only a-z, 0-9 and hyphen, 3 to 41 characters."));
    toml = set(toml, "name", worker);
  }
  adminEmails = await ask(localAdmin
    ? say("E-Mail für die Besitzer-Rechte (leer = die aus .dev.vars)", "E-mail for the owner role (empty = the one in .dev.vars)")
    : say("Deine E-Mail für die Besitzer-Rechte (Google oder E-Mail-Link; leer = überspringen)", "Your e-mail for the owner role (Google or e-mail link; empty = skip)")) || localAdmin;
  if (adminEmails && !adminEmails.split(",").every((x) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(x.trim()))) fail(say("Das sieht nicht nach einer E-Mail-Adresse aus.", "That does not look like an e-mail address."));
  domain = (await ask(say("Eigene Domain, z. B. online.example.com (leer = kostenlose workers.dev-Adresse)", "Own domain, e.g. online.example.com (empty = free workers.dev address)"))).replace(/^https?:\/\//, "").replace(/\/.*$/, "").toLowerCase();
  if (domain && !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(domain)) fail(say("Das ist keine Domain.", "That is not a domain."));
  if (domain) {
    toml = setAddress(toml, `https://${domain}`);
    if (!/^routes\s*=/m.test(toml)) toml = toml.replace("[assets]", () => `routes = [{ pattern = "${domain}", custom_domain = true }]\n\n[assets]`);
  }
}

step(say("Was jetzt passiert", "What happens now"));
console.log(say(
  "1. Website bauen\n2. Datenbank in deinem Cloudflare-Konto anlegen (falls noch keine da ist)\n3. Datenbank-Migrationen anwenden\n4. Geheimnisse setzen (Startcode, Besitzer-E-Mail), noch bevor die Seite erreichbar ist\n5. Server und Website veröffentlichen (danach ist sie im Internet erreichbar)",
  "1. Build the website\n2. Create the database in your Cloudflare account (if there is none yet)\n3. Apply the database migrations\n4. Set the secrets (start code, owner e-mail), before the site is reachable\n5. Publish server and website (from then on it is on the internet)",
));
if (!dry && !/^(ja|j|yes|y)$/i.test(await ask(say("Jetzt wirklich online stellen? (ja/nein)", "Really put it online now? (yes/no)")))) fail(say("Abgebrochen, nichts wurde veröffentlicht.", "Stopped, nothing was published."));

step(say("Website bauen", "Building the website"));
run("web", "npm run build");

step(say("Datenbank", "Database"));
if (unfinished(toml, "database_id")) {
  const name = value(toml, "database_name");
  let id = dry ? "" : databaseId(name);
  if (!id) {
    run("worker", `npx wrangler d1 create ${name}`);
    if (!dry) id = databaseId(name);
  }
  if (!dry && !id) fail(say("Die Datenbank-ID wurde nicht gefunden.", "The database id was not found."));
  if (id) toml = set(toml, "database_id", id);
} else console.log(say("Schon eingetragen.", "Already set."));
save(toml);
run("worker", `npx wrangler d1 migrations apply DB --remote ${CONFIG}`);

step(say("Geheimnisse", "Secrets"));
const existing = dry || update ? "" : firstSecrets();
let startCode = "";
if (!update) {
  if (!existing.includes("BOOTSTRAP_INVITE")) {
    startCode = randomBytes(18).toString("base64url");
    run("worker", `npx wrangler secret put BOOTSTRAP_INVITE ${CONFIG}`, { input: startCode });
  }
  if (adminEmails) run("worker", `npx wrangler secret put ADMIN_EMAILS ${CONFIG}`, { input: adminEmails });
  const set = dry ? "BOOTSTRAP_INVITE" : run("worker", `npx wrangler secret list ${CONFIG}`, { quiet: true });
  if (!set.includes("BOOTSTRAP_INVITE")) fail(say("Der Startcode wurde nicht gespeichert, deshalb wird nichts veröffentlicht.", "The start code was not stored, so nothing gets published."));
} else console.log(say("Bleiben wie sie sind.", "Left as they are."));

step(say("Veröffentlichen", "Publishing"));
const out = run("worker", `npx wrangler deploy ${CONFIG}`);
let address = value(toml, "ORIGINS").split(",")[0];
if (unfinished(toml, "ORIGINS")) {
  const found = /https:\/\/[a-z0-9.-]+\.workers\.dev/i.exec(out)?.[0];
  if (!dry && !found) fail(say("Adresse nicht erkannt: trage RP_ID und ORIGINS in worker/wrangler.prod.toml ein und starte --update.", "Address not recognised: put RP_ID and ORIGINS into worker/wrangler.prod.toml and run --update."));
  if (found) {
    address = found;
    toml = setAddress(toml, found);
    save(toml);
  }
  console.log(say("Die Adresse steht jetzt fest, es wird noch einmal veröffentlicht.", "The address is known now, publishing once more."));
  run("worker", `npx wrangler deploy ${CONFIG}`);
}

// the key that signs Web Push wake-ups; made once, also added to an existing server
if (!(dry ? "" : run("worker", `npx wrangler secret list ${CONFIG}`, { quiet: true })).includes("VAPID_PRIVATE_JWK")) {
  const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign"]);
  const jwk = await crypto.subtle.exportKey("jwk", pair.privateKey);
  run("worker", `npx wrangler secret put VAPID_PRIVATE_JWK ${CONFIG}`, { input: JSON.stringify(jwk) });
}

// optional: a relay for calls between networks that allow no direct connection
if (!(dry ? "" : run("worker", `npx wrangler secret list ${CONFIG}`, { quiet: true })).includes("TURN_API_TOKEN")) {
  step(say("Relay für Anrufe (TURN, freiwillig)", "Relay for calls (TURN, optional)"));
  console.log(say("Ohne Relay scheitern Anrufe in manchen Mobilfunk-, Schul- und Firmennetzen. Schlüssel anlegen: Cloudflare-Dashboard, Realtime, TURN. Leer lassen = überspringen, später jederzeit nachholbar.",
    "Without a relay, calls fail in some mobile, school and office networks. Create a key: Cloudflare dashboard, Realtime, TURN. Leave empty to skip; you can add it any time."));
  const keyId = await askHidden(say("TURN-Key-ID (Eingabe bleibt unsichtbar)", "TURN key ID (input stays hidden)"));
  const token = keyId ? await askHidden(say("TURN-API-Token (Eingabe bleibt unsichtbar)", "TURN API token (input stays hidden)")) : "";
  if (keyId && token) {
    run("worker", `npx wrangler secret put TURN_KEY_ID ${CONFIG}`, { input: keyId });
    run("worker", `npx wrangler secret put TURN_API_TOKEN ${CONFIG}`, { input: token });
  }
}

if (dry) console.log(say("\nProbelauf beendet: nichts wurde angelegt, gespeichert oder gesendet.", "\nDry run finished: nothing was created, saved or sent."));
else {
  console.log(say(`\nFertig. Deine Seite: ${address}`, `\nDone. Your site: ${address}`));
  if (startCode) console.log(say(`Startcode für das erste Konto (nur jetzt sichtbar): ${startCode}`, `Start code for the first account (shown only now): ${startCode}`));
  console.log(say("Freiwillig, Anmeldung mit Google oder E-Mail-Link: docs/wiki/Online-Einrichten.md", "Optional, sign-in with Google or e-mail link: docs/wiki/Online-Setup.md"));
}
process.exit(0);
