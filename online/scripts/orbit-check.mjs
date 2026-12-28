// The game "Orbit" in a real browser, inside the whole app in demo mode (no server is needed or touched).
// node orbit-check.mjs   (env: DIST = a finished build, PORT, SHOTS = 0 to skip the pictures,
// LONG = seconds of the memory run; 600 for the full ten minutes)
// The browser is muted: nothing is ever heard.
import { createServer } from "node:http";
import { readFile, mkdir, mkdtemp } from "node:fs/promises";
import os, { tmpdir } from "node:os";
import { join, extname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import puppeteer from "puppeteer-core";

const WEB = fileURLToPath(new URL("../web", import.meta.url));
const SHOTS = fileURLToPath(new URL("../../review/online/shots-orbit", import.meta.url));
const PORT = Number(process.env.PORT ?? 9401), BASE = `http://localhost:${PORT}`;
os.setPriority(os.constants.priority.PRIORITY_BELOW_NORMAL); // the browser inherits it
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let dist = process.env.DIST;
if (!dist) {
  // built into a throwaway folder, without the plugin of vite.config.ts that touches the worker's files
  const load = (name, file) => import(pathToFileURL(join(WEB, "node_modules", name, file)).href);
  const { build } = await load("vite", "dist/node/index.js");
  const { svelte, vitePreprocess } = await load("@sveltejs/vite-plugin-svelte", "src/index.js");
  dist = await mkdtemp(join(tmpdir(), "orbit-dist-"));
  await build({ configFile: false, root: WEB, logLevel: "warn", define: { __BUILD_DATE__: '"test"' }, plugins: [svelte({ configFile: false, preprocess: vitePreprocess() })], build: { outDir: dist, emptyOutDir: true, target: "es2022" } });
}
const TYPES = { ".js": "text/javascript", ".css": "text/css", ".html": "text/html", ".svg": "image/svg+xml", ".png": "image/png", ".webp": "image/webp", ".webmanifest": "application/manifest+json", ".woff2": "font/woff2" };
const server = createServer(async (rq, rs) => {
  const path = new URL(rq.url, BASE).pathname;
  const file = await readFile(join(dist, path === "/" ? "index.html" : path)).catch(() => null);
  rs.writeHead(file ? 200 : 404, { "content-type": TYPES[path === "/" ? ".html" : extname(path)] ?? "application/octet-stream" });
  rs.end(file ?? "");
});
await new Promise((r) => server.listen(PORT, r));
await mkdir(SHOTS, { recursive: true });

const CHROME = "C:/Program Files/Google/Chrome/Application/chrome.exe";
const launch = (gpu) => puppeteer.launch({ executablePath: CHROME, headless: true, protocolTimeout: 900000, args: ["--mute-audio", "--no-first-run", "--enable-precise-memory-info", ...(gpu ? ["--enable-gpu", "--use-angle=d3d11", "--ignore-gpu-blocklist"] : ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"])] });
let browser = await launch(true);
let failed = 0;
const errors = [];
const check = (ok, what) => { if (!ok) failed++; console.log(ok ? "ok  " : "FAIL", what); };

async function open(width, height, { touch = false, lang = "de", hash = "#/play/orbit", sound = false, reduced = false, dpr = 2, before } = {}) {
  const context = await browser.createBrowserContext(), page = await context.newPage();
  await page.setViewport({ width, height, deviceScaleFactor: dpr, hasTouch: touch, isMobile: touch });
  if (reduced) await page.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "reduce" }]);
  await page.evaluateOnNewDocument((lang, sound) => {
    localStorage.setItem("lang", lang);
    if (sound) localStorage.setItem("play.sound", "1");
  }, lang, sound);
  if (before) await page.evaluateOnNewDocument(before);
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  await page.goto(`${BASE}/?demo${hash}`, { waitUntil: "load" });
  return page;
}
const peek = (page) => page.evaluate(() => {
  const p = document.querySelector(".orbit").orbit.peek(), r = p.run;
  return { phase: p.phase, seed: p.seed, tick: r.tick, s: r.s, h: r.h, vh: r.vh, score: Math.floor(r.points), state: r.state, cause: r.cause, index: r.index, items: r.world.items.length + r.world.motes.length, quality: p.quality, width: p.width, height: p.height, held: p.held, sound: p.sound, kind: p.kind };
});
const up = (page, sel, timeout = 9000) => page.waitForSelector(sel, { timeout }).then(() => true, () => false);
const shot = (page, name) => (process.env.SHOTS === "0" ? null : page.screenshot({ path: join(SHOTS, name + ".png") }));
const until = (page, fn, timeout = 20000) => page.waitForFunction(fn, { timeout, polling: "raf" }).then(() => true, () => false);
const fly = (page) => page.evaluate(() => { const g = document.querySelector(".orbit").orbit; g.start(); g.auto(true); });
const done = (page) => page.browserContext().close();
/** text or buttons that stick out of the window */
const outside = (page) => page.evaluate(() => [...document.querySelectorAll(".orbit button, .orbit h1, .orbit .title p, .orbit .card, .orbit .score strong")].filter((e) => {
  const r = e.getBoundingClientRect();
  return r.width && (r.left < -1 || r.top < -1 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1);
}).map((e) => e.className || e.tagName));
const frames = (page, seconds) => page.evaluate((ms) => new Promise((ok) => {
  const f = []; let last = 0; const t0 = performance.now();
  const tick = (now) => { if (last) f.push(now - last); last = now; if (performance.now() - t0 < ms) requestAnimationFrame(tick); else { f.sort((a, b) => a - b); ok({ n: f.length, mid: f[f.length >> 1], p95: f[Math.floor((f.length - 1) * 0.95)] }); } };
  requestAnimationFrame(tick);
}), seconds * 1000);

try {
  // ---------- the way in and out ----------
  let page = await open(390, 844, { touch: true, hash: "#/games" });
  await page.waitForSelector('a[href="#/play/orbit"]', { timeout: 10000 });
  await page.evaluate(() => document.querySelector('a[href="#/play/orbit"]').click());
  check(await up(page, ".orbit[data-phase=title]"), "the games page opens Orbit");
  await sleep(2500); await shot(page, "title-390x844");
  check((await peek(page)).sound === "none", "sound off: the game opens no audio");
  check((await page.$eval(".orbit", (e) => getComputedStyle(e).touchAction)) === "none", "no scrolling or zooming by accident");
  await page.evaluate(() => document.querySelector(".orbit .bar .round").click());
  check(await until(page, () => location.hash === "#/games" && !document.querySelector(".orbit")), "X goes back where one came from");
  // leaving and coming again: the graphics are let go and made anew each time
  for (let i = 0; i < 12; i++) {
    await page.evaluate(() => (location.hash = "#/play/orbit"));
    await up(page, ".orbit[data-phase=title]");
    await sleep(150);
    await page.evaluate(() => document.querySelector(".orbit .bar .round").click());
    await until(page, () => !document.querySelector(".orbit"));
  }
  await page.evaluate(() => (location.hash = "#/play/orbit"));
  await up(page, ".orbit[data-phase=title]");
  await sleep(500);
  check((await peek(page)).kind === "webgl" && (await page.$$(".orbit canvas")).length === 1, "left and entered 13 times: still one picture, still WebGL");

  // ---------- one finger ----------
  await page.touchscreen.tap(195, 500);
  check(await up(page, ".orbit[data-phase=play]"), "a tap starts");
  await sleep(1200);
  let a = await peek(page);
  const t = await page.touchscreen.touchStart(195, 600);
  await sleep(500);
  let b = await peek(page);
  await t.end();
  check(b.held && b.vh < -2, `holding dives (${a.h.toFixed(1)} -> ${b.h.toFixed(1)})`);
  await sleep(900);
  let c = await peek(page);
  check(!c.held && c.h > b.h, `letting go drifts out (${b.h.toFixed(1)} -> ${c.h.toFixed(1)})`);

  // ---------- keyboard ----------
  await page.evaluate(() => document.querySelector(".orbit").orbit.menu());
  await page.keyboard.press("Space");
  check(await up(page, ".orbit[data-phase=play]"), "Space starts");
  await sleep(600);
  a = await peek(page);
  await page.keyboard.down("Space"); await sleep(500);
  b = await peek(page); await page.keyboard.up("Space");
  check(b.held && b.vh < -2, "Space held dives");
  await page.keyboard.press("KeyP");
  check(await up(page, ".orbit .pause"), "P pauses");
  a = await peek(page); await sleep(500); b = await peek(page);
  check(a.tick === b.tick, "paused: nothing moves");
  await page.keyboard.press("Escape");
  check(await until(page, () => !document.querySelector(".orbit .pause")), "Escape goes on");
  await page.evaluate(() => window.dispatchEvent(new Event("blur")));
  check(await up(page, ".orbit .pause"), "another window: paused");
  await page.evaluate(() => document.querySelector(".orbit .resume").click());
  await page.evaluate(() => { Object.defineProperty(document, "hidden", { value: true, configurable: true }); document.dispatchEvent(new Event("visibilitychange")); });
  check(await up(page, ".orbit .pause"), "hidden page: paused");
  await done(page);

  // ---------- controller ----------
  page = await open(1280, 720, { dpr: 1, before: () => {
    window.pad = { buttons: Array.from({ length: 17 }, () => ({ pressed: false })), axes: [0, 0, 0, 0] };
    navigator.getGamepads = () => [window.pad];
  } });
  await up(page, ".orbit[data-phase=title]");
  await sleep(300);
  const set = (i, v) => page.evaluate((i, v) => (window.pad.buttons[i].pressed = v), i, v);
  const press = async (i) => { await set(i, true); await sleep(120); await set(i, false); await sleep(120); };
  await press(0);
  check(await up(page, ".orbit[data-phase=play]"), "controller: A starts");
  await sleep(600); a = await peek(page);
  await set(0, true); await sleep(500);
  b = await peek(page); await set(0, false);
  check(b.held && b.vh < -2, "controller: A held dives");
  await sleep(700); a = await peek(page);
  await page.evaluate(() => (window.pad.axes[1] = 1)); await sleep(500);
  b = await peek(page); await page.evaluate(() => (window.pad.axes[1] = 0));
  check(b.vh < -2, "controller: stick down dives");
  await press(9);
  check(await up(page, ".orbit .pause"), "controller: menu button pauses");
  for (let i = 0; i < 6 && !(await page.evaluate(() => document.activeElement?.classList.contains("resume"))); i++) await press(15);
  await press(0);
  check(await until(page, () => !document.querySelector(".orbit .pause"), 4000), "controller: walks to Continue and presses it");
  await done(page);

  // ---------- sound ----------
  page = await open(390, 844, { touch: true, sound: true });
  await up(page, ".orbit[data-phase=title]");
  await page.touchscreen.tap(195, 500);
  check(await until(page, () => document.querySelector(".orbit").orbit.peek().sound === "running", 5000), "switch on: audio runs after the tap (muted browser)");
  await page.keyboard.press("KeyP");
  check(await until(page, () => document.querySelector(".orbit").orbit.peek().sound === "suspended", 4000), "paused: audio rests");
  await done(page);
  page = await open(390, 844, { touch: true });
  await up(page, ".orbit[data-phase=title]");
  await page.evaluate(() => { const g = document.querySelector(".orbit").orbit; g.mute(true); g.setSound(true); g.start(); });
  check((await peek(page)).sound === "none", "beside a party or call: no audio is opened");
  await done(page);

  // ---------- an end, and again ----------
  page = await open(390, 844, { touch: true });
  await up(page, ".orbit[data-phase=title]");
  await page.evaluate(() => { const g = document.querySelector(".orbit").orbit; g.start(); g.goto(2); g.peek().run.points = 12345678; });
  const t2 = await page.touchscreen.touchStart(195, 600);
  check(await up(page, ".orbit[data-phase=over]", 15000), "holding on ends the flight");
  await t2.end();
  let s = await peek(page);
  check(s.cause !== "", "the card says why: " + s.cause);
  await sleep(400); await shot(page, "end-390x844");
  check((await outside(page)).length === 0, "end card fits");
  const seed = s.seed;
  await page.touchscreen.tap(30, 800); await sleep(200);
  s = await peek(page);
  check(s.phase === "play" && s.score < 30 && s.seed === seed, "one tap: the same course again at once");
  check((await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("orbit")))).every((k) => k.startsWith("orbit2.")), "best scores are kept apart from the old game's");
  await done(page);

  // ---------- through the gate, and every sort of planet ----------
  page = await open(390, 844, { touch: true });
  await up(page, ".orbit[data-phase=title]");
  await fly(page);
  check(await until(page, () => document.querySelector(".orbit").orbit.peek().run.state === "sling", 45000), "the gate throws one on");
  await sleep(1400); await shot(page, "sling-390x844");
  check(await until(page, () => document.querySelector(".orbit").orbit.peek().run.index === 1, 8000), "and one arrives at the next planet");
  for (const n of [0, 1, 2, 3, 6, 41]) {
    await page.evaluate((n) => { const g = document.querySelector(".orbit").orbit; g.goto(n); g.auto(true); }, n);
    await sleep(5000); await shot(page, "world" + n + "-390x844");
    check((await peek(page)).state === "fly", "planet " + (n + 1) + " flies and draws");
  }
  await done(page);

  // ---------- reduced motion ----------
  page = await open(390, 844, { touch: true, reduced: true });
  await up(page, ".orbit[data-phase=title]");
  await fly(page); await sleep(5000);
  s = await peek(page);
  check(s.state === "fly" && s.s > 80, "with reduced motion it plays the same");
  await shot(page, "reduced-390x844");
  await done(page);

  // ---------- without WebGL2 ----------
  page = await open(390, 844, { touch: true, before: () => {
    const get = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (kind, o) { return kind === "webgl2" ? null : get.call(this, kind, o); };
  } });
  await up(page, ".orbit[data-phase=title]");
  await fly(page); await sleep(6000);
  s = await peek(page);
  check(s.kind === "2d" && s.state === "fly" && s.s > 80, "without WebGL2: a plain picture, the same game");
  await shot(page, "flat-390x844");
  await done(page);

  // ---------- languages, sizes, turning the phone ----------
  for (const lang of ["de", "en"]) for (const [w, h, touch] of [[360, 640, true], [390, 844, true], [844, 390, true], [640, 360, true], [768, 1024, true], [1920, 1080, false], [2560, 1440, false]]) {
    page = await open(w, h, { lang, touch, dpr: 1 });
    await up(page, ".orbit[data-phase=title]"); await sleep(900);
    let bad = await outside(page);
    if (lang === "de") await shot(page, `title-${w}x${h}`);
    await page.evaluate(() => { const g = document.querySelector(".orbit").orbit; g.start(); g.peek().run.points = 12345678; }); await sleep(500);
    bad = bad.concat(await outside(page));
    const words = await page.$eval(".orbit", (e) => e.innerText + e.getAttribute("aria-label"));
    check(bad.length === 0 && !words.includes("orbit."), `${lang} ${w}x${h} fits${bad.length ? ": " + bad.join(" ") : ""}`);
    await done(page);
  }
  page = await open(390, 844, { touch: true });
  await up(page, ".orbit[data-phase=title]"); await fly(page); await sleep(1000);
  a = await peek(page);
  await page.setViewport({ width: 844, height: 390, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
  await sleep(1500);
  b = await peek(page);
  check(b.width > b.height && a.width < a.height && b.state === "fly", `turning the phone: ${a.width}x${a.height} -> ${b.width}x${b.height}, the flight goes on`);
  await shot(page, "turned-844x390");
  await done(page);

  // ---------- frame times on a slow phone ----------
  page = await open(390, 844, { touch: true, dpr: 3 });
  await up(page, ".orbit[data-phase=title]");
  const cdp = await page.createCDPSession();
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 6 });
  await fly(page); await sleep(3000);
  let f = await frames(page, 12); s = await peek(page);
  console.log(`     6x slower CPU, this graphics chip: median ${f.mid.toFixed(1)} ms, 95% ${f.p95.toFixed(1)} ms, ${s.width}x${s.height}, quality ${s.quality.toFixed(2)}`);
  check(f.p95 < 20, "95% of frames under 20 ms on a slowed processor");
  await done(page);

  // ---------- a long flight: memory and frame times stay ----------
  page = await open(390, 844, { touch: true });
  await up(page, ".orbit[data-phase=title]"); await fly(page);
  const m = await page.createCDPSession();
  const heap = async () => { await m.send("HeapProfiler.collectGarbage"); return (await page.evaluate(() => performance.memory.usedJSHeapSize)) / 1e6; };
  const long = Number(process.env.LONG ?? 60);
  await sleep(10000);
  const early = await frames(page, 10);
  const first = await heap();
  let most = first, biggest = 0;
  for (let gone = 0; gone < long - 30; gone += 20) { await sleep(20000); most = Math.max(most, await heap()); biggest = Math.max(biggest, (await peek(page)).items); }
  const late = await frames(page, 10);
  const end = await heap();
  s = await peek(page);
  console.log(`     frames early: median ${early.mid.toFixed(1)}, 95% ${early.p95.toFixed(1)} ms; late: median ${late.mid.toFixed(1)}, 95% ${late.p95.toFixed(1)} ms; most things kept at once: ${biggest}`);
  check(s.state !== "dead" && end - first < 4 && late.p95 < early.p95 + 4, `${long} s of flying to planet ${s.index + 1}: heap ${first.toFixed(1)} -> ${end.toFixed(1)} MB (most ${most.toFixed(1)}), score ${s.score}`);
  await done(page);
  await browser.close();

  // ---------- no graphics chip at all: the software renderer ----------
  browser = await launch(false);
  page = await open(390, 844, { touch: true, dpr: 3 });
  await up(page, ".orbit[data-phase=title]", 30000); await fly(page);
  await sleep(20000);
  s = await peek(page);
  check(s.quality < 0.7 && s.state !== "dead", `software renderer: quality steps down by itself to ${s.quality.toFixed(2)} (${s.width}x${s.height})`);
  f = await frames(page, 8);
  console.log(`     software renderer: median ${f.mid.toFixed(0)} ms, 95% ${f.p95.toFixed(0)} ms`);
  await shot(page, "software-390x844");
  await done(page);

  check(errors.length === 0, "no errors in the console " + errors.slice(0, 3).join(" | "));
} catch (e) {
  check(false, "stopped: " + e.message);
} finally {
  await browser.close();
  server.close();
}
console.log(failed ? failed + " failed" : "all passed");
process.exit(failed ? 1 : 0);
