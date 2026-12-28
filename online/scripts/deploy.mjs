// Publishes Obsydyn Online to YOUR Cloudflare account, as described in worker/wrangler.prod.toml.
//   node scripts/deploy.mjs             build, apply database migrations, upload
//   node scripts/deploy.mjs --dry-run   build and let wrangler check the package, nothing is sent
//   --lang en | --lang de               language of the messages (default: the system's)
// The first time, use node scripts/setup.mjs instead; it also creates the database and the secrets.
import { execSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const root = process.env.OBSYDYN_ONLINE_ROOT ?? join(import.meta.dirname, "..");
const dry = process.argv.includes("--dry-run");
const at = process.argv.indexOf("--lang");
const lang = at >= 0 ? process.argv[at + 1] : Intl.DateTimeFormat().resolvedOptions().locale;
const say = (de, en) => (String(lang).startsWith("de") ? de : en);
const fail = (message) => { console.error("\n" + message); process.exit(1); };

const file = ["wrangler.prod.toml", ...(dry ? ["wrangler.prod.example.toml"] : [])].find((f) => existsSync(join(root, "worker", f)));
if (!file || (!dry && /PUT-D1-DATABASE-ID-HERE|YOUR-SUBDOMAIN/.test(readFileSync(join(root, "worker", file), "utf8").replace(/^\s*#.*$/gm, "")))) {
  fail(say("Noch nicht eingerichtet. Starte zuerst: node scripts/setup.mjs", "Not set up yet. Run first: node scripts/setup.mjs"));
}

const run = (cwd, cmd) => {
  console.log(`\n> (${cwd}) ${cmd}`);
  try { execSync(cmd, { cwd: join(root, cwd), stdio: "inherit" }); }
  catch { fail(say("Dieser Schritt ist fehlgeschlagen, die Meldung steht darüber. Danach wurde nichts mehr ausgeführt.", "This step failed, see the message above. Nothing after it was run.")); }
};
// a freshly unpacked folder has no tools yet
for (const folder of ["web", "worker"]) if (!existsSync(join(root, folder, "node_modules"))) run(folder, "npm ci");
run("web", "npm run build");
if (dry) {
  run("worker", `npx wrangler deploy --dry-run --config ${file}`);
  console.log(say("\nProbelauf beendet: nichts wurde gesendet.", "\nDry run finished: nothing was sent."));
} else {
  run("worker", `npx wrangler d1 migrations apply DB --remote --config ${file}`);
  run("worker", `npx wrangler deploy --config ${file}`);
  console.log(say("\nFertig.", "\nDone."));
}
