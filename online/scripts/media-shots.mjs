// Real-screen pictures of the chat's attachments, menus, camera, viewer, effects and of the microphone help, at
// phone and desktop widths, put together on one sheet per size. Demo only, served from the built files.
// Looks like an iPhone app (user agent, Home Screen mode), but is headless Chrome and not an iPhone.
//   node scripts/media-shots.mjs      (DIST=dir  SHOTS=dir  ONLY=390)
import puppeteer from "puppeteer-core";
import { createServer } from "node:http";
import { mkdirSync, readFileSync, existsSync, statSync, writeFileSync } from "node:fs";
import { join, extname } from "node:path";
import { tmpdir, setPriority, constants } from "node:os";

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
const browser = await puppeteer.launch({ executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe", headless: true, args: ["--mute-audio", "--no-first-run", "--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"] });
const PWA = { top: 59, bottom: 34, left: 0, right: 0 };
const SIZES = [["320", 320, 568, { top: 20, bottom: 0, left: 0, right: 0 }], ["375", 375, 667, PWA], ["390", 390, 844, PWA], ["430", 430, 932, PWA], ["land", 844, 390, { top: 0, bottom: 21, left: 59, right: 59 }], ["1280", 1280, 800, null]];
const PICTURE = join(tmpdir(), "obsydyn-shot.png");

async function run([key, w, h, insets]) {
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  const phone = !!insets;
  await page.setViewport({ width: w, height: h, deviceScaleFactor: 1, isMobile: phone, hasTouch: phone });
  if (phone && !process.env.ANDROID) {
    await page.setUserAgent("Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148");
  }
  if (phone) {
    await (await page.createCDPSession()).send("Emulation.setSafeAreaInsetsOverride", { insets });
  }
  await page.evaluateOnNewDocument((phone) => {
    localStorage.setItem("lang", "de");
    localStorage.setItem("greeted", "xmas" + new Date().toDateString());
    if (phone) Object.defineProperty(navigator, "standalone", { value: true });
  }, phone);
  await page.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "reduce" }]);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(BASE + "/?demo#/chats/mia", { waitUntil: "networkidle0" });
  await sleep(900);
  if (key === "320") writeFileSync(PICTURE, await page.screenshot());
  const shots = [];
  const click = async (sel, re = ".") => {
    const ok = await page.evaluate((s, r) => { const e = [...document.querySelectorAll(s)].find((e) => e.getClientRects().length && new RegExp(r, "i").test(e.textContent + " " + (e.getAttribute("aria-label") ?? ""))); e?.click(); return !!e; }, sel, re);
    if (!ok) console.log(key, "missing", sel, re);
    await sleep(450);
    return ok;
  };
  const snap = async (label) => {
    await sleep(150);
    await page.addStyleTag({ content: ".toasts { display: none !important }" });
    shots.push({ label: `${label} ${key}`, data: await page.screenshot({ encoding: "base64" }) });
    const found = await page.evaluate(() => {
      const out = [], root = [...document.querySelectorAll("dialog[open]")].at(-1) ?? document.body;
      if (document.documentElement.scrollWidth > innerWidth + 1) out.push("too wide");
      for (const e of root.querySelectorAll("button, a[href], input:not([type=file]), textarea, summary")) {
        const r = e.getBoundingClientRect();
        if (!r.width || !e.checkVisibility() || e.closest("[inert], .msg, p, .thread > .nights-drawer") || e.matches(".skip")) continue;
        if (e.offsetWidth < 43.5 || e.offsetHeight < 43.5) out.push(`small ${(e.getAttribute("aria-label") || e.textContent).trim().slice(0, 18)} ${e.offsetWidth}x${e.offsetHeight}`);
        if (r.right > innerWidth + 1 || r.left < -1) out.push(`off the side ${(e.getAttribute("aria-label") || e.textContent).trim().slice(0, 18)}`);
      }
      for (const e of root.querySelectorAll("button span, b, h2, .live-text span")) if (e.clientWidth && getComputedStyle(e).overflow !== "visible" && e.scrollWidth > e.clientWidth + 1) out.push(`cut ${e.textContent.trim().slice(0, 24)}`);
      return out;
    });
    if (found.length) console.log(key, label, [...new Set(found)].join("; ").slice(0, 250));
  };
  const escape = async () => { await page.keyboard.press("Escape"); await sleep(350); };

  await snap("chat");
  await click(".attach .plus");
  await snap("attach");
  await click(".attach [role=menuitem]", "GIF|Sticker");
  await snap("stickers");
  await click("dialog[open] button:has(svg)", "^(?!.*(Schlie|Close)).*(Herz|Heart|Feuer|Stern|Party|Danke|GG|Ja|Hallo)");
  await escape();
  await snap("sticker sent");
  await page.evaluate(() => { const all = document.querySelectorAll(".msg .content"); all[all.length - 1]?.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true })); });
  await sleep(450);
  await snap("menu");
  await click("dialog[open] .react button");
  await snap("reaction");
  await page.evaluate(() => { const all = document.querySelectorAll(".msg .content"); all[all.length - 1]?.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true })); });
  await sleep(450);
  await click("dialog[open] [role=menuitem]", "Für mich|for me");
  await snap("undo bar");
  await page.type(".composer textarea", "Ein Effekt für dich");
  await click(".attach .plus");
  await click(".attach [role=menuitem]", "Effekt|effect");
  await snap("effects");
  await escape();
  await page.$eval(".composer textarea", (e) => { e.value = ""; e.dispatchEvent(new Event("input", { bubbles: true })); e.blur(); });
  const input = await page.$(".attach input[type=file]:not([capture])");
  await input.uploadFile(PICTURE);
  await sleep(1500);
  await snap("preview");
  await click("dialog[open] .go");
  await sleep(1500);
  await snap("photo sent");
  await click(".msg .content button:has(img)");
  await snap("viewer");
  await escape();
  await click(".attach .plus");
  await click(".attach [role=menuitem]", "Kamera|Camera");
  await sleep(1200);
  await snap("camera");
  await escape();
  // the party, the bar that follows one around, and the two helps for the microphone
  await page.evaluate(() => (location.hash = "#/party"));
  await sleep(500);
  await click(".columns .pair button");
  await sleep(800);
  await snap("party");
  await page.evaluate(() => (location.hash = "#/settings/calls"));
  await sleep(600);
  await snap("live bar");
  await page.evaluate(() => document.querySelector(".live-glass")?.insertAdjacentHTML("beforebegin", '<div class="live-again" style="display:grid;justify-items:center;margin-bottom:8px"><button class="btn primary">Mikrofon wieder erlauben</button></div>'));
  await page.evaluate(() => (location.hash = "#/chats/mia"));
  await sleep(600);
  await page.evaluate(() => { if (!document.querySelector(".live-again")) document.querySelector(".live-glass")?.insertAdjacentHTML("beforebegin", '<div class="live-again" style="display:grid;justify-items:center;margin-bottom:8px"><button class="btn primary">Mikrofon wieder erlauben</button></div>'); });
  await snap("chat with bar");
  await page.evaluate(() => (location.hash = "#/settings/calls"));
  await sleep(600);
  await page.evaluate(() => { const d = document.querySelector(".miclog"); if (d) { d.open = true; d.scrollIntoView({ block: "center" }); } });
  await sleep(400);
  await snap("mic log");
  await page.evaluate(() => document.querySelector(".safari-move")?.scrollIntoView({ block: "center" }));
  await snap("safari move");
  if (errors.length) console.log(key, "errors", errors.join(" | ").slice(0, 200));

  const sheet = await ctx.newPage();
  const shown = Math.min(w, 640), across = key === "land" ? 3 : key === "1280" ? 3 : 6;
  await sheet.setViewport({ width: across * (shown + 10) + 10, height: 100 });
  await sheet.setContent(`<body style="margin:0;padding:5px;background:#777;display:flex;flex-wrap:wrap;gap:10px;align-items:flex-start;font:13px sans-serif">${shots.map((s) => `<figure style="margin:0">${s.label}<br><img width="${shown}" src="data:image/png;base64,${s.data}"></figure>`).join("")}</body>`);
  await sheet.screenshot({ path: join(SHOTS, `media-${key}.png`), fullPage: true });
  await ctx.close();
}
for (const size of SIZES) if (!process.env.ONLY || process.env.ONLY.split(",").includes(size[0]) || size[0] === "320") await run(size).catch((e) => console.log(size[0], "script", e.message.slice(0, 200)));
await browser.close();
server.close();
