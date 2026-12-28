// Game night, weekly tasks and favourite achievements in a real browser against a throwaway server of its own:
// two friends, a third who gets blocked and a fourth whose parents locked things.
//   cd web && npm run build, then: node scripts/plans-check.mjs   (PORT, DIST, ENVFILE are optional)
import puppeteer from "puppeteer-core";
import { execSync, spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const PORT = Number(process.env.PORT ?? 8970);
const BASE = `http://localhost:${PORT}`;
const root = join(import.meta.dirname, "..");
const worker = join(root, "worker");
const DIST = process.env.DIST ?? join(root, "web", "dist");
const OUT = join(root, "..", "review", "online", "shots8");
mkdirSync(OUT, { recursive: true });
const state = mkdtempSync(join(tmpdir(), "obsydyn-plans-"));
// a file of our own, so that no local secrets are read
const envFile = process.env.ENVFILE ?? join(state, "test.env");
if (!process.env.ENVFILE) writeFileSync(envFile, "BOOTSTRAP_INVITE=dev-bootstrap-invite\nRP_ID=localhost\n");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let passed = 0;
const fails = [];
const check = (ok, msg) => { if (ok) passed++; else fails.push(msg); console.log(ok ? "ok  " : "FAIL", msg); };

const d1 = (args) => execSync(`npx wrangler d1 ${args} --local --persist-to "${state}"`, { cwd: worker, stdio: "pipe", env: { ...process.env, CI: "1" } });
d1("migrations apply DB");
const server = spawn(`npx wrangler dev --local --persist-to "${state}" --port ${PORT} --inspector-port ${PORT + 700} --assets "${DIST}" --env-file "${envFile}" --var ORIGINS:${BASE}`, { cwd: worker, shell: true, stdio: "ignore" });
const stop = () => { try { process.platform === "win32" ? execSync(`taskkill /pid ${server.pid} /t /f`, { stdio: "ignore" }) : server.kill(); } catch { /* gone */ } };
process.on("exit", stop);
for (let i = 0; ; i++) {
  try { if ((await fetch(BASE + "/api/health")).ok) break; } catch { /* starting */ }
  if (i > 90) { console.error("The test server did not start."); process.exit(2); }
  await sleep(1000);
}

const browser = await puppeteer.launch({ executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe", headless: true, args: ["--mute-audio", "--no-first-run"] });
async function user(name) {
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  await page.setViewport({ width: 1280, height: 800 });
  await page.evaluateOnNewDocument(() => { try { localStorage.setItem("lang", "de"); } catch {} });
  page.on("pageerror", (e) => fails.push(name + " pageerror: " + e.message));
  page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource|Push API in incognito|WebSocket/.test(m.text())) fails.push(name + " console: " + m.text()); });
  const cdp = await page.createCDPSession();
  await cdp.send("WebAuthn.enable");
  await cdp.send("WebAuthn.addVirtualAuthenticator", { options: { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } });
  return { page, ctx, name };
}
const text = (u) => u.page.evaluate(() => document.body.innerText);
const until = async (fn, ms = 12000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await fn()) return true; await sleep(250); } return false; };
const sees = (u, re, ms) => until(async () => re.test(await text(u)), ms);
const clickText = async (u, sel, re) => {
  const ok = await until(() => u.page.evaluate((s, r) => { const el = [...document.querySelectorAll(s)].find((e) => !e.disabled && new RegExp(r, "i").test(e.textContent.trim())); if (el) { el.click(); return true; } return false; }, sel, re));
  if (!ok) throw new Error(u.name + ": no element " + sel + " " + re);
};
const go = async (u, hash) => { await u.page.evaluate((h) => { location.hash = h; }, hash); await sleep(900); };
const reload = async (u, hash) => { await go(u, hash); await u.page.reload({ waitUntil: "networkidle0" }); await u.page.waitForSelector(".dock"); await sleep(600); };
const api = (u, method, path, body) => u.page.evaluate(async (m, p, b) => { const r = await fetch(p, { method: m, headers: { "content-type": "application/json" }, body: b ? JSON.stringify(b) : undefined }); return { status: r.status, json: await r.json().catch(() => null) }; }, method, path, body);
const shot = async (u, name) => {
  for (const [w, h, tag] of [[390, 844, "phone"], [1280, 800, "desk"]]) {
    await u.page.setViewport({ width: w, height: h }); await sleep(800);
    await u.page.screenshot({ path: join(OUT, `${name}-${tag}.png`) });
    check(await u.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${name}: nothing sticks out at ${w} wide`);
  }
};
const openNights = async (u, conv) => {
  await go(u, "#/chats/" + conv);
  await u.page.waitForSelector(".nights-btn");
  if (!(await u.page.$(".nights-drawer"))) await u.page.click(".nights-btn");
  await u.page.waitForSelector(".nights-drawer .nights");
};

async function register(u, username, invite, display) {
  await u.page.goto(BASE + "/", { waitUntil: "networkidle0" });
  await clickText(u, "a", "Konto erstellen");
  await u.page.waitForSelector("#u");
  await u.page.type("#u", username);
  await u.page.type("#d", display);
  await u.page.click(".auth-card button.primary");
  await u.page.waitForSelector("#i");
  await u.page.type("#i", invite);
  await u.page.click(".auth-card button.primary");
  await u.page.waitForSelector(".auth-who");
  await u.page.click(".auth-card button.primary");
  await u.page.waitForSelector(".dock", { timeout: 15000 });
  await u.page.waitForSelector("dialog[open] .sheet", { timeout: 4000 }).then(() => u.page.keyboard.press("Escape")).catch(() => {}); // the first-run notes
  u.id = (await api(u, "GET", "/api/me")).json.user.id;
}

const anna = await user("anna");
await register(anna, "anna", "dev-bootstrap-invite", "Anna");
const others = [];
for (const [key, name] of [["benno", "Ben"], ["cleo", "Cleo"], ["dora", "Dora"]]) {
  const u = await user(key);
  await register(u, key, (await api(anna, "POST", "/api/admin/invites", { approve: false })).json.code, name);
  await api(anna, "POST", "/api/friends/request", { username: key });
  await api(u, "POST", "/api/friends/respond", { userId: anna.id, accept: true });
  others.push(u);
}
const [ben, cleo, dora] = others;
for (const u of [anna, ben, cleo, dora]) await reload(u, "#/home");

// ---- game night ------------------------------------------------------------
await openNights(anna, ben.id);
await clickText(anna, ".nights button", "Spielabend vorschlagen");
await anna.page.waitForSelector("dialog[open] .plan-form");
const inputs = await anna.page.$$(".plan-form input");
await inputs[1].type("Freitagsrunde");
await inputs[2].type("Rocket League");
await inputs[3].type("<b>Portal 2</b>");
await inputs[5].type("Snacks bringt jeder selbst mit");
await shot(anna, "01-neuer-spielabend");
await anna.page.focus(".plan-form input:nth-of-type(1)");
await clickText(anna, ".plan-form button", "Vorschlagen");
check(await sees(anna, /Freitagsrunde/), "the proposer sees the plan");
await openNights(ben, anna.id);
check(await sees(ben, /Freitagsrunde[\s\S]*Rocket League[\s\S]*<b>Portal 2<\/b>/), "the friend can open it; markup stays text");
await clickText(ben, ".nights .seg button", "^Dabei$");
check(await sees(anna, /Ben\s*Dabei/), "the answer arrives live");
await shot(anna, "02-spielabend-mit-antwort");
await shot(ben, "03-spielabend-freund");
const stored = d1(`execute DB --json --command "SELECT copies FROM plans"`).toString();
check(!/Freitagsrunde|Rocket/.test(stored), "the server holds no readable title or game");

// keyboard: the sheet opens with focus inside, Escape closes it
await anna.page.setViewport({ width: 1280, height: 800 });
await anna.page.focus(".nights > .btn");
await anna.page.keyboard.press("Enter");
await anna.page.waitForSelector("dialog[open] .plan-form");
check(await anna.page.evaluate(() => !!document.activeElement.closest("dialog")), "keyboard: focus is in the sheet");
await anna.page.keyboard.press("Escape");
check(await until(async () => !(await anna.page.$("dialog[open]"))), "keyboard: Escape closes it");

// ---- a block ---------------------------------------------------------------
await openNights(cleo, anna.id);
await api(anna, "POST", "/api/blocks", { userId: cleo.id });
await clickText(cleo, ".nights button", "Spielabend vorschlagen");
await cleo.page.waitForSelector("dialog[open] .plan-form");
await (await cleo.page.$$(".plan-form input"))[1].type("Von Cleo");
await clickText(cleo, ".plan-form button", "Vorschlagen");
check(await sees(cleo, /Von Cleo/), "blocked: it looks sent");
await reload(anna, "#/home");
check(!(await api(anna, "GET", "/api/plans")).json.plans.some((p) => p.conv === cleo.id), "blocked: nothing reaches the one who blocked");

// ---- weekly tasks ----------------------------------------------------------
await go(anna, "#/quests");
await clickText(anna, "button", "Wochenaufgaben einschalten");
await anna.page.waitForSelector(".columns .panel h2");
await clickText(anna, "button", "Freunde einladen");
await anna.page.waitForSelector("dialog[open] .choose");
check(!(await anna.page.evaluate(() => document.querySelector(".choose").textContent.includes("Cleo"))), "a blocked person cannot be invited");
await clickText(anna, ".choose button", "Ben");
await clickText(anna, "dialog button.primary", "Einladen");
check(await sees(anna, /Runde von Anna/), "the circle is there");
await go(ben, "#/quests");
await clickText(ben, "button", "Wochenaufgaben einschalten");
check(await sees(ben, /Anna lädt dich in eine Runde ein/), "the friend sees the invitation");
await shot(ben, "04-einladung");
await clickText(ben, "button", "^Mitmachen$");
check(await sees(ben, /Runde von Anna/), "joined");
await clickText(ben, "button", "Geschafft");
check(await sees(anna, /1 von 2 hat die Aufgabe geschafft/), "joint progress arrives at the other");
await shot(anna, "05-wochenaufgaben");
await shot(ben, "06-wochenaufgaben-freund");

// ---- favourite achievements -----------------------------------------------
// What the PC app sends: a second device of Anna's, linked like the app, seals its list for the browser.
async function seedList(u) {
  const { generateKeyPair, seal, b64url, fromB64url } = await import("../web/src/lib/crypto.ts");
  const key = generateKeyPair();
  const post = async (path, body, token) => (await fetch(BASE + path, { method: path.startsWith("/api/showcase") ? "PUT" : "POST", headers: { "content-type": "application/json", origin: BASE, ...(token ? { authorization: "Bearer " + token } : {}) }, body: JSON.stringify(body) })).json();
  const start = await post("/api/app/device/start", { devicePub: b64url(key.pub), label: "Test-PC" });
  await api(u, "POST", "/api/devices/link", { code: start.userCode, approve: true });
  await sleep(5500);
  const got = await post("/api/app/device/token", { deviceCode: start.deviceCode });
  if (got.status !== "ok") return false;
  const devices = (await api(u, "GET", "/api/me")).json.devices.filter((d) => d.id !== got.deviceId);
  const items = Array.from({ length: 9 }, (_, i) => ({ name: "Erfolg " + (i + 1), game: i % 2 ? "Celeste" : "Portal 2", at: Date.now() - i * 1000 }));
  const plain = new TextEncoder().encode(JSON.stringify({ t: "mytrophies", v: 1, items }));
  const sent = await post("/api/showcase/list", { copies: devices.map((d) => ({ device: d.id, blob: seal(plain, key, fromB64url(d.pub)) })) }, got.token);
  return sent.ok === true;
}
const seeded = await seedList(anna);
if (seeded) {
  await reload(anna, "#/profile");
  await clickText(anna, "button", "Auswählen");
  await anna.page.waitForSelector("dialog[open] .options button");
  for (let i = 0; i < 7; i++) await anna.page.evaluate((n) => document.querySelectorAll(".options button")[n]?.click(), i);
  check(await anna.page.evaluate(() => document.querySelectorAll('.options button[aria-pressed="true"]').length === 6), "six favourites at most");
  await shot(anna, "07-auswahl");
  await clickText(anna, "dialog button.primary", "Freunden zeigen");
  check(await until(async () => (await api(anna, "GET", "/api/showcase")).json.on), "switched on");
  await anna.page.evaluate(() => document.querySelector(".picked")?.scrollIntoView({ block: "center" }));
  await shot(anna, "08-profil");
  const openFriend = async (u) => {
    await reload(u, "#/friends");
    await clickText(u, ".row-main", "Anna");
    await u.page.waitForSelector("dialog[open] .sheet");
  };
  await openFriend(ben);
  check(await sees(ben, /Lieblingserfolge[\s\S]*Erfolg 1/i), "the friend sees them");
  await shot(ben, "09-freund-sieht");
  check((await api(cleo, "GET", "/api/showcase/" + anna.id)).json.showcase === null, "blocked: sees nothing");
  await reload(anna, "#/profile");
  await clickText(anna, "button", "Sofort entfernen");
  check(await until(async () => (await api(ben, "GET", "/api/showcase/" + anna.id)).json.showcase === null), "removed at once");
} else check(false, "no trophy list could be seeded (set TROPHY_LIST)");

// ---- the parents' lock -----------------------------------------------------
d1(`execute DB --command "INSERT INTO managed (user_id, secret_hash, pc, created_at, groups) VALUES ('${dora.id}', 'x', 'PC', 0, 1)"`);
check((await api(dora, "POST", "/api/quests", { invite: [anna.id] })).json.error === "groups_locked", "groups locked: no circle");
d1(`execute DB --command "UPDATE managed SET locked = 1 WHERE user_id = '${dora.id}'"`);
for (const path of ["/api/plans", "/api/quests", "/api/showcase"]) check((await api(dora, "GET", path)).json.error === "locked", "locked: " + path + " is closed");

// ---- party grace while a reminder waits days ahead ---------------------------
await openNights(anna, ben.id);
const party = (await api(anna, "POST", "/api/party", { invite: [ben.id] })).json.id;
check((await api(ben, "POST", `/api/party/${party}/join`, {})).status === 200, "both in the party");
const benAway = await ben.ctx.newPage(); // keeps the context (and its cookie) for nothing else
await ben.page.close();
const inParty = async () => !!(await api(anna, "GET", "/api/party")).json.parties.find((p) => p.id === party)?.members.some((m) => m.id === ben.id && m.joined);
await sleep(8000);
check(!!(await inParty()), "the seat is still held after 8 s");
await sleep(34000);
check(!(await inParty()), "and given up after the grace period, far reminder or not");
await benAway.close();

await browser.close();
console.log(`\n${passed} passed, ${fails.length} failed`);
for (const f of fails) console.log("FAIL", f);
stop();
process.exit(fails.length ? 1 : 0);
