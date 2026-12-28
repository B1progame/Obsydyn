// Banners while the page is open, the goodbye after a call or a party, and the preview in the settings.
// Fresh local server state, BASE=http://localhost:8960. Pictures: review/online/shots8/.
import puppeteer from "puppeteer-core";
import { mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const BASE = process.env.BASE ?? "http://localhost:8960";
const OUT = fileURLToPath(new URL("../../review/online/shots8/", import.meta.url));
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await puppeteer.launch({
  executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe", headless: true,
  args: ["--mute-audio", "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", "--no-first-run", "--disable-background-timer-throttling", "--disable-renderer-backgrounding", "--disable-backgrounding-occluded-windows"],
});
let failed = 0;
const check = (ok, msg) => { if (!ok) failed++; console.log((ok ? "ok   " : "FAIL ") + msg); };
const until = async (fn, ms = 10000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await fn().catch(() => false)) return true; await sleep(150); } return false; };
const errors = [];
const PHONE = { width: 390, height: 844, hasTouch: true, isMobile: true, deviceScaleFactor: 2 };
const DESK = { width: 1280, height: 800 };

async function person(name, view) {
  const ctx = await browser.createBrowserContext();
  await ctx.overridePermissions(BASE, ["camera", "microphone"]);
  const page = await ctx.newPage();
  await page.setViewport(view);
  await page.evaluateOnNewDocument(() => {
    if (!localStorage.getItem("lang")) localStorage.setItem("lang", "de");
    window.__tracks = [];
    const real = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = async (c) => { const s = await real(c); window.__tracks.push(...s.getTracks()); return s; };
  });
  page.on("pageerror", (e) => errors.push(name + ": " + e.message));
  const cdp = await page.createCDPSession();
  await cdp.send("WebAuthn.enable");
  await cdp.send("WebAuthn.addVirtualAuthenticator", { options: { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } });
  return { page, cdp };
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
  await p.page.waitForSelector("dialog[open] .sheet", { timeout: 3000 }).then(() => p.page.keyboard.press("Escape")).catch(() => {});
}
const api = (p, method, path, body) => p.page.evaluate(async (m, u, b) => (await fetch(u, { method: m, headers: b ? { "content-type": "application/json" } : undefined, body: b ? JSON.stringify(b) : undefined })).json(), method, path, body);
const go = async (p, hash) => { await p.page.evaluate((h) => (location.hash = h), hash); await sleep(500); };
const click = (p, sel) => p.page.waitForSelector(sel, { visible: true, timeout: 8000 }).then(() => p.page.$eval(sel, (e) => e.click()));
const say = async (p, to, text) => {
  await go(p, "#/chats/" + to);
  await p.page.waitForSelector(".composer textarea");
  await p.page.type(".composer textarea", text);
  await p.page.keyboard.press("Enter");
};
const notes = (p) => p.page.$$eval(".notes .note", (l) => l.map((n) => n.querySelector("strong").textContent + " | " + n.querySelector(".note-line").textContent));
const shot = async (p, name) => { await sleep(600); await p.page.screenshot({ path: OUT + name + ".png" }); };
const wide = (p) => p.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

const alice = await person("alice", PHONE), bob = await person("bob", DESK), carol = await person("carol", DESK);
await register(alice, "alice", "dev-bootstrap-invite", "Alice");
const invite = await api(alice, "POST", "/api/admin/invites", { uses: 2, approve: false });
await register(bob, "bobby", invite.code, "Bobby");
await register(carol, "carol", invite.code, "Carol Beispielname-Langenfeld");
for (const p of [alice, bob, carol]) p.id = (await api(p, "GET", "/api/me")).user.id;
await api(bob, "POST", "/api/friends/request", { username: "alice" });
await api(alice, "POST", "/api/friends/respond", { userId: bob.id, accept: true });
for (const p of [alice, bob]) await p.page.reload({ waitUntil: "networkidle0" });

// ---- banners ----
await go(alice, "#/home");
await say(bob, alice.id, "Hast du heute Abend Zeit?");
check(await until(async () => (await notes(alice))[0] === "Bobby | Hast du heute Abend Zeit?"), "a message shows as a banner with sender and text");
await shot(alice, "banner-390");
await say(bob, alice.id, "Ich wäre ab acht da.");
check(await until(async () => { const n = await notes(alice); return n.length === 1 && n[0].endsWith("ab acht da."); }), "the next message of the chat replaces it");
await api(carol, "POST", "/api/friends/request", { username: "alice" });
check(await until(async () => (await notes(alice)).length === 2), "a friend request stacks on top");
check(await alice.page.$eval(".notes .more", (e) => e.textContent === "+1"), "the stack says how many lie underneath");
await shot(alice, "banner-stack-390");
await alice.page.tap(".notes .slot .note-body");
await sleep(600);
check(await alice.page.$eval(".notes", (e) => e.classList.contains("open")), "a tap fans the stack out");
await shot(alice, "banner-fan-390");
await alice.page.setViewport({ ...PHONE, width: 320 });
check(await wide(alice) && await alice.page.$$eval(".note", (l) => l.every((n) => n.getBoundingClientRect().right <= 320)), "fits 320 px");
await shot(alice, "banner-320");
await alice.page.setViewport(PHONE);
await sleep(500);
const box = await (await alice.page.$(".notes .note")).boundingBox();
const x = box.x + box.width / 2, y = box.y + box.height / 2;
const touch = await alice.page.touchscreen.touchStart(x, y);
for (let i = 1; i <= 5; i++) await touch.move(x, y - i * 14);
await touch.end();
check(await until(async () => (await notes(alice)).length === 1), "swiping up dismisses one");
await sleep(800); // the one underneath glides up first
await alice.page.tap(".notes .note-body");
check(await until(async () => alice.page.url().endsWith("#/chats/" + bob.id) && !(await notes(alice)).length), "a tap opens the chat " + alice.page.url().split("#")[1] + " " + JSON.stringify(await notes(alice)));

await alice.page.setViewport(DESK);
await go(alice, "#/home");
await say(bob, alice.id, "Ein ziemlich langer Satz, der auf jeden Fall nicht in eine Zeile passt und abgeschnitten werden muss.");
check(await until(async () => (await notes(alice)).length === 1), "desktop banner");
await sleep(600);
await alice.page.hover(".notes .note");
await alice.page.screenshot({ path: OUT + "banner-1280.png" });
await sleep(7000);
check((await notes(alice)).length === 1, "it waits while the mouse rests on it");
await alice.page.focus(".note-x");
await alice.page.keyboard.press("Enter");
check(await until(async () => !(await notes(alice)).length), "the cross works from the keyboard");
await api(alice, "PUT", "/api/mutes", { conv: bob.id, hours: 1 });
await sleep(600);
await say(bob, alice.id, "stumm");
await sleep(1500);
check(!(await notes(alice)).length, "a muted chat shows no banner");

// ---- the goodbye after a call ----
await alice.page.setViewport(PHONE);
await go(alice, "#/home");
await go(bob, "#/chats/" + alice.id);
await click(bob, '.icon-btn[aria-label="Sprachanruf"]');
await alice.page.waitForSelector("dialog.call .ctl.go", { timeout: 15000 });
await click(bob, "dialog.call .ctl.end");
check(await until(async () => (await notes(alice))[0] === "Bobby | Verpasster Anruf"), "a call that was given up leaves a missed-call banner");
await shot(alice, "banner-missed-390");
await alice.page.$eval(".note-x", (e) => e.click());

const connect = async () => {
  await click(bob, '.icon-btn[aria-label="Sprachanruf"]');
  await click(alice, "dialog.call .ctl.go");
  await alice.page.waitForFunction(() => /00:0[1-9]/.test(document.querySelector("dialog.call .call-head p")?.textContent ?? ""), { timeout: 20000 });
};
await connect();
const off = await alice.page.evaluate(() => { document.querySelector("dialog.call .ctl.end").click(); return window.__tracks.every((t) => t.readyState === "ended"); });
check(off, "microphone off at the very tap");
await sleep(500);
check(await alice.page.$eval(".ended", (e) => /Bobby/.test(e.textContent) && /Anruf beendet/.test(e.textContent) && /00:0\d/.test(e.textContent)), "goodbye with name and duration");
await alice.page.screenshot({ path: OUT + "callend-390.png" });
check(await until(async () => !(await alice.page.$(".ended")), 2000), "and it leaves by itself");
check(await until(async () => !!(await bob.page.$(".ended")) || !(await bob.page.$("dialog.call")), 5000), "the other side is out too");
await sleep(1800);
// a new call while the goodbye is still on screen
await connect();
await click(bob, "dialog.call .ctl.end");
await alice.page.waitForSelector(".ended", { timeout: 5000 });
check(true, "the goodbye also comes when the other side hangs up");
await click(bob, '.icon-btn[aria-label="Sprachanruf"]');
check(await until(async () => !!(await alice.page.$("dialog.call .ctl.go")) && !(await alice.page.$(".ended")), 8000), "a new call during the goodbye takes the screen");
await click(alice, "dialog.call .ctl.end");
await sleep(2000);

// ---- party ----
await go(alice, "#/party");
await click(alice, "button.seat-in");
await alice.page.waitForSelector("dialog[open]");
await alice.page.evaluate(() => [...document.querySelectorAll("dialog[open] button, dialog[open] label")].find((e) => e.textContent.includes("Bobby")).click());
await click(alice, "dialog[open] .btn.primary.big");
await click(alice, ".actions .btn.primary.big, .btn.primary.big");
await alice.page.waitForSelector(".party-bar .ctl.end", { timeout: 15000 });
check(await until(async () => (await notes(bob)).some((n) => n.startsWith("Alice | Lädt dich")), 8000), "a party invitation is a banner");
await sleep(2500);
await click(alice, ".party-bar .ctl.end");
await sleep(450);
check(await alice.page.$eval(".ended", (e) => /Party verlassen/.test(e.textContent)), "leaving a party says goodbye the same way");
await alice.page.screenshot({ path: OUT + "partyend-390.png" });
await sleep(1600);

// ---- the preview in the settings, as the iPhone web app sees it ----
await alice.page.setUserAgent("Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148");
await alice.page.evaluateOnNewDocument(() => { Object.defineProperty(navigator, "standalone", { get: () => true }); });
await alice.page.goto(BASE + "/#/settings/notifications", { waitUntil: "networkidle0" });
await alice.page.reload({ waitUntil: "networkidle0" });
await alice.page.waitForSelector(".notify", { timeout: 8000 });
await alice.page.evaluate(() => { document.querySelector(".notify details")?.setAttribute("open", ""); document.querySelector(".look")?.scrollIntoView({ block: "start" }); });
check(await alice.page.$$eval(".look-note", (l) => l.length === 2) && await alice.page.$eval(".notify details", (e) => /Dauerhaft/.test(e.textContent)), "settings show the preview and the iPhone help");
await (await alice.page.$(".notify")).screenshot({ path: OUT + "notify-390.png" });
check(await wide(alice), "settings fit the phone");
await alice.page.setViewport(DESK);
await (await alice.page.waitForSelector(".notify .look", { visible: true })).screenshot({ path: OUT + "notify-1280.png" });

check(!errors.length, "no page errors " + errors.join(" / "));
await browser.close();
process.exit(failed ? 1 : 0);
