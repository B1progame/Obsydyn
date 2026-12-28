// Real game pictures: the real app client (Rust, tests/pc.rs) seals covers drawn here, two real browsers show
// them on My PC and in a "send a game" card, again without asking the server, and not at all after sign-out.
import puppeteer from "puppeteer-core";
import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const BASE = process.env.BASE ?? "http://localhost:8797";
const SHOTS = process.env.SHOTS ?? "";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 15000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await Promise.resolve().then(fn).catch(() => false)) return true; await sleep(200); } return false; };
let failed = 0, passed = 0;
const check = (ok, msg) => { ok ? passed++ : failed++; console.log((ok ? "ok   " : "FAIL ") + msg); };

const browser = await puppeteer.launch({ executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe", headless: true, args: ["--mute-audio", "--no-first-run"] });
const errors = [], outside = [];
async function person(name) {
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  await page.setViewport({ width: 1280, height: 800 });
  await page.evaluateOnNewDocument(() => { if (!localStorage.getItem("lang")) localStorage.setItem("lang", "de"); });
  page.on("pageerror", (e) => errors.push(name + ": " + e.message));
  page.on("dialog", (d) => d.accept());
  page.on("request", (r) => { if (/^https?:/.test(r.url()) && !r.url().startsWith(BASE)) outside.push(r.url()); });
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
  await p.page.waitForSelector(".dock", { timeout: 15000 });
  await p.page.waitForSelector("dialog[open] .sheet", { timeout: 4000 }).then(() => p.page.keyboard.press("Escape")).catch(() => {});
}
const api = (page, method, path, body) => page.evaluate(async (m, p, b) => (await fetch(p, { method: m, headers: b ? { "content-type": "application/json" } : undefined, body: b ? JSON.stringify(b) : undefined })).json(), method, path, body);
async function press(page, selector, re = ".") {
  const found = await until(async () => {
    const handle = await page.evaluateHandle((s, r) => [...document.querySelectorAll(s)].find((e) => !e.disabled && e.getClientRects().length && new RegExp(r, "i").test((e.textContent + " " + (e.getAttribute("aria-label") ?? "")))), selector, re);
    const el = handle.asElement();
    if (!el) return false;
    await el.click();
    return true;
  }, 8000);
  if (!found) throw new Error(`no control ${selector} ${re}`);
}
const go = async (p, hash) => { await p.page.evaluate((h) => (location.hash = h), hash); await sleep(400); };
/** pictures that are on screen and really decoded */
const shown = (page, scope) => page.evaluate((s) => [...document.querySelectorAll(s + " img")].filter((i) => i.complete && i.naturalWidth > 0).map((i) => ({ w: i.naturalWidth, h: i.naturalHeight, data: i.src.startsWith("data:"), blob: i.src.startsWith("blob:") })), scope);
const kept = (page) => page.evaluate(async () => {
  const db = await new Promise((done) => { const r = indexedDB.open("obsydyn-pics", 1); r.onupgradeneeded = () => r.result.createObjectStore("kv"); r.onsuccess = () => done(r.result); });
  const keys = await new Promise((done) => { const r = db.transaction("kv").objectStore("kv").getAllKeys(); r.onsuccess = () => done(r.result); });
  db.close();
  return keys;
});
const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: join(SHOTS, name + ".png") }); };

let pc, out = "";
const pcSays = (re, ms = 30000) => until(() => re.test(out), ms);
try {
  const alice = await person("alice"), bob = await person("bob");
  await register(alice, "alice", "dev-bootstrap-invite", "Player");
  const invite = await api(alice.page, "POST", "/api/admin/invites", { uses: 1, approve: false });
  await register(bob, "bobby", invite.code, "Mika");
  for (const p of [alice, bob]) p.id = (await api(p.page, "GET", "/api/me")).user.id;
  await api(alice.page, "POST", "/api/friends/request", { username: "bobby" });
  await api(bob.page, "POST", "/api/friends/respond", { userId: alice.id, accept: true });
  for (const p of [alice, bob]) await p.page.reload({ waitUntil: "networkidle0" });

  // two covers, drawn here; the third game has none
  const dir = join(tmpdir(), "obsydyn-pics-check-" + process.pid);
  mkdirSync(dir, { recursive: true });
  for (const [id, hue, label] of [["g-rocket", 210, "ROCKET"], ["g-celeste", 330, "PEAK"]]) {
    const data = await alice.page.evaluate((hue, label) => {
      const c = document.createElement("canvas"); c.width = 160; c.height = 240;
      const g = c.getContext("2d");
      const grad = g.createLinearGradient(0, 0, 0, 240); grad.addColorStop(0, `hsl(${hue} 75% 55%)`); grad.addColorStop(1, `hsl(${hue + 40} 60% 12%)`);
      g.fillStyle = grad; g.fillRect(0, 0, 160, 240);
      g.fillStyle = "rgba(255,240,200,.95)"; g.beginPath(); g.arc(108, 66, 30, 0, 7); g.fill();
      g.fillStyle = `hsl(${hue + 20} 45% 22%)`; g.beginPath(); g.moveTo(0, 190); g.lineTo(58, 96); g.lineTo(96, 160); g.lineTo(124, 128); g.lineTo(160, 184); g.lineTo(160, 240); g.lineTo(0, 240); g.fill();
      g.fillStyle = "#fff"; g.font = "800 28px sans-serif"; g.textAlign = "center"; g.fillText(label, 80, 222);
      return c.toDataURL("image/jpeg", 0.72).split(",")[1];
    }, hue, label);
    writeFileSync(join(dir, id + ".jpg"), Buffer.from(data, "base64"));
  }

  const gets = [];
  alice.page.on("request", (r) => { if (r.url().includes("/api/pc/pics")) gets.push(r.url().replace(BASE, "")); });
  pc = spawn("cargo", ["test", "--quiet", "--test", "pc", "--", "--ignored", "--nocapture"], { cwd: process.env.CRATE, env: { ...process.env, OBSYDYN_E2E_URL: BASE, OBSYDYN_PICS: dir } });
  pc.stdout.on("data", (d) => (out += d));
  pc.stderr.on("data", (d) => (out += d));
  await pcSays(/^CODE \S+/m, 400000);
  await go(alice, "#/link/" + /^CODE (\S+)/m.exec(out)[1]);
  await press(alice.page, ".pair button.primary");
  check(await pcSays(/^PICTURES 2 1 \d/m), "the app client seals two covers into one pack and lists it");

  const t0 = Date.now();
  await go(alice, "#/pc");
  check(await until(async () => (await shown(alice.page, ".pc-games")).length === 2), "My PC shows the two real pictures");
  console.log("     first pictures after " + (Date.now() - t0) + " ms");
  check((await shown(alice.page, ".pc-games")).every((i) => i.blob && i.w === 160 && i.h === 240), "160x240, from this browser's own memory");
  check((await alice.page.$$(".pc-games .pc-cover svg")).length === 3, "the drawn cover stays underneath and alone where there is none");
  const listed = await api(alice.page, "GET", "/api/pc/pics");
  check(listed.sets.length === 1 && !/Rocket|g-celeste|PEAK/.test(JSON.stringify(listed)), "the server's list is sealed");
  await shot(alice.page, "mypc-desktop");
  await alice.page.setViewport({ width: 390, height: 844 });
  await sleep(600);
  await alice.page.evaluate(() => { document.querySelector(".pc-games").scrollIntoView({ block: "center" }); });
  await sleep(600);
  await shot(alice.page, "mypc-phone");
  await alice.page.setViewport({ width: 1280, height: 800 });

  console.log("-- again, without the pictures' server");
  check(gets.filter((u) => u.includes("/pack/")).length === 1, "the pack was fetched once: " + gets.join(" "));
  await alice.page.setRequestInterception(true);
  let blocked = 0;
  const block = (r) => { if (r.url().includes("/api/pc/pics")) { blocked++; r.abort(); } else r.continue(); };
  alice.page.on("request", block);
  await alice.page.reload({ waitUntil: "networkidle0" });
  const t1 = Date.now();
  await go(alice, "#/pc");
  check(await until(async () => (await shown(alice.page, ".pc-games")).length === 2) && blocked >= 1, "offline for pictures: both come from what is kept");
  console.log("     from the cache after " + (Date.now() - t1) + " ms");
  alice.page.off("request", block);
  await alice.page.setRequestInterception(false);
  gets.length = 0;
  await alice.page.reload({ waitUntil: "networkidle0" });
  await sleep(1500);
  check(!gets.some((u) => u.includes("/pack/")), "nothing changed: no pack is fetched again");

  console.log("-- send a game");
  await go(alice, "#/chats/" + bob.id);
  await alice.page.waitForSelector(".composer textarea");
  await press(alice.page, ".composer button", "Anh|Plus|Mehr|Attach");
  await press(alice.page, "button", "Ein Spiel senden");
  check(await until(async () => (await shown(alice.page, "dialog .mygames")).length === 2), "the list of games to send has the pictures");
  await sleep(900);
  await shot(alice.page, "send-desktop");
  await press(alice.page, "dialog .mygames button", "Celeste");
  await go(bob, "#/chats/" + alice.id);
  check(await until(async () => (await shown(bob.page, ".playcard, .msgs, main")).some((i) => i.data && i.w === 96 && i.h === 144)), "a friend without the game sees the picture from the message");
  await shot(bob.page, "chat-friend-desktop");
  await bob.page.setViewport({ width: 390, height: 844 });
  await sleep(600);
  await shot(bob.page, "chat-friend-phone");
  check(await until(async () => (await shown(alice.page, "main")).some((i) => i.blob)), "the sender's own card shows their picture");
  await shot(alice.page, "chat-own-desktop");

  console.log("-- sign out");
  check((await kept(alice.page)).some((k) => String(k).startsWith("pack:")), "a sealed pack is kept");
  await go(alice, "#/profile");
  await press(alice.page, "button.sign-out");
  check(await until(async () => (await kept(alice.page)).length === 0), "signing out empties the picture store");
  check((await alice.page.$$("img[src^='blob:']")).length === 0, "and no picture is left on screen");
  check(outside.length === 0, "nothing was asked of anybody else: " + outside.slice(0, 3).join(" "));
  check(errors.length === 0, "no page errors " + errors.slice(0, 3).join(" | "));
} catch (e) {
  failed++;
  console.log("FAIL " + e.message + "\n" + out.slice(-1500));
} finally {
  pc?.kill();
  await browser.close();
}
console.log(`${passed} ok, ${failed} failed`);
process.exit(failed ? 1 : 0);
