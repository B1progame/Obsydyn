// Pictures of the party, the chat head and every page on phone sizes, put together on sheets to look at,
// plus a few measurements (too wide, targets under 44 px, things caught under the navigation). Demo only.
//   node scripts/party-shots.mjs party|pages      (DIST=dir  SHOTS=dir)
import puppeteer from "puppeteer-core";
import { createServer } from "node:http";
import { mkdirSync, readFileSync, existsSync, statSync, writeFileSync } from "node:fs";
import { join, extname } from "node:path";
import { setPriority, constants } from "node:os";

setPriority(constants.priority.PRIORITY_BELOW_NORMAL);
const DIST = process.env.DIST ?? join(import.meta.dirname, "..", "web", "dist");
const SHOTS = process.env.SHOTS ?? join(import.meta.dirname, "..", "..", "review", "online", "shots9");
mkdirSync(SHOTS, { recursive: true });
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
const PWA = { top: 59, bottom: 34, left: 0, right: 0 }, LAND = { top: 0, bottom: 21, left: 59, right: 59 };
const SIZES = { 320: [320, 568, { top: 20, bottom: 0, left: 0, right: 0 }], 375: [375, 667, PWA], 390: [390, 844, PWA], 430: [430, 932, PWA], land: [844, 390, LAND] };

async function open(size, lang) {
  const [w, h, insets] = SIZES[size];
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  await page.setViewport({ width: w, height: h, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  await (await page.createCDPSession()).send("Emulation.setSafeAreaInsetsOverride", { insets });
  // no holiday film over the page while it is measured (today's greeting counts as given)
  await page.evaluateOnNewDocument(() => localStorage.setItem("greeted", "xmas" + new Date().toDateString()));
  await page.evaluateOnNewDocument((l) => localStorage.setItem("lang", l), lang);
  await page.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "reduce" }]);
  await page.goto(BASE + "/?demo#/home", { waitUntil: "networkidle0" });
  return page;
}
const go = async (page, hash) => { await page.evaluate((h) => (location.hash = h), "#/" + hash); await sleep(350); };
const click = async (page, sel, n = 0) => { const found = await page.evaluate((s, n) => { const e = document.querySelectorAll(s)[n]; e?.click(); return !!e; }, sel, n); await sleep(350); return found; };
const measure = (page) => page.evaluate(() => {
  const out = [];
  if (document.documentElement.scrollWidth > innerWidth + 1) out.push("too wide " + document.documentElement.scrollWidth);
  for (const e of document.querySelectorAll("button, a[href], input, select, textarea")) {
    const r = e.getBoundingClientRect();
    if (!r.width || getComputedStyle(e).visibility === "hidden" || e.closest("[inert], .skip") || e.matches(".skip")) continue;
    const box = e.matches("input[type=checkbox], input[type=radio], input[type=range]") ? e.closest("label")?.getBoundingClientRect() ?? r : r;
    if (box.width < 43 || box.height < 43) out.push(`small ${(e.getAttribute("aria-label") || e.textContent || e.className).trim().slice(0, 24)} ${Math.round(box.width)}x${Math.round(box.height)}`);
  }
  // text cut off inside its box
  for (const e of document.querySelectorAll("main :is(h1,h2,h3,p,b,span,button,small,figcaption), .dock-label")) {
    const c = getComputedStyle(e);
    if (e.clientWidth && c.overflow !== "visible" && (e.scrollWidth > e.clientWidth + 1) && !e.matches(".sr-only")) out.push(`cut ${e.textContent.trim().slice(0, 24)}`);
  }
  return [...new Set(out)];
});
async function sheet(name, shots) {
  const page = await browser.newPage();
  const width = Math.min(2000, shots.reduce((a, s) => a + s.w + 12, 12));
  await page.setViewport({ width, height: 100 });
  await page.setContent(`<body style="margin:0;background:#777;display:flex;flex-wrap:wrap;gap:12px;padding:6px;align-items:flex-start;font:13px sans-serif">${shots.map((s) => `<figure style="margin:0"><figcaption>${s.label}</figcaption><img width="${s.w}" src="data:image/png;base64,${s.data}"></figure>`).join("")}</body>`);
  await page.screenshot({ path: join(SHOTS, name + ".png"), fullPage: true });
  await page.close();
}
// the real screen, at the top and (when the page is longer) scrolled to its end: never a picture of the whole page
const snap = async (page, label, shots, size, scroll = false) => {
  await page.addStyleTag({ content: ".toasts { display: none !important }" });
  await page.evaluate(() => scrollTo(0, 0));
  await sleep(120);
  shots.push({ label: `${label} ${size}`, w: SIZES[size][0], data: await page.screenshot({ encoding: "base64" }) });
  let m = await measure(page);
  if (scroll && (await page.evaluate(() => document.documentElement.scrollHeight > innerHeight + 4))) {
    await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
    await sleep(200);
    shots.push({ label: `${label} ${size} end`, w: SIZES[size][0], data: await page.screenshot({ encoding: "base64" }) });
    // at the very end nothing one can press may still lie under the navigation
    m = m.concat(await page.evaluate(() => {
      const dock = document.querySelector(".dock")?.getBoundingClientRect();
      return !dock?.height ? [] : [...document.querySelectorAll("main :is(button, a, input, select, textarea, p)")].filter((e) => { const r = e.getBoundingClientRect(); return r.height && r.bottom > dock.top + 1 && r.top < dock.bottom; }).map((e) => "under the dock " + e.textContent.trim().slice(0, 20));
    }));
    await page.evaluate(() => scrollTo(0, 0));
  }
  if (m.length) console.log(label, size, [...new Set(m)].join("; ").slice(0, 300));
};
// names as long as they get
const longNames = (page) => page.evaluate(() => {
  const long = ["Maximiliane-Charlotte Hohenzollern", "Aleksandrowitschinski", "Jean-Christophe von und zu", "Bo"];
  [...document.querySelectorAll(".seat:not(.free) .seat-name > span")].forEach((e, i) => { if (!/^(Du|You)$/.test(e.textContent)) e.textContent = long[i % long.length]; });
});

const mode = process.argv[2] ?? "party";
if (mode === "party") {
  for (const [lang, sizes] of [["de", ["320", "375", "390", "430", "land"]], ["en", ["320", "390", "land"]]]) {
    const states = { lobby: [], three: [], five: [], cams: [], share: [], long: [] };
    for (const size of sizes) {
      let page = await open(size, lang);
      await go(page, "party");
      await snap(page, "free", states.lobby, size, true);
      await click(page, ".columns .pair button");
      await sleep(500);
      await snap(page, "joined3", states.three, size, true);
      await click(page, ".party-bar .ctl", 0); // mute
      await click(page, ".party-bar .ctl", 1); // camera
      await snap(page, "cam+muted", states.cams, size, true);
      await click(page, ".party-bar .ctl", 2); // share
      await sleep(400);
      await snap(page, "sharing", states.share, size, true);
      await page.browserContext().close();
      page = await open(size, lang);
      await go(page, "party");
      await click(page, ".columns .link"); // not now
      for (let i = 0; i < 4; i++) { await click(page, ".seat.free button"); await click(page, "dialog[open] .chip-person:not([aria-pressed=true])"); await click(page, "dialog[open] .btn.big"); }
      await snap(page, "picked", states.lobby, size, true);
      await click(page, ".table-start .btn.primary");
      await sleep(500);
      await snap(page, "full", states.five, size, true);
      await longNames(page);
      await sleep(100);
      await snap(page, "long", states.long, size, true);
      await page.browserContext().close();
    }
    for (const [k, v] of Object.entries(states)) await sheet(`party-${lang}-${k}`, v);
  }
} else {
  for (const lang of ["de", "en"]) {
    for (const size of lang === "de" ? ["320", "390", "land"] : ["375", "430"]) {
      const shots = [], page = await open(size, lang);
      for (const hash of ["home", "friends", "chats", "family", "profile", "settings", "pc", "quests", "link"]) {
        await go(page, hash);
        await sleep(200);
        await snap(page, hash, shots, size, true);
      }
      await go(page, "chats");
      await click(page, ".conv-list a.row-item");
      await snap(page, "chat", shots, size);
      await go(page, "chats");
      await click(page, ".conv-list a.row-item", 1);
      await snap(page, "chat2", shots, size);
      await sheet(`pages-${lang}-${size}`, shots);
      await page.browserContext().close();
    }
  }
}
await browser.close();
server.close();
