// One page in all ten languages, side by side.   BASE=... node lang-sheet.mjs <out-dir> <route> <name>
import puppeteer from "puppeteer-core";
const BASE = process.env.BASE ?? "http://localhost:8787", [out, route = "?demo#/home", name = "home"] = process.argv.slice(2);
const LANGS = ["de", "en", "es", "fr", "it", "nl", "pl", "pt", "pt-BR", "tr"];
const browser = await puppeteer.launch({ executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe", headless: true, args: ["--mute-audio", "--no-first-run"] });
const shots = [];
for (const lang of LANGS) {
  const ctx = await browser.createBrowserContext(), page = await ctx.newPage();
  await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
  await page.evaluateOnNewDocument((l) => { try { localStorage.setItem("lang", l); } catch {} }, lang);
  await page.goto(BASE + "/" + route, { waitUntil: "networkidle0" });
  await new Promise((r) => setTimeout(r, 1200));
  shots.push([lang, await page.screenshot({ encoding: "base64" })]);
  await ctx.close();
}
const page = await browser.newPage();
await page.setViewport({ width: 1600, height: 900 });
await page.setContent(`<body style="margin:0;background:#16171c;color:#fff;font:600 18px system-ui;display:grid;grid-template-columns:repeat(5,1fr);gap:14px;padding:14px">${shots.map(([l, s]) => `<figure style="margin:0"><figcaption>${l}</figcaption><img style="width:100%" src="data:image/png;base64,${s}"></figure>`).join("")}</body>`, { waitUntil: "load" });
await page.screenshot({ path: `${out}/${name}-alle-sprachen.png`, fullPage: true });
await browser.close();
