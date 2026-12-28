// The Home Screen app of an iPhone: only the page box scrolls, never the document, so the bar cannot drift.
// Needs only the built files: BASE=http://localhost:9171 (python -m http.server in web/dist), uses the demo.
import puppeteer from "puppeteer-core";
const BASE = process.env.BASE ?? "http://localhost:8795", sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (ok, msg) => { if (!ok) failed++; console.log((ok ? "ok   " : "FAIL ") + msg); };
const b = await puppeteer.launch({ executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe", headless: true, args: ["--mute-audio"] });
const open = async (app) => {
  const p = await (await b.createBrowserContext()).newPage(), errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await p.setUserAgent("Mozilla/5.0 (iPhone; CPU iPhone OS 26_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.6 Mobile/15E148 Safari/604.1");
  await p.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
  await p.evaluateOnNewDocument((a) => { localStorage.setItem("lang", "de"); Object.defineProperty(navigator, "standalone", { get: () => a }); }, app);
  await p.goto(BASE + "/?demo#/settings", { waitUntil: "networkidle0" });
  await p.waitForSelector(".dock"); await sleep(900);
  const cdp = await p.createCDPSession();
  const swipe = async (y0, y1, n = 6) => { const t = (type, y) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x: 200, y }] }); await t("touchStart", y0); for (let i = 1; i <= n; i++) { await t("touchMove", y0 + ((y1 - y0) * i) / n); await sleep(12); } await t("touchEnd"); await sleep(250); };
  const at = () => p.evaluate(() => { const x = document.querySelector(".page"), d = document.querySelector(".dock").getBoundingClientRect(); return { doc: Math.round(scrollY), box: Math.round(x.scrollTop), left: Math.round(x.scrollHeight - x.scrollTop - x.clientHeight), gap: Math.round(innerHeight - d.bottom), room: document.documentElement.scrollHeight - innerHeight, wide: document.documentElement.scrollWidth - innerWidth }; });
  // a finger that taps ends the swing of the last swipe; a click by script does not, so wait for it
  const still = async () => { for (let last = -1, i = 0; i < 40; i++) { const s = await at(), now = s.doc + s.box; if (now === last) return now; last = now; await sleep(120); } };
  const tap = async (name) => { await still(); await p.evaluate((n) => [...document.querySelectorAll(".dock a")].find((a) => a.getAttribute("href") === "#/" + n).click(), name); await sleep(900); };
  return { p, swipe, at, tap, errors };
};
{
  const { p, swipe, at, tap, errors } = await open(true);
  const first = await at();
  check(first.room === 0 && first.wide === 0, "app: the document itself has nothing to scroll");
  await swipe(650, 250);
  const mid = await at();
  check(mid.doc === 0 && mid.box > 200 && mid.gap === first.gap, `app: a swipe moves the page (${mid.box}), the bar stays ${mid.gap} px above the edge`);
  for (let i = 0; i < 14; i++) await swipe(700, 100, 4);
  const end = await at();
  check(end.left <= 1 && end.doc === 0 && end.gap === first.gap, `app: down to the very end, the bar still at ${end.gap}`);
  const last = await p.evaluate(() => { const all = [...document.querySelectorAll("main button, main a")].filter((e) => e.offsetParent); return document.querySelector(".dock").getBoundingClientRect().top - all.at(-1).getBoundingClientRect().bottom; });
  check(last > 0, "app: the last button is clear of the bar");
  if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + "/shell-end.png" });
  for (const name of ["home", "chats", "party", "games", "profile"]) { await swipe(650, 250); await tap(name); const s = await at(); check(s.box === 0 && s.doc === 0 && s.gap === first.gap && s.room === 0, `app: ${name} starts at the top`); if (process.env.SHOTS) await p.screenshot({ path: `${process.env.SHOTS}/shell-${name}.png` }); }
  await tap("chats");
  await p.evaluate(() => document.querySelector(".chats a.row-item")?.click()); await sleep(900);
  if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + "/shell-chat.png" });
  const box = await p.evaluate(() => { const r = document.querySelector(".composer")?.getBoundingClientRect(); return r && { b: r.bottom, h: innerHeight }; });
  check(box && box.b <= box.h + 1 && box.b > box.h - 60, "app: in a conversation the writing line sits at the bottom");
  check(!errors.length, "app: no errors " + errors.join(" / "));
}
{
  const { swipe, at, tap } = await open(false);
  await swipe(650, 250);
  const s = await at();
  check(s.doc > 200 && s.box === 0, "Safari: the document scrolls as before, the address bar can fold");
  await tap("chats");
  check((await at()).doc === 0, "Safari: another page starts at the top");
}
await b.close();
console.log(failed ? failed + " FAILED" : "all passed");
process.exit(failed ? 1 : 0);
