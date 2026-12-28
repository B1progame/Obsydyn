// The game "Welle" (inside: pendel) in a real browser, inside the whole app in demo mode (no server is needed or touched).
// node pendel-check.mjs   (env: DIST = a finished build, PORT, SHOTS = 0 to skip the pictures, MEM = seconds of
// real play after which the memory is weighed again, e.g. 300)
import { createServer } from "node:http";
import { readFile, mkdir, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, extname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import puppeteer from "puppeteer-core";

const WEB = fileURLToPath(new URL("../web", import.meta.url));
const SHOTS = process.env.SHOTDIR ?? fileURLToPath(new URL("../../review/online/shots-welle", import.meta.url));
const PORT = Number(process.env.PORT ?? 9411), BASE = `http://localhost:${PORT}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let dist = process.env.DIST;
if (!dist) {
  // built into a throwaway folder, without the plugin of vite.config.ts that touches the worker's files
  const load = (name, file) => import(pathToFileURL(join(WEB, "node_modules", name, file)).href);
  const { build } = await load("vite", "dist/node/index.js");
  const { svelte, vitePreprocess } = await load("@sveltejs/vite-plugin-svelte", "src/index.js");
  dist = await mkdtemp(join(tmpdir(), "pendel-dist-"));
  await build({ configFile: false, root: WEB, logLevel: "warn", define: { __BUILD_DATE__: '"test"' }, plugins: [svelte({ configFile: false, preprocess: vitePreprocess() })], build: { outDir: dist, emptyOutDir: true, target: "es2022" } });
}
const TYPES = { ".js": "text/javascript", ".css": "text/css", ".html": "text/html", ".svg": "image/svg+xml", ".png": "image/png", ".webmanifest": "application/manifest+json", ".woff2": "font/woff2" };
const server = createServer(async (rq, rs) => {
  const path = new URL(rq.url, BASE).pathname;
  const file = await readFile(join(dist, path === "/" ? "index.html" : path)).catch(() => null);
  rs.writeHead(file ? 200 : 404, { "content-type": TYPES[path === "/" ? ".html" : extname(path)] ?? "application/octet-stream" });
  rs.end(file ?? "");
});
await new Promise((r) => server.listen(PORT, r));
await mkdir(SHOTS, { recursive: true });

const browser = await puppeteer.launch({ executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe", headless: true, protocolTimeout: 120000, args: ["--mute-audio", "--no-first-run", "--autoplay-policy=no-user-gesture-required", "--use-angle=d3d11", "--enable-gpu"] });
let failed = 0;
const errors = [];
const check = (ok, what) => { if (!ok) failed++; console.log(ok ? "ok  " : "FAIL", what); };

async function open(width, height, { touch = true, lang = "de", hash = "#/play/pendel", sound = false, reduced = false, flat = false, dpr = 2 } = {}) {
  const context = await browser.createBrowserContext(), page = await context.newPage();
  await page.setViewport({ width, height, deviceScaleFactor: dpr, hasTouch: touch, isMobile: touch });
  if (reduced) await page.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "reduce" }]);
  await page.evaluateOnNewDocument((lang, sound, flat) => {
    localStorage.setItem("lang", lang);
    if (sound) localStorage.setItem("play.sound", "1");
    if (flat) { const real = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (kind, o) { return kind === "webgl2" ? null : real.call(this, kind, o); }; }
  }, lang, sound, flat);
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  await page.goto(`${BASE}/?demo${hash}`, { waitUntil: "load" });
  if (hash.startsWith("#/play")) await page.waitForFunction(() => document.querySelector(".pendel")?.pendel, { timeout: 15000 });
  await sleep(500);
  return page;
}
const state = (page) => page.evaluate(() => {
  const p = document.querySelector(".pendel").pendel.peek(), r = p.run;
  return { phase: p.phase, held: p.held, kind: p.kind, sound: p.sound, tick: r.tick, z: r.z, score: r.score, alive: r.alive, world: r.world, width: p.width };
});
const game = (page, code, arg) => page.evaluate(`(async () => { const g = document.querySelector(".pendel").pendel, arg = ${JSON.stringify(arg ?? null)}; ${code} })()`);
const shot = (page, name) => (process.env.SHOTS === "0" ? null : page.screenshot({ path: join(SHOTS, name + ".png") }));
/** holds the weight until the crystal breaks, on a clock moved by hand */
const crash = (page) => game(page, `g.manual(true); g.auto(false); for (let i = 0; i < 4000 && g.peek().run.alive; i++) g.advance(0.1); g.advance(1.2);`);

// ---------- names, inputs, pause ----------
let page = await open(390, 844);
const text = () => page.evaluate(() => document.querySelector(".pendel").innerText);
check((await text()).includes("Welle") && !/pendel/i.test(await text()), "the title says Welle");
await shot(page, "title");
const cdp = await page.createCDPSession();
await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: 195, y: 500 }] });
await sleep(500);
let s = await state(page);
check(s.phase === "play" && s.held && s.z > 0, "a finger starts and holds");
await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
await sleep(100);
check(!(await state(page)).held, "and lets go");
for (const [name, down, up] of [
  ["space", () => page.keyboard.down("Space"), () => page.keyboard.up("Space")],
  ["mouse", async () => { await page.mouse.move(195, 500); await page.mouse.down(); }, () => page.mouse.up()],
  ["controller", () => page.evaluate(() => { window.pad = { buttons: Array.from({ length: 17 }, () => ({ pressed: false })), axes: [0, 0] }; navigator.getGamepads = () => [window.pad]; return new Promise((r) => setTimeout(() => r((window.pad.buttons[0].pressed = true)), 100)); }), () => page.evaluate(() => (window.pad.buttons[0].pressed = false))],
]) {
  await down(); await sleep(150);
  const on = (await state(page)).held; await up(); await sleep(150);
  check(on && !(await state(page)).held, name + " holds and lets go");
}
await shot(page, "play");
for (const [name, stop] of [["the P key", () => page.keyboard.press("KeyP")], ["losing focus", () => page.evaluate(() => dispatchEvent(new Event("blur")))], ["a hidden tab", () => page.evaluate(() => { Object.defineProperty(document, "hidden", { value: true, configurable: true }); document.dispatchEvent(new Event("visibilitychange")); delete document.hidden; })]]) {
  await stop(); await sleep(150);
  const a = (await state(page)).tick; await sleep(300);
  check((await state(page)).tick === a && !!(await page.$(".pendel .resume")), name + " pauses");
  await page.click(".pendel .resume"); await sleep(300);
  check((await state(page)).tick > a, "and goes on");
}
await page.setViewport({ width: 844, height: 390, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
await sleep(400);
s = await state(page);
check(s.width > 390 && s.alive, "survives turning the phone");
await shot(page, "landscape");
await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, hasTouch: true, isMobile: true });

// ---------- the end, the record, again ----------
await crash(page);
await sleep(600);
s = await state(page);
check(s.phase === "over" && !!(await page.$(".pendel .card")), "a run ends with a card");
await shot(page, "end");
const best = await page.evaluate(() => JSON.parse(localStorage.getItem("pendel2.best.daily") ?? "null"));
check(best?.score === s.score && s.score > 0, "the record is kept: " + s.score);
if (await page.$(".pendel .challenge")) {
  await page.click(".pendel .challenge");
  check((await page.$$(".pendel .friends button")).length > 0, "the family list opens");
  // the dare: words with the score in the composer, the course as a card above it, no address
  await page.click(".pendel .friends button");
  await page.waitForSelector(".composer textarea", { timeout: 8000 }); await sleep(700);
  const words = await page.$eval(".composer textarea", (x) => x.value);
  check(words.includes("Welle") && !/pendel|https?:/i.test(words) && !!(await page.$(".dare.waiting")), "the words stand in the composer, the course waits as a card: " + words);
  await page.evaluate(() => (location.hash = "#/play/pendel"));
  await page.waitForFunction(() => document.querySelector(".pendel")?.pendel);
  await sleep(500);
} else check(false, "no button to challenge the family");
// another run to its end, for "again"
await game(page, `g.manual(true); g.start();`);
await crash(page);
await sleep(600);
await game(page, `g.manual(false);`);
const t0 = Date.now();
await page.mouse.click(195, 790);
await page.waitForFunction(() => document.querySelector(".pendel").pendel.peek().phase === "play");
check(Date.now() - t0 < 1000, "a tap starts the next run within a second");
await page.click(".pendel .leave"); await sleep(600);
check(!(await page.$(".pendel")), "X leaves");
await page.evaluate(() => (location.hash = "#/games")); await sleep(1200);
const games = await page.evaluate(() => ({ text: document.body.innerText, img: [...document.images].find((i) => i.src.endsWith("/games/pendel.webp"))?.naturalWidth }));
check(games.text.includes("Welle") && !/pendel/i.test(games.text) && games.text.includes(await page.evaluate(() => JSON.parse(localStorage.getItem("pendel2.best.daily")).score.toLocaleString("de"))), "the games page shows name and record");
check(games.img === 720, "and the new picture");
await shot(page, "games");
await page.evaluate(() => (location.hash = "#/play/pendel")); await sleep(1500);
check((await state(page)).phase === "title", "coming back shows the title");
await page.browserContext().close();

// ---------- the storm ----------
page = await open(390, 844);
await game(page, `g.manual(true); g.start(); g.auto(true); g.advance(10);`);
check(!(await page.$(".pendel .meter")), "the first seconds are calm");
await game(page, `g.advance(15);`);
check(!!(await page.$(".pendel .meter")), "then the storm shows how far behind it is");
await crash(page);
await sleep(600);
check(await page.evaluate(() => document.querySelector(".pendel .cause")?.textContent.includes("Sturm")), "a slow flight is caught, and the card says so");
await shot(page, "storm");
await page.browserContext().close();

// ---------- other people, other screens ----------
page = await open(360, 640, { lang: "en", reduced: true });
check((await page.evaluate(() => document.querySelector(".pendel h1").innerText.trim())) === "Wave", "in English it is Wave");
await game(page, `g.manual(true); g.start(); g.auto(true); g.advance(20);`);
check((await state(page)).alive, "reduced motion flies too");
await shot(page, "small-reduced");
check((await state(page)).sound === "none", "sound off opens nothing");
await page.browserContext().close();
page = await open(2560, 1440, { touch: false, dpr: 1, sound: true });
await page.keyboard.down("Space"); await sleep(400); await page.keyboard.up("Space");
check((await state(page)).sound === "running", "sound on runs");
await game(page, `g.manual(true); g.auto(true); g.goto(1); g.advance(4);`);
check((await state(page)).world >= 1, "reaches the second world");
await shot(page, "wide");
await page.browserContext().close();
page = await open(390, 844, { flat: true });
await game(page, `g.manual(true); g.start(); g.auto(true); g.advance(12);`);
s = await state(page);
check(s.kind === "2d" && s.alive && s.z > 200, "without WebGL2 it is painted flat and plays");
await shot(page, "flat");
await page.browserContext().close();

// ---------- memory ----------
page = await open(390, 844);
const meter = await page.createCDPSession();
const heap = async () => { await meter.send("HeapProfiler.collectGarbage"); return (await meter.send("Runtime.getHeapUsage")).usedSize / 1e6; };
await game(page, `g.manual(true); g.start(); g.auto(true); g.advance(30);`);
const before = await heap();
for (let i = 0; i < 30; i++) await game(page, `g.advance(10);`);
let after = await heap();
s = await state(page);
check(s.alive && s.z > 6000 && after - before < 4, `five more minutes of flight (${(s.z / 1000).toFixed(1)} km): memory ${before.toFixed(1)} -> ${after.toFixed(1)} MB`);
if (process.env.MEM) {
  await game(page, `g.manual(false);`);
  await sleep(10000);
  const a = await heap();
  for (let left = Number(process.env.MEM); left > 0; left -= 20) await sleep(Math.min(20, left) * 1000);
  after = await heap();
  check((await state(page)).alive && after - a < 4, `${process.env.MEM} s of real play: memory ${a.toFixed(1)} -> ${after.toFixed(1)} MB`);
}

check(!errors.length, "no errors in the console " + errors.slice(0, 3).join(" | "));
await browser.close();
server.close();
console.log(failed ? `${failed} checks failed` : "all checks passed");
process.exit(failed ? 1 : 0);
