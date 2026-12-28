// Layout on phone screens: each button, link and field must be reachable by a tap, nothing wider than
// the screen, tap targets 44 px, fields 16 px (below that iOS zooms in).
// The demo and a few mocked server states, served from the built files; the real server is never asked.
//   npm --prefix web run build && node scripts/phone-layout-check.mjs [config]     (DIST=dir  SHOTS=dir)
import puppeteer from "puppeteer-core";
import { createServer } from "node:http";
import { mkdirSync, readFileSync, existsSync, statSync } from "node:fs";
import { join, extname } from "node:path";
import { setPriority, constants } from "node:os";

// a check must not slow the machine down; the browser inherits this
setPriority(constants.priority.PRIORITY_BELOW_NORMAL);

const DIST = process.env.DIST ?? join(import.meta.dirname, "..", "web", "dist");
const SHOTS = process.env.SHOTS;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const TYPES = { ".js": "text/javascript", ".css": "text/css", ".html": "text/html", ".woff2": "font/woff2", ".png": "image/png", ".ico": "image/x-icon", ".webmanifest": "application/manifest+json", ".svg": "image/svg+xml" };
const server = createServer((q, r) => {
  let file = join(DIST, decodeURIComponent(q.url.split("?")[0]));
  if (!existsSync(file) || statSync(file).isDirectory()) file = join(DIST, "index.html");
  r.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream" });
  r.end(readFileSync(file));
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const BASE = `http://127.0.0.1:${server.address().port}`;

// Safari leaves about 660 of 844 px between its bars; the Home Screen app has the whole glass and safe areas
const PWA = { top: 59, bottom: 34, left: 0, right: 0 };
const CONFIGS = [
  { key: "safari-390-de", w: 390, h: 660, lang: "de" },
  { key: "safari-375-en", w: 375, h: 553, lang: "en", long: true },
  { key: "app-390-en", w: 390, h: 844, lang: "en", insets: PWA },
  { key: "app-430-de", w: 430, h: 932, lang: "de", insets: PWA, long: true },
  { key: "app-375-de", w: 375, h: 667, lang: "de", insets: { top: 20, bottom: 0, left: 0, right: 0 } },
  { key: "land-844-de", w: 844, h: 390, lang: "de", insets: { top: 0, bottom: 21, left: 59, right: 59 } },
  { key: "land-667-en", w: 667, h: 331, lang: "en" },
  { key: "large-390-de", w: 390, h: 660, lang: "de", large: true },
];

const problems = new Map();
const report = (what, where) => { if (!problems.has(what)) problems.set(what, []); problems.get(what).push(where); };

/** Runs in the page. */
function inspect({ insets, large }) {
  const out = [];
  const W = innerWidth, H = innerHeight, page = document.scrollingElement;
  const name = (e) => !e ? "nothing" : e.tagName.toLowerCase() + [...e.classList].filter((c) => !c.startsWith("svelte-")).map((c) => "." + c).join("");
  const label = (e) => `${name(e)} "${(e.getAttribute("aria-label") || e.textContent || e.name || e.type || "").trim().replace(/\s+/g, " ").slice(0, 28)}"`;
  const shown = (e) => {
    const r = e.getBoundingClientRect();
    if (r.width < 2 || r.height < 2 || !e.checkVisibility()) return false;
    for (let n = e; n; n = n.parentElement) { const s = getComputedStyle(n); if (s.display === "none" || s.visibility === "hidden" || +s.opacity === 0 || n.inert) return false; }
    return true;
  };
  const dialogs = [...document.querySelectorAll("dialog[open]")];
  const root = dialogs.at(-1) ?? document.body;
  const els = [...root.querySelectorAll("a[href], button, input, textarea, select, summary")]
    .filter((e) => !e.matches(".skip, .sr-file, [type=hidden], [tabindex='-1']") && shown(e) && !e.closest("[aria-hidden=true]"));
  // a checkbox or radio is pressed through its label
  const target = (e) => (e.matches("[type=checkbox], [type=radio]") && e.closest("label")) || e;
  const hitAt = (e) => {
    const r = target(e).getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
    if (x < 0 || y < 0 || x > W || y > H) return { ok: false, by: "off screen", y };
    const hit = document.elementFromPoint(x, y);
    return { ok: !!hit && (target(e) === hit || target(e).contains(hit)), by: name(hit), y, r };
  };
  const rewind = () => { for (const s of [page, root, ...root.querySelectorAll("*")]) if (s.scrollTop || s.scrollLeft) s.scrollTo({ top: 0, left: 0, behavior: "instant" }); };

  for (const e of els) {
    const t = target(e);
    t.scrollIntoView({ block: "center", inline: "center", behavior: "instant" });
    const h = hitAt(e);
    if (!h.ok) out.push(`cannot be tapped (${h.by}): ${label(e)}`);
    const r = t.getBoundingClientRect(), inText = getComputedStyle(t).display === "inline" && t.closest("p");
    // offsetWidth/Height ignore the pressed and entry transforms
    if (!inText && (t.offsetWidth < 43.5 || t.offsetHeight < 43.5)) out.push(`tap target ${Math.round(t.offsetWidth)}x${Math.round(t.offsetHeight)}: ${label(e)}`);
    if (e.matches("textarea, select, input:not([type=checkbox], [type=radio], [type=range], [type=file])") && parseFloat(getComputedStyle(e).fontSize) < 16) out.push(`field below 16px: ${label(e)}`);
    if (r.left < insets.left - 1 || r.right > W - insets.right + 1) {
      let clipped = false;
      for (let n = t.parentElement; n && n !== root; n = n.parentElement) if (/auto|scroll/.test(getComputedStyle(n).overflowX) && n.scrollWidth > n.clientWidth) clipped = true;
      if (!clipped) out.push(`reaches into the side edge: ${label(e)}`);
    }
  }
  // at the very top and the very end nothing on that half of the screen may lie under a bar or in the safe area
  rewind();
  for (const end of [false, true]) {
    if (end) for (const s of [page, root, ...root.querySelectorAll(".sheet, .messages, .conv-list > nav")]) s.scrollTo({ top: s.scrollHeight, behavior: "instant" });
    for (const e of els) {
      const h = hitAt(e);
      if (h.by === "off screen" || (end ? h.y < H / 2 : h.y > H / 2)) continue;
      // something scrolled out of its own list is not covered by anything
      let hidden = false;
      for (let n = e.parentElement; n && n !== document.body; n = n.parentElement) if (/auto|scroll|hidden|clip/.test(getComputedStyle(n).overflowY)) { const b = n.getBoundingClientRect(); if (h.y < b.top || h.y > b.bottom) hidden = true; }
      if (hidden) continue;
      if (!h.ok) out.push(`covered at the ${end ? "end" : "top"} (${h.by}): ${label(e)}`);
      else if (end ? h.r.bottom > H - insets.bottom + 1 : h.r.top < insets.top - 1) out.push(`in the ${end ? "bottom" : "top"} safe area: ${label(e)}`);
    }
  }
  rewind();
  if (page.scrollWidth > W + 1) out.push(`page scrolls sideways by ${page.scrollWidth - W}px`);
  for (const e of root.querySelectorAll("*")) {
    if (e.closest("svg, [aria-hidden=true], .aurora") || !shown(e)) continue;
    const r = e.getBoundingClientRect();
    if (r.right <= W + 1 && r.left >= -1) continue;
    let held = false;
    for (let n = e.parentElement; n && n !== document.body; n = n.parentElement) if (/auto|scroll|hidden|clip/.test(getComputedStyle(n).overflowX)) held = true;
    if (!held) out.push(`wider than the screen: ${name(e)}`);
  }
  // with large text: words that run out of their own box
  if (large) for (const e of root.querySelectorAll("button, a, h1, h2, h3, .tag, .dock-label")) {
    if (shown(e) && e.scrollWidth > e.clientWidth + 2 && getComputedStyle(e).overflowX === "visible" && e.clientWidth > 0 && !e.matches(".btn.primary, .pic-button")) out.push(`text runs out of its box: ${label(e)}`);
  }
  return out;
}

const me = { user: { id: "u1", username: "maximiliane_alexandra", displayName: "Maximiliane-Alexandra von Hohenstaufen", isAdmin: false }, deviceId: "d1", devices: [], identities: [], passkeys: 0 };
const providers = { firebase: { apiKey: "x", authDomain: "x.firebaseapp.com", projectId: "x", appId: "x", providers: ["google", "microsoft", "github", "email"] }, discord: true };
const SERVER = [
  ["landing", "", {}],
  ["signin", "#/signin", {}],
  ["register", "#/register", {}],
  ["finish", "#/finish", { "/api/auth/ticket": { known: false, needsInvite: true, name: "Robin", email: "maximiliane-alexandra.von-hohenstaufen@example.com", username: null } }],
  ["waiting", "#/home", { "/api/me": { ...me, status: "waiting", approved: true } }],
  ["new-device", "#/home", { "/api/me": { ...me, status: "approved", approved: false } }],
];

const browser = await puppeteer.launch({ executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe", headless: true, args: ["--mute-audio", "--no-first-run"] });

async function open(c) {
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  await page.setViewport({ width: c.w, height: c.h, isMobile: true, hasTouch: true, deviceScaleFactor: SHOTS ? 2 : 1 });
  await page.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "reduce" }]);
  const cdp = await page.createCDPSession();
  if (c.insets) await cdp.send("Emulation.setSafeAreaInsetsOverride", { insets: c.insets });
  // no holiday film over the page while it is measured (today's greeting counts as given)
  await page.evaluateOnNewDocument(() => localStorage.setItem("greeted", "xmas" + new Date().toDateString()));
  await page.evaluateOnNewDocument((lang, large, looks) => {
    localStorage.setItem("lang", lang);
    window.confirm = () => true;
    addEventListener("DOMContentLoaded", () => {
      if (large) document.documentElement.style.fontSize = "200%";
      // blur, filters and the moving lights change no layout and cost a software renderer most of its time
      if (!looks) document.head.insertAdjacentHTML("beforeend", "<style>*,*::before,*::after{backdrop-filter:none!important;-webkit-backdrop-filter:none!important;filter:none!important}.aurora{display:none}</style>");
    });
  }, c.lang, !!c.large, !!SHOTS);
  // nothing leaves this machine (the sign-in providers would otherwise be fetched)
  await page.setRequestInterception(true);
  page.answers = {};
  page.on("request", (r) => {
    if (!r.url().startsWith(BASE)) return void (r.url().startsWith("data:") || r.url().startsWith("blob:") ? r.continue() : r.abort());
    const path = new URL(r.url()).pathname, hit = page.answers[path];
    if (hit) r.respond({ status: 200, contentType: "application/json", body: JSON.stringify(hit) });
    else if (path.startsWith("/api/")) r.respond({ status: 401, contentType: "application/json", body: '{"error":"unauthorized"}' });
    else r.continue();
  });
  page.on("pageerror", (e) => report("pageerror: " + e.message, c.key));
  return { ctx, page };
}

async function run(c) {
  const check = async (page, state) => {
    await sleep(200);
    if (SHOTS) await page.screenshot({ path: join(SHOTS, `${c.key}-${state}.png`) });
    // a notice at the top goes away by itself: not counted as covering anything
    await page.evaluate(() => document.querySelectorAll(".toasts .toast").forEach((t) => (t.style.visibility = "hidden")));
    for (const what of new Set(await page.evaluate(inspect, { insets: c.insets ?? { top: 0, bottom: 0, left: 0, right: 0 }, large: !!c.large }))) report(what, `${c.key}/${state}`);
    if (SHOTS) {
      await page.evaluate(() => scrollTo({ top: document.scrollingElement.scrollHeight, behavior: "instant" }));
      await page.screenshot({ path: join(SHOTS, `${c.key}-${state}-end.png`) });
      await page.evaluate(() => scrollTo({ top: 0, behavior: "instant" }));
    }
  };

  for (const [state, hash, answers] of SERVER) {
    const { ctx, page } = await open(c);
    page.answers = { "/api/auth/providers": providers, ...answers };
    await page.goto(BASE + "/" + hash, { waitUntil: "load" });
    await sleep(900);
    await page.evaluate(() => document.querySelectorAll("details").forEach((d) => (d.open = true)));
    await check(page, state);
    await ctx.close();
  }

  const { ctx, page } = await open(c);
  await page.goto(BASE + "/?demo#/home", { waitUntil: "load" });
  await sleep(1500);
  const go = async (hash) => { await page.evaluate((h) => (location.hash = h), "#/" + hash); await sleep(450); };
  const click = async (sel, re = ".") => {
    const ok = await page.evaluate((s, r) => { const el = [...document.querySelectorAll(s)].find((e) => new RegExp(r, "i").test((e.textContent + " " + (e.getAttribute("aria-label") ?? "")).trim())); el?.click(); return !!el; }, sel, re);
    if (!ok) report(`script: no element ${sel} ${re}`, c.key);
    await sleep(350);
    return ok;
  };
  const closeSheets = async () => { for (let i = 0; i < 3 && (await page.$("dialog.sheet-wrap[open]")); i++) { await page.keyboard.press("Escape"); await sleep(300); } };
  // real people have long names; the demo's are short
  const stretch = () => c.long && page.evaluate(() => {
    const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n; (n = walk.nextNode()); ) n.textContent = n.textContent.replace(/\b(Jonas|Mia|Lena|Tarek|Nora)\b(?!-)/g, "$1-Alexandra von Hohenstaufen");
  });
  const state = async (hash, as = hash.replace("/", "-")) => { await go(hash); await stretch(); await check(page, as); };

  for (const hash of ["home", "friends", "chats", "chats/mia", "family", "pc", "profile", "profile/account", "settings", "settings/appearance", "settings/notifications", "settings/calls", "settings/devices", "settings/privacy", "settings/storage", "settings/about", "admin", "link"]) await state(hash);

  await go("friends");
  if (await click(".row-main")) await check(page, "sheet-friend");
  await closeSheets();
  await go("chats");
  await click(".new-group");
  await check(page, "sheet-group");
  await closeSheets();
  await go("chats/mia");
  await click(".thread-head button:last-child");
  await check(page, "sheet-safety");
  await closeSheets();

  // the keyboard of an iPhone covers the page without resizing it: only the visual viewport shrinks
  await go("chats/mia");
  const kb = c.w > c.h ? 190 : 336;
  await page.focus(".composer textarea");
  await page.evaluate((k) => { Object.defineProperty(visualViewport, "height", { configurable: true, get: () => innerHeight - k }); visualViewport.dispatchEvent(new Event("resize")); }, kb);
  await sleep(500);
  if (SHOTS) await page.screenshot({ path: join(SHOTS, `${c.key}-keyboard.png`) });
  const lost = await page.evaluate((k) => {
    const see = innerHeight - k, out = [];
    for (const s of [".composer textarea", ".composer .send", ".thread-head .back"]) {
      const r = document.querySelector(s).getBoundingClientRect();
      if (r.height && (r.bottom > see + 1 || r.top < -1)) out.push(`${s} is behind the keyboard or off screen (${Math.round(r.top)}..${Math.round(r.bottom)} of ${see})`);
    }
    return out;
  }, kb);
  for (const what of lost) report(what, c.key + "/keyboard");
  await page.evaluate(() => { document.activeElement.blur(); delete visualViewport.height; visualViewport.dispatchEvent(new Event("resize")); });
  await sleep(200);

  // states the demo does not come to by itself: notifications refused, an account locked by the parents
  await page.evaluate(() => Object.defineProperty(Notification, "permission", { configurable: true, get: () => "denied" }));
  await state("home", "notify-pre");
  await state("settings/notifications", "notify-refused");
  await page.evaluate(() => delete Notification.permission);
  await go("settings/privacy");
  if (await click("main button", "gesperrtes|locked")) {
    await sleep(500);
    await check(page, "locked");
    await click("button", "Vorschau beenden|End preview|beenden");
  }

  await state("party", "party-empty");
  await click(".seat.free button");
  await check(page, "sheet-seats");
  await click("dialog button", "Mia");
  await click("dialog .btn.primary");
  await click("main .btn.primary");
  await sleep(900);
  await stretch();
  await check(page, "party-2");
  if (await click(".ctl", "Bildschirm|screen")) { await sleep(400); await check(page, "party-sharing"); await click(".ctl", "beenden|Stop"); }
  if (await click(".party-bar .ctl", "Einladen|Invite")) {
    for (const who of ["Lena", "Tarek", "Nora"]) await page.evaluate((w) => [...document.querySelectorAll("dialog .chip-person:not(:disabled)")].find((e) => e.textContent.includes(w))?.click(), who);
    await click("dialog .btn.primary");
    await closeSheets();
    await stretch();
    await check(page, "party-5");
  }
  // the error banner needs a network that the demo does not have
  await page.evaluate(() => document.querySelector(".party-bar")?.insertAdjacentHTML("beforebegin", `<p class="banner" role="alert">Keine direkte Verbindung möglich. Versucht es in einem anderen Netz oder ohne VPN noch einmal.</p>`));
  await check(page, "party-error");
  for (const hash of ["home", "friends", "chats", "chats/mia", "family", "profile", "settings", "pc"]) await state(hash, "live-" + hash.replace("/", "-"));
  await go("party");
  await click(".party-bar .ctl.end");

  await go("chats/mia");
  await click(".thread-head button");
  await sleep(800);
  await check(page, "call");
  await sleep(3500);
  await check(page, "call-active");
  if (await click(".call .ctl", "Verkleinern|Minimi[sz]e|Chat|Kleiner")) {
    for (const hash of ["home", "chats", "chats/mia", "settings"]) await state(hash, "callbar-" + hash.replace("/", "-"));
  }
  await page.evaluate(() => document.querySelector(".toasts").insertAdjacentHTML("beforeend", `<div class="toast" data-test><span>Maximiliane-Alexandra von Hohenstaufen hat dir eine Nachricht geschickt</span><a href="#/chats">Öffnen</a></div>`));
  await go("home");
  if (SHOTS) await page.screenshot({ path: join(SHOTS, `${c.key}-toast.png`) });
  if (await page.evaluate(() => { const r = document.querySelector(".toast[data-test]").getBoundingClientRect(); return r.left < 0 || r.right > innerWidth || r.top < 0; })) report("toast leaves the screen", c.key);
  await ctx.close();
}

const only = process.argv[2];
const todo = CONFIGS.filter((c) => !only || c.key.startsWith(only));
const t0 = Date.now();
// one screen size after the other: easy on the machine
for (const c of todo) await run(c).catch((e) => report("script: " + e.message, c.key));
await browser.close();
server.close();
for (const [what, where] of problems) console.log(`- ${what}  [${where.length}: ${where.slice(0, 4).join(", ")}${where.length > 4 ? ", ..." : ""}]`);
console.log(`${problems.size} findings, ${todo.length} screen sizes, ${Math.round((Date.now() - t0) / 1000)} s`);
process.exit(problems.size ? 1 : 0);
