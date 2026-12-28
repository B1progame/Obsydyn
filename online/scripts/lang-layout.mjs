// Every main page in every language at three sizes: nothing wider than the screen, nothing cut.
//   BASE=http://localhost:8787 node lang-layout.mjs [shot-dir]
import puppeteer from "puppeteer-core";
const BASE = process.env.BASE ?? "http://localhost:8787", sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const LANGS = (process.env.LANGS ?? "en,de,es,fr,it,nl,pl,pt,pt-BR,tr").split(",");
const SIZES = [[360, 640, true], [390, 844, true], [1280, 800, false]];
const PAGES = process.env.PAGES?.split(",") ?? ["", "?signin", "?register", "?demo#/home", "?demo#/chats", "?demo#/friends", "?demo#/party", "?demo#/games", "?demo#/pc", "?demo#/family", "?demo#/profile", "?demo#/settings", "?demo#/settings/appearance",
  "?demo#/settings/notifications", "?demo#/settings/devices", "?demo#/settings/privacy", "?demo#/settings/about", "?demo#/settings/calls", "?demo#/quests", "?demo#/play", "?demo#/wrapped", "?demo#/admin"];
const browser = await puppeteer.launch({ executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe", headless: true, args: ["--mute-audio", "--no-first-run"] });
const found = new Map();
await Promise.all(LANGS.map(async (lang) => {
  const ctx = await browser.createBrowserContext();
  for (const [w, h, touch] of SIZES) {
    const page = await ctx.newPage();
    await page.setViewport({ width: w, height: h, isMobile: touch, hasTouch: touch });
    await page.evaluateOnNewDocument((l) => localStorage.setItem("lang", l), lang);
    page.on("pageerror", (e) => found.set(`${lang} pageerror ${e.message}`, 1));
    for (const path of PAGES) {
      const [q, hash = ""] = path.split("#");
      await page.goto("about:blank");
      await page.goto(BASE + "/" + (q === "?demo" ? q : "") + (q === "?signin" ? "#/signin" : q === "?register" ? "#/register" : hash ? "#" + hash : ""), { waitUntil: "networkidle0" });
      await sleep(500);
      const bad = await page.evaluate(() => {
        const out = [], W = document.documentElement.clientWidth;
        const name = (e) => e.tagName.toLowerCase() + "." + [...e.classList].filter((c) => !c.startsWith("svelte")).join(".") + " “" + e.textContent.trim().slice(0, 40) + "”";
        if (document.documentElement.scrollWidth > W + 1) out.push("document is wider than the screen: " + document.documentElement.scrollWidth);
        const scrolls = (e) => { for (let p = e.parentElement; p && p !== document.body; p = p.parentElement) { const s = getComputedStyle(p); if (/auto|scroll|hidden|clip/.test(s.overflowX)) return true; } return false; };
        for (const e of document.querySelectorAll("body *")) {
          const r = e.getBoundingClientRect(), s = getComputedStyle(e);
          if (!r.width || s.visibility === "hidden" || e.closest("[aria-hidden=true], .sr-only, svg, canvas, select")) continue;
          const words = [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
          if (!words) continue;
          if ((r.right > W + 1 || r.left < -1) && !scrolls(e) && r.right > 0 && r.left < W) out.push("outside: " + name(e));
          if (e.scrollWidth > e.clientWidth + 1 && s.display !== "inline" && s.overflowX !== "visible") out.push("cut: " + name(e));
          else if (e.scrollWidth > e.clientWidth + 2 && s.display !== "inline" && e.closest("button, a, .dock")) out.push("spills: " + name(e));
          else if (s.webkitLineClamp !== "none" && e.scrollHeight > e.clientHeight + 2) out.push("clamped: " + name(e));
        }
        for (const bar of document.querySelectorAll(".dock a, .seg button, .seg a, .tabs button, .tabs a")) {
          const range = document.createRange(); range.selectNodeContents(bar);
          const t = range.getBoundingClientRect(), r = bar.getBoundingClientRect();
          if (r.width && (t.width > r.width + 1)) out.push("label wider than its button: " + name(bar));
        }
        for (const seg of document.querySelectorAll(".seg, .tabs")) if (seg.getBoundingClientRect().width && seg.scrollWidth > seg.clientWidth + 1) out.push("switch row has to scroll: " + name(seg));
        return out;
      });
      for (const b of bad) found.set(`${lang} ${w} ${path || "landing"}: ${b}`, 1);
      if (process.argv[2] && ((w === 390 && path === "?demo#/home") || (lang === "pl" && w === 360))) await page.screenshot({ path: `${process.argv[2]}/${lang}-${w}-${(path || "landing").replace(/[^a-z]+/gi, "_")}.png` });
    }
    await page.close();
  }
  await ctx.close();
}));
for (const k of [...found.keys()].sort()) console.log(k);
console.log(found.size + " findings");
await browser.close();
