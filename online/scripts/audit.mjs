// Visual audit: every page as an empty, a normal and a very long account, six widths, German and English.
// Flags overflow, clipped text, overlapping controls, weak contrast and layers that end with a hard edge.
//   BASE=http://localhost:8791 node scripts/audit.mjs [width]
import puppeteer from "puppeteer-core";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const BASE = process.env.BASE ?? "http://localhost:8791";
const OUT = join(import.meta.dirname, "..", "..", "review", "online", "shots5");
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const found = new Map();
const report = (what, where) => { if (!found.has(what)) found.set(what, []); found.get(what).push(where); };
const browser = await puppeteer.launch({ executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe", headless: true, args: ["--mute-audio", "--no-first-run"] });

const widths = [1920, 1440, 1280, 820, 430, 390].filter((w) => !process.argv[2] || String(w) === process.argv[2]);
const DEMO = ["home", "friends", "chats", "chats/mia", "party", "family", "profile", "settings", "admin", "link", "pc", "profile/account"];
const me = { user: { id: "u1", username: "robin_with_a_long_name", displayName: "Maximiliane-Alexandra von Hohenstaufen-X", isAdmin: false }, deviceId: "d1", devices: [], identities: [], passkeys: 0 };
const providers = { firebase: { apiKey: "x", authDomain: "x.firebaseapp.com", projectId: "x", appId: "x", providers: ["google", "microsoft", "github", "email"] }, discord: true };
const SERVER = [
  ["landing", "", {}],
  ["signin", "#/signin", {}],
  ["register", "#/register", {}],
  ["finish", "#/finish", { "/api/auth/ticket": { known: false, needsInvite: true, name: "Robin", email: "maximiliane-alexandra.von-hohenstaufen@example.com", username: null } }],
  ["waiting", "#/home", { "/api/me": { ...me, status: "waiting", approved: true } }],
  ["new-device", "#/home", { "/api/me": { ...me, status: "approved", approved: false } }],
];

function inspect() {
  const out = [];
  const name = (e) => e.tagName.toLowerCase() + (typeof e.className === "string" && e.className ? "." + e.className.trim().split(/\s+/).filter((c) => !c.startsWith("svelte-")).join(".") : "");
  const all = [...document.body.querySelectorAll("*")].filter((e) => !e.closest("svg"));
  const shown = (e) => { const r = e.getBoundingClientRect(); if (r.width < 2 || r.height < 2) return false; for (let n = e; n; n = n.parentElement) { const s = getComputedStyle(n); if (s.display === "none" || s.visibility === "hidden" || +s.opacity === 0) return false; } return true; };
  if (document.documentElement.scrollWidth > innerWidth + 1) out.push("page scrolls sideways by " + (document.documentElement.scrollWidth - innerWidth) + "px");
  const scrolls = (e) => { for (let n = e.parentElement; n && n !== document.body; n = n.parentElement) if (/auto|scroll|hidden|clip/.test(getComputedStyle(n).overflowX)) return true; return false; };
  const parse = (c) => { const m = /rgba?\(([^)]+)\)/.exec(c); if (!m) return null; const [r, g, b, a = 1] = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return { r, g, b, a }; };
  const lum = ({ r, g, b }) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  const over = (top, base) => ({ r: top.r * top.a + base.r * (1 - top.a), g: top.g * top.a + base.g * (1 - top.a), b: top.b * top.a + base.b * (1 - top.a), a: 1 });
  const backdrop = (e) => {
    const stack = [];
    for (let n = e; n; n = n.parentElement) { const c = parse(getComputedStyle(n).backgroundColor); if (c && c.a) stack.push(c); }
    return stack.reverse().reduce((base, c) => over(c, base), { r: 22, g: 24, b: 34, a: 1 }); // the aurora behind everything
  };
  for (const e of all) {
    if (!shown(e)) continue;
    const r = e.getBoundingClientRect(), s = getComputedStyle(e);
    if ((r.right > innerWidth + 1 || r.left < -1) && !scrolls(e) && s.position !== "fixed" && !e.closest("[aria-hidden=true]")) out.push("sticks out of the screen: " + name(e));
    const text = [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
    if (text) {
      // measure the glyphs themselves: a shine sweeping over a button also widens scrollWidth
      const range = document.createRange();
      range.selectNodeContents(e);
      const ink = range.getBoundingClientRect(), wide = ink.right > r.right + 2 || ink.left < r.left - 2, tall = ink.bottom > r.bottom + 3;
      const cut = wide && e.scrollWidth > e.clientWidth + 1 && /hidden|clip/.test(s.overflowX) && s.textOverflow !== "ellipsis";
      const cutY = tall && e.scrollHeight > e.clientHeight + 2 && /hidden|clip/.test(s.overflowY) && s.webkitLineClamp === "none";
      if (cut || cutY) out.push("text cut off: " + name(e));
      const spill = s.display !== "inline" && e.scrollWidth > e.clientWidth + 2 && s.overflowX === "visible" && e.clientWidth > 0;
      if (spill) out.push("text runs out of its box: " + name(e));
      const fg = parse(s.color);
      if (fg && !e.closest("[disabled], [aria-hidden=true], .btn.primary, .count")) { // filled buttons are checked by their tokens
        const bg = backdrop(e), c = over(fg, bg);
        const ratio = (Math.max(lum(c), lum(bg)) + 0.05) / (Math.min(lum(c), lum(bg)) + 0.05);
        const large = parseFloat(s.fontSize) >= 24 || (parseFloat(s.fontSize) >= 18.6 && +s.fontWeight >= 700);
        if (ratio < (large ? 3 : 4.5) && s.backgroundClip !== "text") out.push(`weak contrast ${ratio.toFixed(1)}: ${name(e)}`);
      }
    }
    // a soft highlight must cover its whole surface, otherwise it ends in a visible straight edge
    for (const pseudo of ["::before", "::after"]) {
      const p = getComputedStyle(e, pseudo);
      if (p.content === "none" || p.position !== "absolute" || !/gradient/.test(p.backgroundImage)) continue;
      const w = parseFloat(p.width), rounded = parseFloat(p.borderTopLeftRadius) >= w / 3;
      if (!rounded && w > r.width * 0.15 && w < r.width * 0.95) out.push(`layer ends in the middle: ${name(e)}${pseudo} ${Math.round(w)} of ${Math.round(r.width)}px`);
    }
  }
  // the letter of an avatar sits in the middle of its circle
  for (const av of document.querySelectorAll(".av")) {
    const letter = av.querySelector(":scope > span");
    if (!letter || !letter.textContent.trim() || !shown(av)) continue;
    const range = document.createRange();
    range.selectNodeContents(letter);
    const box = av.getBoundingClientRect(), ink = range.getBoundingClientRect();
    const dx = ink.left + ink.width / 2 - (box.left + box.width / 2), dy = ink.top + ink.height / 2 - (box.top + box.height / 2);
    const slack = Math.max(1.5, box.width * 0.05);
    if (Math.abs(dx) > slack || Math.abs(dy) > slack) out.push(`avatar letter off centre by ${Math.round(dx)}/${Math.round(dy)}px: ${name(av.parentElement)} > ${name(av)}`);
  }
  const controls = [...document.querySelectorAll("a[href], button, input, select, textarea")].filter((e) => shown(e) && !e.closest("nav.dock, .live-bar, .toast, .hud, header") && (!document.querySelector("dialog[open]") || e.closest("dialog[open]")));
  for (let i = 0; i < controls.length; i++) for (let j = i + 1; j < controls.length; j++) {
    const a = controls[i], b = controls[j];
    // slanted pieces share their bounding boxes on purpose, the shapes themselves do not touch
    if (a.closest(".cut, .table") && a.closest(".cut, .table") === b.closest(".cut, .table")) continue;
    if (a.contains(b) || b.contains(a) || getComputedStyle(a).position === "fixed" || getComputedStyle(b).position === "fixed") continue;
    const x = a.getBoundingClientRect(), y = b.getBoundingClientRect();
    if (Math.min(x.right, y.right) - Math.max(x.left, y.left) > 3 && Math.min(x.bottom, y.bottom) - Math.max(x.top, y.top) > 3) out.push(`controls overlap: ${name(a)} and ${name(b)}`);
  }
  // the bottom bar must never hide the end of a page
  const dock = document.querySelector(".dock");
  if (dock) {
    scrollTo(0, 1e6);
    const top = dock.getBoundingClientRect().top;
    const low = [...document.querySelectorAll("main a[href], main button, main input, main p")].filter((e) => shown(e) && e.getBoundingClientRect().top < top && e.getBoundingClientRect().bottom > top + 4 && !e.closest(".thread, .dock"));
    if (low.length) out.push("bottom bar covers the page end: " + name(low[0]));
    scrollTo(0, 0);
  }
  return [...new Set(out)];
}

async function open(width, lang, variant, answers) {
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  await page.setViewport({ width, height: width < 700 ? 844 : 900, isMobile: width < 700, hasTouch: width < 700 });
  await page.evaluateOnNewDocument((l, v) => { try { localStorage.setItem("lang", l); localStorage.setItem("obsydyn-demo-variant", v); } catch { /* error pages have no storage */ } }, lang, variant);
  page.on("pageerror", (e) => report("page error: " + e.message, `${width}-${lang}-${variant}`));
  if (answers) {
    await page.setRequestInterception(true);
    page.on("request", (r) => {
      const hit = answers[new URL(r.url()).pathname];
      const wrapped = hit?.body !== undefined; // /api/me has its own "status" field
      if (hit) r.respond({ status: wrapped ? hit.status : 200, contentType: "application/json", body: JSON.stringify(wrapped ? hit.body : hit) });
      else r.continue();
    });
  }
  return { ctx, page };
}
async function check(page, id) {
  await sleep(900);
  for (const what of await page.evaluate(inspect)) report(what, id);
  if (!(await page.$("#app, main, .auth, .splash"))) report("page did not load", id);
  await page.screenshot({ path: join(OUT, id + ".png"), fullPage: true });
}

for (const width of widths) for (const lang of ["de", "en"]) {
  for (const variant of ["empty", "normal", "long"]) {
    const { ctx, page } = await open(width, lang, variant);
    await page.goto(BASE + "/?demo#/home", { waitUntil: "networkidle0" });
    for (const hash of DEMO) {
      await page.evaluate((h) => (location.hash = h), "#/" + hash);
      await sleep(300);
      await check(page, `${width}-${lang}-${variant}-${hash.replaceAll("/", "_")}`);
    }
    await ctx.close();
  }
  for (const [name, hash, extra] of SERVER) {
    const { ctx, page } = await open(width, lang, "normal", { "/api/auth/providers": providers, ...extra });
    await page.goto(BASE + "/" + hash, { waitUntil: "load" });
    await sleep(1200);
    await check(page, `${width}-${lang}-x-${name}`);
    await ctx.close();
  }
}

// states: hover, keyboard focus, disabled and busy, loading, server error, offline
for (const width of widths.filter((w) => w === 1440 || w === 390)) {
  const demo = await open(width, "de", "normal");
  await demo.page.goto(BASE + "/?demo#/home", { waitUntil: "networkidle0" });
  await sleep(600);
  for (const [name, selector] of [["hover-tile", ".cut a:nth-child(3)"], ["hover-panel", ".link-panel"], ["hover-button", ".btn.primary"]]) {
    const el = await demo.page.$(selector);
    if (!el) continue;
    await el.hover();
    await check(demo.page, `${width}-state-${name}`);
  }
  for (let i = 0; i < 3; i++) await demo.page.keyboard.press("Tab");
  await check(demo.page, `${width}-state-focus`);
  await demo.ctx.close();

  const err = await open(width, "de", "normal", { "/api/auth/providers": providers, "/api/auth/register/options": { status: 500, body: { error: "server_error" } }, "/api/auth/login/options": { status: 429, body: { error: "rate_limited" } } });
  await err.page.goto(BASE + "/#/signin", { waitUntil: "networkidle0" });
  await err.page.evaluate(() => document.querySelector(".auth-card button.primary")?.click());
  await check(err.page, `${width}-state-error`);
  await err.ctx.close();

  const slow = await open(width, "de", "normal");
  await slow.page.setRequestInterception(true);
  slow.page.on("request", (r) => { if (!new URL(r.url()).pathname.startsWith("/api/")) r.continue(); });
  await slow.page.goto(BASE + "/#/home", { waitUntil: "domcontentloaded" });
  await check(slow.page, `${width}-state-loading`);
  await slow.ctx.close();

  const off = await open(width, "de", "normal");
  await off.page.goto(BASE + "/#/signin", { waitUntil: "networkidle0" });
  await off.page.setOfflineMode(true);
  await off.page.evaluate(() => document.querySelector(".auth-card button.primary")?.click());
  await check(off.page, `${width}-state-offline`);
  await off.ctx.close();
}

// what only exists while something is going on: a chosen seat, a running party, the live bar, ringing
for (const width of widths.filter((w) => [1440, 820, 430, 390].includes(w))) for (const [lang, variant] of [["de", "normal"], ["en", "long"]]) {
  const { ctx, page } = await open(width, lang, variant);
  const id = (n) => `${width}-${lang}-${variant}-live-${n}`;
  const tap = async (selector) => { await page.waitForSelector(selector, { timeout: 5000 }); await page.evaluate((x) => document.querySelector(x).click(), selector); await sleep(400); };
  const to = async (hash) => { await page.evaluate((h) => (location.hash = h), "#/" + hash); await sleep(500); };
  await page.goto(BASE + "/?demo#/party", { waitUntil: "networkidle0" });
  await tap(".seat.free button");
  await tap("dialog .picker button");
  await tap("dialog .btn.primary");
  await check(page, id("seats-picked"));
  await tap(".table-start .btn:last-child");
  await check(page, id("party"));
  await to("home");
  await check(page, id("bar-home"));
  await to("chats/mia");
  await check(page, id("bar-chat"));
  const covered = await page.evaluate(() => { const bar = document.querySelector(".live-bar")?.getBoundingClientRect(), input = document.querySelector(".composer textarea")?.getBoundingClientRect(); return !bar || !input || (bar.top < input.bottom - 2 && bar.bottom > input.top + 2); });
  if (covered) report("the live bar is missing or covers the message field", id("bar-chat"));
  await page.evaluate(() => (location.hash = "#/friends"));
  await sleep(600);
  await page.focus("main button.row-main");
  const before = await page.evaluate(() => document.activeElement?.textContent.trim().slice(0, 40));
  await page.keyboard.press("Enter");
  await sleep(600);
  if (!(await page.$("dialog[open] .sheet"))) report("the friend sheet did not open", id("friend-sheet"));
  else {
    await check(page, id("friend-sheet"));
    await page.keyboard.press("Escape");
    await sleep(700);
    if ((await page.evaluate(() => document.activeElement?.textContent.trim().slice(0, 40))) !== before) report("focus is lost after closing the friend sheet", id("friend-sheet"));
  }
  await to("chats/mia");
  await tap(".thread-head .icon-btn:not(.back)");
  await sleep(1500);
  const face = await page.evaluate(() => { const a = document.querySelector(".call .call-who .av"); if (!a) return "no avatar"; let o = 1; for (let n = a; n; n = n.parentElement) o *= +getComputedStyle(n).opacity; const r = a.getBoundingClientRect(); return o > 0.9 && r.width > 100 ? "" : `opacity ${o.toFixed(2)}, ${Math.round(r.width)}px`; });
  if (face) report("the person is not visible while ringing: " + face, id("ringing"));
  await check(page, id("ringing"));
  await ctx.close();
}

await browser.close();
const lines = [...found].map(([what, where]) => `${what}  [${where.length}x, e.g. ${where.slice(0, 3).join(", ")}]`);
writeFileSync(join(OUT, "audit.txt"), lines.join("\n") + "\n");
console.log(lines.length ? lines.join("\n") : "NO PROBLEMS");
