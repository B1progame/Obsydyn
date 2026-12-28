// Adds the relay (Cloudflare TURN) that carries calls between networks which allow no direct connection.
//   node scripts/setup-turn.mjs            asks for the key ID and the token, tries them, then stores them
//   --lang en | --lang de                  language of the questions
// What you paste stays invisible, is tried once against Cloudflare and then stored as Worker secrets.
// It is never written to a file and never printed.
import { execSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";

const args = process.argv.slice(2);
const lang = args.includes("--lang") ? args[args.indexOf("--lang") + 1] : Intl.DateTimeFormat().resolvedOptions().locale;
const say = (de, en) => (String(lang).startsWith("de") ? de : en);
const worker = join(import.meta.dirname, "..", "worker");
const fail = (message) => { console.error("\n" + message); process.exit(1); };

if (!existsSync(join(worker, "wrangler.prod.toml"))) fail(say("Deine Website ist noch nicht eingerichtet: node scripts/setup.mjs", "Your site is not set up yet: node scripts/setup.mjs"));

const lines = createInterface({ input: process.stdin })[Symbol.asyncIterator]();
async function askHidden(question) {
  process.stdout.write(question + ": ");
  process.stdin.setRawMode?.(true);
  const { value, done } = await lines.next();
  process.stdin.setRawMode?.(false);
  process.stdout.write("\n");
  if (done || value.includes("\x03")) fail(say("Abgebrochen, nichts wurde gespeichert.", "Cancelled, nothing was stored."));
  return value.replace(/[^\x21-\x7e]/g, "");
}

console.log(say("Einfügen und Enter drücken. Die Eingabe bleibt unsichtbar.\n", "Paste and press Enter. The input stays hidden.\n"));
const id = await askHidden(say("1. Key ID", "1. Key ID"));
const token = await askHidden(say("2. API-Token", "2. API token"));
if (!/^[0-9a-zA-Z_-]{16,64}$/.test(id) || !/^\S{20,300}$/.test(token)) fail(say("Das sieht nicht nach Key ID und API-Token aus. Nichts wurde gespeichert.", "This does not look like a key ID and an API token. Nothing was stored."));

let ok = false, status = 0;
try {
  const r = await fetch(`https://rtc.live.cloudflare.com/v1/turn/keys/${id}/credentials/generate-ice-servers`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify({ ttl: 60 }),
  });
  status = r.status;
  ok = r.ok && JSON.stringify(await r.json()).includes("turn:");
} catch { /* reported below */ }
if (!ok) fail(say(`Cloudflare nimmt ID und Token nicht an (${status || "keine Verbindung"}). Nichts wurde gespeichert. Prüfe, ob beide vollständig und in der richtigen Reihenfolge sind.`,
  `Cloudflare does not accept the ID and token (${status || "no connection"}). Nothing was stored. Check that both are complete and in the right order.`));
console.log(say("ID und Token funktionieren. Speichere sie als Geheimnis ...", "ID and token work. Storing them as secrets ..."));

for (const [name, input] of [["TURN_KEY_ID", id], ["TURN_API_TOKEN", token]])
  execSync(`npx wrangler secret put ${name} --config wrangler.prod.toml`, { cwd: worker, input, stdio: ["pipe", "ignore", "inherit"] });
console.log(say("Fertig. Neue Anrufe und Partys benutzen das Relay ab sofort.", "Done. New calls and parties use the relay from now on."));
process.exit(0);
