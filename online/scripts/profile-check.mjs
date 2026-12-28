// Profile picture and "approve this new device", in a real browser against a throwaway server of its own.
//   node scripts/profile-check.mjs        (build the website first: cd web && npm run build)
import puppeteer from "puppeteer-core";
import { execSync, spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const PORT = Number(process.env.PORT ?? 8795);
const BASE = `http://localhost:${PORT}`;
const worker = join(import.meta.dirname, "..", "worker");
const OUT = join(import.meta.dirname, "..", "..", "review", "online", "profile");
mkdirSync(OUT, { recursive: true });
const state = mkdtempSync(join(tmpdir(), "obsydyn-prof-"));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let passed = 0;
const fails = [];
const check = (ok, msg) => { if (ok) passed++; else fails.push(msg); console.log(ok ? "ok  " : "FAIL", msg); };

execSync(`npx wrangler d1 migrations apply obsydyn-online --local --persist-to "${state}"`, { cwd: worker, stdio: "pipe" });
const server = spawn(`npx wrangler dev --local --persist-to "${state}" --port ${PORT} --var ORIGINS:${BASE} --var RP_ID:localhost --var BOOTSTRAP_INVITE:dev-bootstrap-invite`, { cwd: worker, shell: true, stdio: "ignore" });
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
  page.on("dialog", (d) => d.accept());
  const cdp = await page.createCDPSession();
  await cdp.send("WebAuthn.enable");
  const { authenticatorId } = await cdp.send("WebAuthn.addVirtualAuthenticator", { options: { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } });
  return { page, ctx, name, cdp, authenticatorId };
}
const text = (u) => u.page.evaluate(() => document.body.innerText);
const clickText = async (u, sel, re) => {
  const ok = await u.page.evaluate((s, r) => { const el = [...document.querySelectorAll(s)].find((e) => new RegExp(r, "i").test(e.textContent.trim())); if (el) { el.click(); return true; } return false; }, sel, re);
  if (!ok) throw new Error(u.name + ": no element " + sel + " " + re);
};
const until = async (fn, ms = 12000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await fn()) return true; await sleep(200); } return false; };
const go = async (u, hash) => { await u.page.evaluate((h) => { location.hash = h; }, hash); await sleep(700); };
const api = (u, method, path, body) => u.page.evaluate(async (m, p, b) => { const r = await fetch(p, { method: m, headers: { "content-type": "application/json" }, body: b ? JSON.stringify(b) : undefined }); return { status: r.status, json: await r.json().catch(() => null) }; }, method, path, body);
const shot = async (u, name) => {
  for (const [w, h, tag] of [[390, 844, "phone"], [1280, 800, "desk"]]) {
    await u.page.setViewport({ width: w, height: h }); await sleep(700);
    await u.page.screenshot({ path: join(OUT, `${name}-${tag}.png`) });
    check(await u.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${name}: nothing sticks out at ${w} wide`);
  }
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
  await u.page.waitForSelector(".dock", { timeout: 15000 }); await u.page.waitForSelector("dialog[open] .sheet", { timeout: 4000 }).then(() => u.page.keyboard.press("Escape")).catch(() => {}); // the first-run notes
}

const alice = await user("alice");
await register(alice, "alice", "dev-bootstrap-invite", "Alice");
const bob = await user("bob");
await register(bob, "bobby", (await api(alice, "POST", "/api/admin/invites", { approve: false })).json.code, "Bobby");
await api(alice, "POST", "/api/friends/request", { username: "bobby" });
const aliceId = (await api(alice, "GET", "/api/me")).json.user.id;
await api(bob, "POST", "/api/friends/respond", { userId: aliceId, accept: true });
await go(bob, "#/friends");

// ---- the picture ---------------------------------------------------------------
// a JPEG that carries a fake "place" in its metadata
const jpeg = Buffer.from(await alice.page.evaluate(async () => {
  const c = document.createElement("canvas"); c.width = 1200; c.height = 800;
  const g = c.getContext("2d");
  const fill = g.createLinearGradient(0, 0, 1200, 800); fill.addColorStop(0, "#2b5cff"); fill.addColorStop(1, "#ffb347");
  g.fillStyle = fill; g.fillRect(0, 0, 1200, 800);
  g.fillStyle = "#fff"; g.beginPath(); g.arc(600, 400, 220, 0, 7); g.fill();
  return c.toDataURL("image/jpeg", 0.9).split(",")[1];
}), "base64");
const note = Buffer.from("Exif\0\0SECRET-PLACE-52.52,13.40");
const photo = join(state, "photo.jpg");
writeFileSync(photo, Buffer.concat([jpeg.subarray(0, 2), Buffer.from([0xff, 0xe1, 0, note.length + 2]), note, jpeg.subarray(2)]));
const svg = join(state, "drawing.svg");
writeFileSync(svg, '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>');
const choose = async (file) => (await alice.page.$(".sr-file")).uploadFile(file);

await go(alice, "#/profile");
await alice.page.focus(".pic-button");
await alice.page.keyboard.press("Enter");
await alice.page.waitForSelector(".sr-file");
check((await text(alice)).includes("nicht Ende-zu-Ende verschlüsselt") || (await text(alice)).includes("nicht Ende-zu-Ende-verschlüsselt"), "the sheet says who can see the picture");
await choose(svg);
check(await until(async () => /kann dein Browser nicht öffnen/.test(await text(alice))), "an SVG is turned away calmly");
await choose(photo);
await alice.page.waitForSelector(".pic-stage");
const look = () => alice.page.$eval(".pic-stage", (c) => c.toDataURL());
let before = await look();
const box = await (await alice.page.$(".pic-stage")).boundingBox();
await alice.page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
await alice.page.mouse.down();
await alice.page.mouse.move(box.x + box.width / 2 + 60, box.y + box.height / 2, { steps: 5 });
await alice.page.mouse.up();
check((await look()) !== before, "dragging moves the picture");
before = await look();
await alice.page.mouse.wheel({ deltaY: -300 });
await sleep(200);
check((await look()) !== before, "the wheel zooms");
before = await look();
await alice.page.focus(".pic-stage");
await alice.page.keyboard.press("+");
await alice.page.keyboard.press("ArrowDown");
check((await look()) !== before, "and so do the keys");
await shot(alice, "crop");
await clickText(alice, ".sheet button", "^Speichern$");
check(await until(async () => !!(await alice.page.$(".id-row .av img.ready"))), "the saved picture shows in the profile");
const stored = await alice.page.$eval(".id-row .av img", async (i) => {
  const r = await fetch(i.src); const b = new Uint8Array(await r.arrayBuffer());
  return { type: r.headers.get("content-type"), sniff: r.headers.get("x-content-type-options"), size: b.length, secret: new TextDecoder().decode(b).includes("SECRET-PLACE"), w: i.naturalWidth, h: i.naturalHeight, v: i.src.includes("?v=") };
});
check(["image/webp", "image/jpeg"].includes(stored.type) && stored.sniff === "nosniff" && stored.v, "served as " + stored.type + " with nosniff and a version");
check(stored.w === 256 && stored.h === 256 && stored.size <= 40 * 1024, `256 by 256, ${stored.size} bytes`);
check(!stored.secret, "the metadata is gone");
check(await until(async () => !!(await bob.page.$(".av img.ready"))), "the friend sees it without reloading");
await shot(alice, "profile");
await shot(bob, "friends");
await alice.page.click(".pic-button");
await alice.page.waitForSelector(".sheet .btn.danger");
await clickText(alice, ".sheet button", "Bild entfernen");
check(await until(async () => !(await alice.page.$(".id-row .av img"))), "removed: the letter is back");
check(await until(async () => !(await bob.page.$(".av img"))), "for the friend too");

// ---- a new device ---------------------------------------------------------------
let jump = 0;
async function signInElsewhere(name) {
  jump += 50; // each copy of the passkey has to count past the one before
  const u = await user(name);
  const { credentials } = await alice.cdp.send("WebAuthn.getCredentials", { authenticatorId: alice.authenticatorId });
  for (const c of credentials) await u.cdp.send("WebAuthn.addCredential", { authenticatorId: u.authenticatorId, credential: { ...c, signCount: c.signCount + jump } });
  await u.page.goto(BASE + "/#/signin", { waitUntil: "networkidle0" });
  await u.page.waitForSelector(".auth-card button.primary");
  await clickText(u, "button.primary", "Passkey");
  return u;
}
// the way the new device is told to take really exists on the approved one
await go(alice, "#/profile");
check(await alice.page.evaluate(() => [...document.querySelectorAll('.dock a[href="#/profile"]')].some((a) => /\bIch\b/.test(a.textContent)) && [...document.querySelectorAll('main a[href="#/settings/devices"]')].some((a) => /Geräte und Anmeldung/.test(a.textContent))), "Ich → Geräte und Anmeldung is there to tap");
await go(alice, "#/chats");
const second = await signInElsewhere("alice-2");
check(await until(async () => /Neues Gerät bestätigen/.test(await text(second))), "the new device waits");
check(/kein Fehler/.test(await text(second)) && /Ich → Geräte und Anmeldung/.test(await text(second)), "it says why, and where to tap");
check(await until(async () => !!(await second.page.$(".gate-devices li")) && /Jetzt online/.test(await text(second))), "it names the device that can let it in, online now");
check(!(await second.page.evaluate(() => document.querySelector(".gate-lost").open)), "starting over is folded away");
check(await until(async () => !!(await alice.page.$(".ask"))), "the approved device is asked on the page it is on");
const numbers = [await second.page.$eval(".bignumber", (e) => e.textContent), await alice.page.$eval(".ask .bignumber", (e) => e.textContent)];
check(numbers[0] === numbers[1], "both show the same number");
check(await alice.page.evaluate(() => !document.activeElement?.closest(".ask")), "Confirm is not focused by itself");
await shot(second, "new-device");
await shot(alice, "ask");
await sleep(3000);
check(!(await second.page.$(".dock")), "nothing is approved by itself");
await clickText(alice, ".ask button", "^Bestätigen$");
check(await until(async () => !!(await second.page.$(".dock")), 3000), "the waiting page goes on by itself, within 3 seconds");
check(await until(async () => !(await alice.page.$(".ask"))), "the question is gone");

const third = await signInElsewhere("alice-3");
check(await until(async () => !!(await alice.page.$(".ask"))), "a third device asks again");
await clickText(alice, ".ask button", "Das bin ich nicht");
check(await until(async () => !(await alice.page.$(".ask"))), "refused");
check(await until(async () => !(await third.page.$(".dock")) && !(await third.page.$(".gate-lost")), 5000), "and that device is signed out");

await browser.close();
stop();
try { await sleep(1500); rmSync(state, { recursive: true, force: true }); } catch { /* still locked */ }
console.log(`\n${passed} passed, ${fails.length} failed`);
if (fails.length) console.log(fails.join("\n"));
process.exit(fails.length ? 1 : 0);
