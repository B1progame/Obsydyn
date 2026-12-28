// My PC, trophies for friends, mute and block with two real browsers and the real app client (the Rust crate,
// tests/pc.rs, with a fake launcher: no game is started). Fresh local server state, BASE=http://localhost:….
import puppeteer from "puppeteer-core";
import { spawn } from "node:child_process";

const BASE = process.env.BASE ?? "http://localhost:8797";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 15000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await Promise.resolve().then(fn).catch(() => false)) return true; await sleep(250); } return false; };
let failed = 0, passed = 0;
const check = (ok, msg) => { ok ? passed++ : failed++; console.log((ok ? "ok   " : "FAIL ") + msg); };

const browser = await puppeteer.launch({ executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe", headless: true, args: ["--mute-audio", "--no-first-run", "--disable-background-timer-throttling", "--disable-renderer-backgrounding"] });
const errors = [];
async function person(name) {
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  await page.setViewport({ width: 1280, height: 800 });
  await page.evaluateOnNewDocument(() => { if (!localStorage.getItem("lang")) localStorage.setItem("lang", "de"); });
  page.on("pageerror", (e) => errors.push(name + ": " + e.message));
  page.on("dialog", (d) => d.accept());
  const cdp = await page.createCDPSession();
  await cdp.send("WebAuthn.enable");
  await cdp.send("WebAuthn.addVirtualAuthenticator", { options: { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } });
  return { ctx, page, name };
}
async function register(p, username, invite, display) {
  await p.page.goto(BASE + "/#/register", { waitUntil: "networkidle0" });
  await p.page.waitForSelector("#u");
  await p.page.type("#u", username);
  await p.page.type("#d", display);
  await p.page.click(".auth-card button.primary");
  await p.page.waitForSelector("#i");
  await p.page.type("#i", invite);
  await p.page.click(".auth-card button.primary");
  await p.page.waitForSelector(".auth-who");
  await p.page.click(".auth-card button.primary");
  await p.page.waitForSelector(".dock", { timeout: 15000 }); await p.page.waitForSelector("dialog[open] .sheet", { timeout: 4000 }).then(() => p.page.keyboard.press("Escape")).catch(() => {}); // the first-run notes
}
const api = (page, method, path, body) => page.evaluate(async (m, p, b) => { const r = await fetch(p, { method: m, headers: b ? { "content-type": "application/json" } : undefined, body: b ? JSON.stringify(b) : undefined }); return { status: r.status, ...(await r.json()) }; }, method, path, body);
const text = (page) => page.evaluate(() => document.body.innerText);
const says = (page, re, ms) => until(async () => re.test(await text(page)), ms);
async function press(page, selector, re = ".") {
  const found = await until(async () => {
    const handle = await page.evaluateHandle((s, r) => [...document.querySelectorAll(s)].find((e) => !e.disabled && e.getClientRects().length && new RegExp(r, "i").test((e.textContent + " " + (e.getAttribute("aria-label") ?? "")).trim())) ?? null, selector, re);
    const el = handle.asElement();
    if (!el) return false;
    await el.click();
    return true;
  }, 8000);
  if (!found) throw new Error(`no control ${selector} ${re}: ${(await text(page)).slice(0, 300).replaceAll("\n", " | ")}`);
}
const go = async (p, hash) => { await p.page.evaluate((h) => (location.hash = h), hash); await sleep(400); };
async function say(p, friend, words) {
  await go(p, "#/chats/" + friend.id);
  await p.page.waitForSelector(".composer textarea");
  await p.page.type(".composer textarea", words);
  await p.page.click(".composer .send");
}
const sheet = async (p, name) => { await go(p, "#/friends"); await press(p.page, "button.row-main", name); await p.page.waitForSelector("dialog[open] .sheet"); };
const close = async (p) => { await p.page.keyboard.press("Escape"); await until(async () => !(await p.page.$("dialog[open]"))); };

// ---- the PC: the app client in Rust ----
let pc, out = "";
const pcSays = (re, ms = 30000) => until(() => re.test(out), ms);
const launches = () => (out.match(/^LAUNCH /gm) ?? []).length;

try {
  const alice = await person("alice"), bob = await person("bob");
  await register(alice, "alice", "dev-bootstrap-invite", "Alice");
  const invite = await api(alice.page, "POST", "/api/admin/invites", { uses: 1, approve: false });
  await register(bob, "bobby", invite.code, "Bobby");
  for (const p of [alice, bob]) p.id = (await api(p.page, "GET", "/api/me")).user.id;
  await api(alice.page, "POST", "/api/friends/request", { username: "bobby" });
  await api(bob.page, "POST", "/api/friends/respond", { userId: alice.id, accept: true });
  for (const p of [alice, bob]) await p.page.reload({ waitUntil: "networkidle0" });

  console.log("-- my PC");
  await go(alice, "#/pc");
  check(await says(alice.page, /Noch kein PC geteilt/), "before the app shares anything, the page says so");

  pc = spawn("cargo", ["test", "--quiet", "--test", "pc", "--", "--ignored", "--nocapture"], { cwd: new URL("../../crates/obsydyn-online", import.meta.url), env: { ...process.env, OBSYDYN_E2E_URL: BASE } });
  pc.stdout.on("data", (d) => (out += d));
  pc.stderr.on("data", (d) => (out += d));
  await pcSays(/^CODE \S+/m, 180000);
  const code = /^CODE (\S+)/m.exec(out)?.[1];
  await go(alice, "#/link/" + code);
  await press(alice.page, ".pair button.primary");
  check(await pcSays(/^TROPHIES/m), "the app client links and publishes");
  await go(alice, "#/pc");
  check(await says(alice.page, /Rocket League/) && await says(alice.page, /Test-PC/) && await says(alice.page, /Big Game/), "the library, the PC and its downloads are there");
  check(await says(alice.page, /200 GB frei von 1 TB/), "with free space");
  let rows; await until(async () => (rows = await api(alice.page, "GET", "/api/pc")).pcs[0]?.online);
  check(rows.pcs.length === 1 && rows.pcs[0].online && !JSON.stringify(rows).includes("Rocket"), "the server holds only sealed data and knows the PC is online");
  await alice.page.type("#pc-search", "cele");
  check(await until(async () => (await alice.page.$$(".pc-games .pc-cover")).length === 1), "the search narrows the list");

  let sent = null;
  alice.page.on("request", (r) => { if (r.url().endsWith("/api/pc/command")) sent = r.postData(); });
  await press(alice.page, ".pc-games .pc-cover", "Celeste");
  await press(alice.page, ".pc-start");
  check(await says(alice.page, /Celeste wird gestartet/), "Start on my PC: the website says it starts");
  check(await pcSays(/^LAUNCH g-celeste\r?$/m) && launches() === 1, "the PC got exactly that library id, once");
  check(await says(alice.page, /Es läuft: Celeste/), "and shows what runs");

  await api(alice.page, "POST", "/api/pc/command", JSON.parse(sent));
  check(await pcSays(/^REFUSED Replay/m) && launches() === 1, "the same command sent again is refused");
  const me = await api(alice.page, "GET", "/api/me");
  await api(alice.page, "POST", "/api/pc/command", { to: JSON.parse(sent).to, blob: "B".repeat(200) });
  check(await pcSays(/^REFUSED Unreadable/m) && launches() === 1, "a blob not sealed by an own device is refused");
  check((await api(bob.page, "POST", "/api/pc/command", JSON.parse(sent))).error === "not_your_device", "another person cannot send anything to this PC");
  check((await api(bob.page, "GET", "/api/pc")).pcs.length === 0, "and sees nothing of it");

  console.log("-- trophies");
  await sheet(bob, "Alice");
  check(await says(bob.page, /12 von 40 in 3 Spielen/) && await says(bob.page, /Night owl/) && await says(bob.page, /Explorer/), "a friend sees counts, showcase and latest");
  await close(bob);

  console.log("-- mute");
  await sheet(bob, "Alice");
  await press(bob.page, "dialog .mute-row .seg button", "1 Stunde");
  check(await says(bob.page, /Stumm bis/), "muted for an hour");
  await close(bob);
  await go(bob, "#/home");
  await say(alice, bob, "leise bitte");
  check(await until(async () => !!(await bob.page.$('a[href="#/chats"] .count'))), "muted: the message still arrives and is counted");
  await sleep(1500);
  check((await bob.page.$$(".toasts .toast")).length === 0, "but there is no banner");
  await go(bob, "#/chats");
  check(!!(await bob.page.$(".muted-ic")), "and the chat carries the muted mark");
  await sheet(bob, "Alice");
  await press(bob.page, "dialog .mute-row button", "Ton wieder an");
  await close(bob);
  await go(bob, "#/home");
  await say(alice, bob, "wieder laut");
  check(await says(bob.page, /Alice hat|Neue Nachricht|geschrieben/, 8000), "sound back on: the note returns");

  console.log("-- block");
  await sheet(bob, "Alice");
  await press(bob.page, "dialog .sheet .btn", "^Blockieren");
  check(await says(bob.page, /Du hast Alice blockiert/), "blocked, and said so to the blocker");
  await close(bob);
  await go(bob, "#/home");
  await say(alice, bob, "hoerst du mich");
  await sleep(2000);
  check(await says(alice.page, /hoerst du mich/) && !/blockiert/i.test(await text(alice.page)), "the blocked person sees nothing unusual");
  await go(bob, "#/chats/" + alice.id);
  await sleep(1500);
  check(!/hoerst du mich/.test(await text(bob.page)) && !(await bob.page.$(".composer")), "and nothing arrives; the blocker cannot write either");
  check((await api(alice.page, "GET", "/api/trophies/" + bob.id)).trophies?.length === 0 && (await api(bob.page, "GET", "/api/trophies/" + alice.id)).error === "not_friends", "trophies are cut off for the blocker too");
  await sheet(alice, "Bobby");
  check(await until(async () => !/blockiert/i.test(await text(alice.page))), "no mark on the other side's friend sheet");
  await close(alice);
  await go(bob, "#/settings/privacy");
  await press(bob.page, ".panel .row-item .btn", "Blockierung aufheben");
  await sleep(1000);
  await say(alice, bob, "nach dem entsperren");
  await go(bob, "#/chats/" + alice.id);
  check(await says(bob.page, /nach dem entsperren/) && !!(await bob.page.$(".composer")), "unblocked: messages flow again");

  console.log("-- removing the device");
  const app = me.devices.find((d) => d.label.includes("Test-PC"));
  console.log("DELETE", app?.id, JSON.stringify(await api(alice.page, "DELETE", "/api/devices/" + app.id)));
  check(await pcSays(/^SIGNEDOUT/m, 40000), "removing the PC ends its connection at once"); console.log(out.slice(-600));
  check((await api(alice.page, "GET", "/api/pc")).pcs.length === 0, "and nothing of it is left to read");
  check((await api(bob.page, "GET", "/api/trophies/" + alice.id)).trophies.length === 0, "its shared trophies are gone too");
} catch (e) {
  check(false, e.message);
  console.log(out.slice(-1500));
}
pc?.kill();
check(errors.length === 0, "no page errors" + (errors.length ? ": " + [...new Set(errors)].join(" | ") : ""));
await browser.close();
console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
