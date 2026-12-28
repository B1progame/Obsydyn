// The app with an iPhone keyboard, as far as a headless browser can stand in for one: window.visualViewport is
// replaced, so it shrinks by 336 px, Safari's shift of the view is offsetTop, and both send their events.
// This is NOT a real iPhone. Demo only, served from the built files.
//   npm --prefix web run build && node scripts/keyboard-check.mjs     (DIST=dir  SHOTS=dir)
import puppeteer from "puppeteer-core";
import { createServer } from "node:http";
import { mkdirSync, readFileSync, existsSync, statSync } from "node:fs";
import { join, extname } from "node:path";
import { setPriority, constants } from "node:os";

setPriority(constants.priority.PRIORITY_BELOW_NORMAL);
const DIST = process.env.DIST ?? join(import.meta.dirname, "..", "web", "dist");
const SHOTS = process.env.SHOTS;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const TYPES = { ".js": "text/javascript", ".css": "text/css", ".html": "text/html", ".woff2": "font/woff2", ".png": "image/png", ".svg": "image/svg+xml" };
const server = createServer((q, r) => {
  let file = join(DIST, decodeURIComponent(q.url.split("?")[0]));
  if (!existsSync(file) || statSync(file).isDirectory()) file = join(DIST, "index.html");
  r.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream" });
  r.end(readFileSync(file));
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const BASE = `http://127.0.0.1:${server.address().port}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (ok, msg) => { if (!ok) failed++; console.log((ok ? "ok   " : "FAIL ") + msg); };

const browser = await puppeteer.launch({ executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe", headless: true, args: ["--mute-audio", "--no-first-run"] });
const page = await browser.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const cdp = await page.createCDPSession();
await cdp.send("Emulation.setSafeAreaInsetsOverride", { insets: { top: 59, bottom: 34, left: 0, right: 0 } });
// no holiday film over the page while it is measured (today's greeting counts as given)
await page.evaluateOnNewDocument(() => localStorage.setItem("greeted", "xmas" + new Date().toDateString()));
await page.evaluateOnNewDocument(() => {
  localStorage.setItem("lang", "de");
  const fake = new EventTarget();
  let h = null, top = 0;
  Object.defineProperties(fake, { height: { get: () => h ?? innerHeight }, width: { get: () => innerWidth }, offsetTop: { get: () => top }, offsetLeft: { get: () => 0 }, scale: { get: () => 1 } });
  Object.defineProperty(window, "visualViewport", { get: () => fake });
  window.__keyboard = (up, shift = 0) => { h = up ? innerHeight - 336 : null; top = up ? shift : 0; fake.dispatchEvent(new Event("resize")); fake.dispatchEvent(new Event("scroll")); };
});
await page.goto(BASE + "/?demo#/chats", { waitUntil: "networkidle0" });
await page.waitForSelector(".conv-list a.row-item");
await page.click(".conv-list a.row-item");
await page.waitForSelector(".composer textarea");
await sleep(600);
const shot = (name) => SHOTS && page.screenshot({ path: join(SHOTS, `kb-${name}.png`) });
const look = () => page.evaluate(() => {
  const r = (s) => document.querySelector(s)?.getBoundingClientRect().toJSON();
  const m = document.querySelector(".messages");
  return { head: r(".thread-head"), thread: r(".thread"), composer: r(".composer"), field: r(".composer textarea"), dock: r(".dock")?.height ?? 0,
    fromEnd: m ? m.scrollHeight - m.scrollTop - m.clientHeight : 0, y: scrollY, kb: document.documentElement.classList.contains("kb"), focus: document.activeElement?.tagName };
});
const keyboard = async (up, shift) => { await page.evaluate((u, s) => window.__keyboard(u, s), up, shift ?? 0); await sleep(400); };
const near = (a, b) => Math.abs(a - b) <= 2;

// enough messages that the list scrolls
for (let i = 0; i < 14; i++) { await page.type(".composer textarea", "Nachricht " + i); await page.keyboard.press("Enter"); }
await page.evaluate(() => document.activeElement.blur());
await sleep(600);
let s = await look();
check(near(s.thread.top, 0) && near(s.thread.height, 844), "closed: the chat fills the screen " + Math.round(s.thread.height));
check(s.head.top >= 58 && near(s.composer.bottom, 844) && s.field.bottom <= 844 - 34, "closed: head below the notch, writing line above the home bar");
check(s.dock === 0 && s.fromEnd < 3, "closed: no navigation, newest message in view");
await shot("1-closed");

await page.tap(".composer textarea");
await keyboard(true);
s = await look();
check(s.kb && near(s.thread.height, 508) && near(s.composer.bottom, 508), "open: writing line sits on the keyboard " + Math.round(s.composer.bottom));
check(s.head.top >= 58 && s.head.bottom < 200 && s.y === 0, "open: head stays on top, page not scrolled");
check(s.fromEnd < 3 && s.composer.bottom - s.field.bottom <= 14, "open: still at the newest message, no home-bar gap");
await shot("2-open");

await keyboard(true, 180);
s = await look();
check(near(s.thread.top, 180) && near(s.composer.bottom, 688), "Safari shifts the view by 180: the chat follows " + Math.round(s.thread.top));
await keyboard(true);

const low = (await look()).field.height;
await page.keyboard.type("eins");
for (const w of ["zwei", "drei", "vier"]) { await page.keyboard.down("Shift"); await page.keyboard.press("Enter"); await page.keyboard.up("Shift"); await page.keyboard.type(w); }
await sleep(300);
s = await look();
check(s.field.height > low + 40 && near(s.composer.bottom, 508) && s.fromEnd < 3, `several lines: field ${Math.round(low)} to ${Math.round(s.field.height)}, list stays at the end`);
await shot("3-lines");
await page.tap(".composer .send");
await sleep(400);
s = await look();
check(s.focus === "TEXTAREA" && s.kb, "sending keeps the keyboard open");
check(near(s.field.height, low), "field small again after sending " + Math.round(s.field.height));

// reading older messages: opening the keyboard must not pull the list down
await page.evaluate(() => document.activeElement.blur());
await keyboard(false);
await page.evaluate(() => (document.querySelector(".messages").scrollTop = 0));
await sleep(200);
await page.tap(".composer textarea");
await keyboard(true);
check((await page.$eval(".messages", (m) => m.scrollTop)) < 5, "reading older messages: the list stays where it was");

// closing: put right at once, before iOS has sent its late resize, and with a stuck offset
await keyboard(true, 90);
await page.evaluate(() => document.activeElement.blur());
await sleep(100);
s = await look();
check(!s.kb && near(s.thread.top, 0) && near(s.thread.height, 844), "focus gone: everything back at once, even with a stale offset");
await keyboard(false);

// a sheet: the field stays in sight and the page behind does not move
await page.goto(BASE + "/?demo#/chats", { waitUntil: "networkidle0" });
await page.waitForSelector(".new-group");
await page.click(".new-group");
await page.waitForSelector("#gn");
await sleep(500);
await page.tap("#gn");
await keyboard(true);
await sleep(300);
const f = await page.$eval("#gn", (e) => { const r = e.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, y: scrollY }; });
check(f.top >= 0 && f.bottom <= 508 && f.y === 0, `sheet: field visible ${Math.round(f.top)}-${Math.round(f.bottom)}, page behind unmoved`);
await shot("4-sheet");
await page.keyboard.press("Escape");
await keyboard(false);

// every other page: each field, when focused, ends up above the keyboard
for (const hash of ["friends", "settings", "link", "family", "profile", "party"]) {
  await page.goto(BASE + "/?demo#/" + hash, { waitUntil: "networkidle0" });
  await sleep(400);
  const fields = await page.$$("main input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=file]), main textarea");
  for (const el of fields.slice(0, 3)) {
    if (!(await el.boundingBox())) continue;
    await el.focus();
    await keyboard(true);
    await sleep(200);
    const r = await el.evaluate((e) => { const r = e.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, size: parseFloat(getComputedStyle(e).fontSize), name: e.id || e.getAttribute("aria-label") || e.type }; });
    check(r.top >= 0 && r.bottom <= 508 && r.size >= 16, `${hash}: field ${r.name} visible ${Math.round(r.top)}-${Math.round(r.bottom)}, ${r.size}px`);
    await el.evaluate((e) => e.blur());
    await keyboard(false);
  }
}
check(!errors.length, "no script errors " + errors.join(" | ").slice(0, 200));
console.log(failed ? `${failed} failed` : "all good (emulated, not a real iPhone)");
await browser.close();
server.close();
process.exit(failed ? 1 : 0);
