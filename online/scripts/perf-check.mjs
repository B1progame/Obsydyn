// How smooth moving around is on a throttled "phone" (390x844, 3x, touch): frames, long tasks and where
// the time goes. Demo only, served from the built files. Headless Chrome, not a real iPhone: compare runs.
//   node scripts/perf-check.mjs      (DIST=dir  RATES=4,6)
import puppeteer from "puppeteer-core";
import { createServer } from "node:http";
import { readFileSync, existsSync, statSync } from "node:fs";
import { join, extname } from "node:path";
import { setPriority, constants } from "node:os";

setPriority(constants.priority.PRIORITY_BELOW_NORMAL);
const DIST = process.env.DIST ?? join(import.meta.dirname, "..", "web", "dist");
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
const browser = await puppeteer.launch({ executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe", headless: true, args: ["--mute-audio", "--no-first-run"] });

async function run(rate) {
  const page = await browser.newPage();
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
  // no holiday film over the page while it is measured (today's greeting counts as given)
  await page.evaluateOnNewDocument(() => localStorage.setItem("greeted", "xmas" + new Date().toDateString()));
  await page.goto(BASE + "/?demo#/home", { waitUntil: "networkidle0" });
  await page.waitForSelector(".dock");
  const cdp = await page.createCDPSession();
  const layers = { n: 0 };
  cdp.on("LayerTree.layerTreeDidChange", (e) => { if (e.layers) layers.n = e.layers.filter((l) => l.drawsContent).length; });
  await cdp.send("LayerTree.enable");
  await cdp.send("Emulation.setCPUThrottlingRate", { rate });

  async function measure(name, act, ms = 1000) {
    await page.tracing.start({ categories: ["devtools.timeline", "disabled-by-default-devtools.timeline"] });
    await page.evaluate(() => {
      const m = (window.__m = { frames: [], long: 0, on: true });
      let last = performance.now();
      const step = (now) => { m.frames.push(now - last); last = now; if (m.on) requestAnimationFrame(step); };
      requestAnimationFrame(step);
      m.po = new PerformanceObserver((l) => l.getEntries().forEach((e) => (m.long += e.duration)));
      m.po.observe({ type: "longtask" });
    });
    await act();
    await sleep(ms);
    const m = await page.evaluate(() => { const m = window.__m; m.on = false; m.po.disconnect(); return { frames: m.frames, long: m.long }; });
    const trace = JSON.parse(Buffer.from(await page.tracing.stop()).toString());
    const sum = {};
    for (const e of trace.traceEvents) if (e.ph === "X" && /^(Layout|UpdateLayoutTree|Paint|RasterTask)$/.test(e.name)) sum[e.name] = (sum[e.name] ?? 0) + e.dur / 1000;
    const f = m.frames.slice(1);
    const r = { name, frames: f.length, dropped: f.reduce((a, d) => a + Math.max(0, Math.round(d / 16.7) - 1), 0), worst: Math.round(Math.max(0, ...f)), long: Math.round(m.long),
      style: Math.round(sum.UpdateLayoutTree ?? 0), layout: Math.round(sum.Layout ?? 0), paint: Math.round(sum.Paint ?? 0), raster: Math.round(sum.RasterTask ?? 0), layers: layers.n };
    console.log(`${rate}x ${name.padEnd(16)} frames ${r.frames} dropped ${r.dropped} worst ${r.worst}ms long ${r.long} style ${r.style} layout ${r.layout} paint ${r.paint} raster ${r.raster} layers ${r.layers}`);
    return r;
  }
  const go = (h) => page.evaluate((h) => (location.hash = h), h);
  const all = [];
  await sleep(1500);
  all.push(await measure("idle home", async () => {}, 2000));
  for (const tab of ["friends", "chats", "party", "family", "profile", "home"]) all.push(await measure("to " + tab, () => go("#/" + tab), 900));

  await go("#/chats");
  await sleep(800);
  await page.evaluate(() => document.querySelector(".conv-list a.row-item").click());
  await page.waitForSelector(".composer textarea");
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });
  await page.evaluate(async () => {
    const field = document.querySelector(".composer textarea"), form = field.closest("form");
    for (let i = 0; i < 160; i++) {
      field.value = `Nachricht ${i}: ${"ein etwas längerer Satz, ".repeat(1 + (i % 4))}`;
      field.dispatchEvent(new Event("input", { bubbles: true }));
      await new Promise((r) => setTimeout(r, 0));
      form.requestSubmit();
      await new Promise((r) => setTimeout(r, 0));
    }
  });
  await sleep(2500);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate });
  // six drags with a real finger (synthesizeScrollGesture with "touch" stopped after touchstart and measured nothing)
  const at = () => page.$eval(".messages", (m) => Math.round(m.scrollTop));
  const from = await at();
  all.push(await measure("scroll long chat", async () => {
    const touch = (type, y) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x: 195, y }] });
    for (let k = 0; k < 6; k++) {
      await touch("touchStart", 250);
      for (let i = 1; i <= 12; i++) { await touch("touchMove", 250 + i * 30); await sleep(16); }
      await touch("touchEnd");
      await sleep(100);
    }
  }, 200));
  const by = from - (await at());
  console.log(`${rate}x scrolled ${by}px`);
  if (by < 1000) { console.log("FAIL the chat did not scroll: the numbers above mean nothing"); process.exitCode = 1; }
  await go("#/home");
  await sleep(1200);
  all.push(await measure("drag dock", async () => {
    const box = await page.$eval(".dock", (n) => { const r = n.getBoundingClientRect(); return { x: r.x + 30, y: r.y + r.height / 2, w: r.width - 60 }; });
    const touch = (type, x) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y: box.y }] });
    await touch("touchStart", box.x);
    for (let i = 1; i <= 40; i++) { await touch("touchMove", box.x + (box.w * (i <= 20 ? i : 40 - i)) / 20); await sleep(16); }
    await touch("touchEnd");
  }, 300));
  const tabs = all.filter((r) => r.name.startsWith("to "));
  const total = (list, k) => list.reduce((a, r) => a + r[k], 0);
  console.log(`${rate}x SUM page changes: dropped ${total(tabs, "dropped")} long ${total(tabs, "long")} style ${total(tabs, "style")} layout ${total(tabs, "layout")} paint ${total(tabs, "paint")} raster ${total(tabs, "raster")}`);
  await page.close();
}
for (const rate of (process.env.RATES ?? "4,6").split(",").map(Number)) await run(rate);
await browser.close();
server.close();
