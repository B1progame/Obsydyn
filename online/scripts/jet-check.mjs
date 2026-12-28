// The game "Redline" (inside: jet) in a real browser, inside the whole app in demo mode (no server is needed or touched).
// node jet-check.mjs   (env: DIST = a finished build, PORT, SHOTDIR, SHOTS = 0 to skip the pictures)
import { createServer } from "node:http";
import { readFile, mkdir, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import os from "node:os";
import { join, extname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import puppeteer from "puppeteer-core";

try { os.setPriority(os.constants.priority.PRIORITY_BELOW_NORMAL); } catch { /* as it is */ }
const WEB = fileURLToPath(new URL("../web", import.meta.url));
const SHOTS = process.env.SHOTDIR ?? fileURLToPath(new URL("../../review/online/shots-redline", import.meta.url));
const PORT = Number(process.env.PORT ?? 9412), BASE = `http://localhost:${PORT}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const started = Date.now();

let dist = process.env.DIST;
if (!dist) {
  // built into a throwaway folder, without the plugin of vite.config.ts that touches the worker's files
  const load = (name, file) => import(pathToFileURL(join(WEB, "node_modules", name, file)).href);
  const { build } = await load("vite", "dist/node/index.js");
  const { svelte, vitePreprocess } = await load("@sveltejs/vite-plugin-svelte", "src/index.js");
  dist = await mkdtemp(join(tmpdir(), "jet-dist-"));
  await build({ configFile: false, root: WEB, logLevel: "warn", define: { __BUILD_DATE__: '"test"' }, plugins: [svelte({ configFile: false, preprocess: vitePreprocess() })], build: { outDir: dist, emptyOutDir: true, target: "es2022" } });
}
const TYPES = { ".js": "text/javascript", ".css": "text/css", ".html": "text/html", ".svg": "image/svg+xml", ".png": "image/png", ".webp": "image/webp", ".webmanifest": "application/manifest+json", ".woff2": "font/woff2" };
// the site's own policy, so that nothing works here that would not work there
const CSP = (await readFile(join(WEB, "public", "_headers"), "utf8")).match(/Content-Security-Policy: (.*)/)[1].trim();
const fetched = [];
const server = createServer(async (rq, rs) => {
  const path = new URL(rq.url, BASE).pathname;
  fetched.push(path);
  const file = await readFile(join(dist, path === "/" ? "index.html" : path)).catch(() => null);
  rs.writeHead(file ? 200 : 404, { "content-type": TYPES[path === "/" ? ".html" : extname(path)] ?? "application/octet-stream", "content-security-policy": CSP });
  rs.end(file ?? "");
});
await new Promise((r) => server.listen(PORT, r));
await mkdir(SHOTS, { recursive: true });

const browser = await puppeteer.launch({ executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe", headless: true, protocolTimeout: 60000, args: ["--mute-audio", "--no-first-run", "--autoplay-policy=no-user-gesture-required", "--use-angle=d3d11", "--enable-gpu", "--ignore-gpu-blocklist"] });
let failed = 0;
const errors = [];
const check = (ok, what) => { if (!ok) failed++; console.log(ok ? "ok  " : "FAIL", what); };

async function open(width, height, { touch = false, lang = "de", hash = "#/play/jet", sound = false, reduced = false, flat = false, quality = "low", dpr = 1, wait = true } = {}) {
  const context = await browser.createBrowserContext(), page = await context.newPage();
  await page.setViewport({ width, height, deviceScaleFactor: dpr, hasTouch: touch, isMobile: touch });
  if (reduced) await page.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "reduce" }]);
  await page.evaluateOnNewDocument((lang, sound, flat, quality) => {
    localStorage.setItem("lang", lang);
    localStorage.setItem("jet.quality", quality);
    if (sound) localStorage.setItem("play.sound", "1");
    if (flat) { const real = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (kind, o) { return kind === "webgl2" ? null : real.call(this, kind, o); }; }
  }, lang, sound, flat, quality);
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  await page.goto(`${BASE}/?demo${hash}`, { waitUntil: "load" });
  if (wait) await ready(page);
  return page;
}
const ready = (page) => page.waitForFunction(() => { const g = document.querySelector(".jet")?.jet; return g && g.peek().ready && g.peek().phase !== "load"; }, { timeout: 30000, polling: 100 });
const state = (page) => page.evaluate(() => {
  const p = document.querySelector(".jet").jet.peek(), j = p.race.jets[0];
  return { phase: p.phase, paused: p.paused, hand: p.hand, pad: p.pad, sound: p.sound, camera: p.camera, course: p.course, mode: p.mode, tier: p.tier, time: p.race.time, z: j.z, x: j.x, y: j.y, boost: j.boost, missiles: j.missiles, flares: j.flares, jets: p.race.jets.length, input: p.input, info: p.info };
});
const game = (page, code) => page.evaluate(`(async () => { const g = document.querySelector(".jet").jet; ${code} })()`);
const shot = (page, name) => (process.env.SHOTS === "0" ? null : page.screenshot({ path: join(SHOTS, name + ".png") }));
const text = (page) => page.evaluate(() => document.querySelector(".jet").innerText);
const inside = (page, selector) => page.$$eval(selector, (all) => all.every((e) => { const r = e.getBoundingClientRect(); return r.left >= -1 && r.top >= -1 && r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1; }));

// ---------- the chunk, the title, a race with keys and a controller ----------
let page = await open(1280, 720, { sound: true });
check((await text(page)).includes("Redline"), "the title is there");
await shot(page, "title");
await page.click(".jet .go");
await sleep(300);
check((await state(page)).phase === "intro", "a race starts with a flyover");
check(await page.$eval(".jet .skipfly", (e) => { const r = e.getBoundingClientRect(); return getComputedStyle(e).opacity === "1" && r.top > 0 && r.bottom <= innerHeight; }), "with a button to skip it");
await page.keyboard.press("Space");
await sleep(3600);
let s = await state(page);
check(s.phase === "race" && s.time > 0 && s.jets === 6, `skipped to the countdown and off (t=${s.time.toFixed(1)})`);
check(s.sound === "running", "the sound runs when it is switched on");
await page.keyboard.down("KeyD");
await page.keyboard.down("KeyW");
await page.keyboard.down("ShiftLeft");
await sleep(500);
s = await state(page);
check(s.input.steer < -0.9 && s.input.climb > 0.9 && s.input.boost, "keys steer right, climb and boost");
for (const k of ["KeyD", "KeyW", "ShiftLeft"]) await page.keyboard.up(k);
const m = s.missiles;
await game(page, "g.manual(true); g.advance(6, false); g.manual(false);");
const before = (await state(page)).flares;
await page.keyboard.press("KeyQ");
await sleep(150);
check((await state(page)).flares < before, "Q drops flares");
await page.keyboard.press("KeyE");
await sleep(150);
check((await state(page)).missiles < m, "E fires a missile");
await page.keyboard.press("KeyC");
await sleep(200);
check((await state(page)).camera === "cockpit", "C goes into the cockpit");
await shot(page, "cockpit");
await page.keyboard.press("KeyC");
// real frames, as they come
await sleep(3000);
const frames = (await game(page, "return g.peek().frames")).slice(-150).sort((a, b) => a - b);
const median = frames[frames.length >> 1], worst = frames[Math.floor(frames.length * 0.95)];
check(median < 40, `frame time (low): median ${median.toFixed(1)} ms, 95th ${worst.toFixed(1)} ms`);
await shot(page, "race");
await page.keyboard.press("Escape");
await sleep(200);
const at = (await state(page)).z;
await sleep(400);
s = await state(page);
check(s.paused && s.z === at, "Escape pauses, and nothing moves");
await page.keyboard.press("Escape");
await sleep(200);
check(!(await state(page)).paused, "and goes on");
await page.evaluate(() => { Object.defineProperty(document, "hidden", { configurable: true, get: () => true }); document.dispatchEvent(new Event("visibilitychange")); });
await sleep(150);
check((await state(page)).paused, "a hidden tab pauses");
await page.evaluate(() => { Object.defineProperty(document, "hidden", { configurable: true, get: () => false }); document.querySelector(".jet .resume").click(); });

for (const [id, kind] of [["Xbox 360 Controller (XInput STANDARD GAMEPAD)", "xbox"], ["DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)", "ps"]]) {
  await page.evaluate((id) => {
    window.rumbles = 0;
    window.pad = { id, connected: true, buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })), axes: [0, 0, 0, 0], vibrationActuator: { playEffect: () => { window.rumbles++; return Promise.resolve(); } } };
    navigator.getGamepads = () => [window.pad];
    window.pad.axes[0] = 1; window.pad.axes[1] = -1; window.pad.buttons[7] = { pressed: true, value: 1 }; window.pad.buttons[0] = { pressed: true, value: 1 };
  }, id);
  await sleep(500);
  s = await state(page);
  check(s.hand === "pad" && s.pad === kind && s.input.steer < -0.9 && s.input.climb > 0.9 && s.input.boost && s.input.fire, `${kind}: stick, trigger and button arrive`);
  check((await page.evaluate(() => window.rumbles)) > 0, `${kind}: it rumbles`);
  await page.evaluate(() => { window.pad.axes = [0, 0, 0, 0]; window.pad.buttons.forEach((_, i) => (window.pad.buttons[i] = { pressed: false, value: 0 })); window.pad.buttons[9] = { pressed: true, value: 1 }; });
  await sleep(200);
  check((await state(page)).paused, `${kind}: Start pauses`);
  await page.evaluate(() => { window.pad.buttons[9] = { pressed: false, value: 0 }; });
  await sleep(100);
  await page.evaluate(() => { window.pad.buttons[9] = { pressed: true, value: 1 }; });
  await sleep(200);
  check(!(await state(page)).paused, `${kind}: and goes on`);
  await page.evaluate(() => { navigator.getGamepads = () => []; });
}

// ---------- the end, the results, the next course ----------
await game(page, "g.manual(true); g.auto(true); g.goto(26800); g.advance(2, false); g.advance(6);");
s = await state(page);
const end = await text(page);
check(s.phase === "over" && /Platz \d/.test(end) && /km\/h/.test(end), "the finish leads to the results");
await shot(page, "results");
check(await page.evaluate(() => !!localStorage.getItem("jet.best.0.race")), "the result is kept");

// ---------- a challenge to a friend ----------
await page.evaluate(() => document.querySelector(".jet .challenge")?.click());
await sleep(200);
const friend = await page.$(".jet .friends button");
check(!!friend, "a friend can be chosen");
if (friend) {
  await friend.click();
  await page.waitForSelector(".composer textarea", { timeout: 8000 });
  await sleep(400);
  const words = await page.$eval(".composer textarea", (x) => x.value);
  check(/Redline/.test(words) && /\d:\d\d\.\d\d/.test(words) && !/https?:/.test(words) && !!(await page.$(".dare.waiting")), "the chat has the words with the time, and the course as a card: " + words);
  await shot(page, "challenge");
  await page.evaluate(() => { location.hash = "#/play/jet"; });
  await ready(page);
}

// ---------- another course and back: the old world is given up ----------
const course = async (c) => { await game(page, `g.choose(${c}, "race");`); await ready(page); await game(page, "g.manual(true); g.advance(1); g.manual(false);"); };
await game(page, "g.manual(false); g.menu();");
await course(1); await course(0);
const once = (await state(page)).info;
await course(1); await course(0);
const twice = (await state(page)).info;
check(twice.geometries <= once.geometries + 6 && twice.textures <= once.textures + 2, `courses changed and changed back: ${once.geometries} -> ${twice.geometries} shapes, ${once.textures} -> ${twice.textures} textures`);

// ---------- leaving and coming back ----------
const first = twice;
for (let i = 0; i < 2; i++) {
  await page.evaluate(() => { location.hash = "#/games"; });
  await page.waitForFunction(() => !document.querySelector(".jet"), { timeout: 5000 });
  await page.evaluate(() => { location.hash = "#/play/jet"; });
  await ready(page);
}
await sleep(400);
s = await state(page);
check(s.phase === "title" && s.info.geometries <= first.geometries + 8 && s.info.textures <= first.textures + 3, `left and entered twice: ${first.geometries} -> ${s.info.geometries} shapes, ${first.textures} -> ${s.info.textures} textures`);
await page.browserContext().close();

// ---------- a phone, upright and lying, with fingers ----------
page = await open(390, 844, { touch: true, dpr: 2, quality: "auto" });
check((await state(page)).tier === 0, "a phone starts with the light picture");
check(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth) && (await inside(page, ".jet .panel, .jet .panel button, .jet .bar button")), "the menu fits upright");
await shot(page, "phone-title");
await game(page, "g.manual(true); g.start(); g.skip(); g.advance(4);");
const cdp = await page.createCDPSession();
await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: 90, y: 600 }] });
await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: 150, y: 540 }] });
await sleep(200);
s = await state(page);
check(s.hand === "touch" && s.input.steer < -0.5 && s.input.climb > 0.5, "the left thumb steers");
await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
const fire = await page.$eval(".jet .tb.fire", (e) => { const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; });
await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: fire[0], y: fire[1] }] });
await sleep(150);
check((await state(page)).input.fire, "the fire button fires");
await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
check(await inside(page, ".jet .tb, .jet .bar button, .jet .speed, .jet .gauges, .jet .stores, .jet .status p"), "the flight instruments fit upright");
await game(page, "g.advance(0.1);");
await shot(page, "phone-race");
await page.setViewport({ width: 844, height: 390, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
await sleep(500);
check(await inside(page, ".jet .tb, .jet .bar button, .jet .speed, .jet .gauges, .jet .stores, .jet .status p"), "and lying down");
await shot(page, "phone-lying");
await page.browserContext().close();

// ---------- no sound, calm, a friend's time, another language ----------
page = await open(844, 390, { touch: true, lang: "tr", reduced: true, hash: "#/play/jet-20012345" });
s = await state(page);
check(s.course === 1 && s.mode === "trial" && (await text(page)).includes("2:03.45"), "a friend's address opens that course with the time to beat");
check(await inside(page, ".jet .panel, .jet .panel button"), "the menu fits lying down, in Turkish");
await shot(page, "friend");
await game(page, "g.manual(true); g.start(); g.skip(); g.advance(6);");
s = await state(page);
check(s.jets === 1 && s.sound === "none", "a time trial flies alone, and without sound nothing is opened");
await shot(page, "storm");
await page.browserContext().close();

// ---------- no WebGL ----------
page = await open(390, 844, { flat: true, wait: false });
await sleep(800);
check((await page.evaluate(() => document.querySelector(".jet")?.innerText ?? "")).includes("WebGL"), "without WebGL there is a clear sentence");
await page.browserContext().close();

// ---------- other pages do not carry it ----------
fetched.length = 0;
const context = await browser.createBrowserContext(), other = await context.newPage();
other.on("pageerror", (e) => errors.push(e.message));
await other.goto(`${BASE}/?demo#/games`, { waitUntil: "load" });
await sleep(700);
check(!fetched.some((p) => /\/Jet-[^/]*\.js$/.test(p)), "the games page does not load the 3D engine");
check(await other.$$eval("a.game", (all) => all.some((a) => a.getAttribute("href") === "#/play/jet")), "and offers the game");
await context.close();

check(!errors.length, "no errors in the console " + errors.slice(0, 4).join(" | "));
await browser.close();
server.close();
console.log(failed ? `${failed} checks failed` : "all checks passed", `(${Math.round((Date.now() - started) / 1000)} s)`);
process.exit(failed ? 1 : 0);
