// Screenshots of every page in demo mode (1440 de, 1280 en, 390 mobile) into review/online/shots4.
// Also fails on page errors, horizontal overflow and on any /api request: the demo must stay offline.
import puppeteer from "puppeteer-core";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

const BASE = process.env.BASE ?? "http://localhost:8787";
const OUT = join(import.meta.dirname, "..", "..", "review", "online", "shots5");
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const problems = [];
const browser = await puppeteer.launch({ executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe", headless: true, args: ["--mute-audio", "--no-first-run"] });

const sizes = [
  { key: "1440-de", lang: "de", vp: { width: 1440, height: 900 } },
  { key: "1280-en", lang: "en", vp: { width: 1280, height: 800 } },
  { key: "390-de", lang: "de", vp: { width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } },
  { key: "430-de", lang: "de", vp: { width: 430, height: 932, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } },
];
const only = process.argv[2];

/** Screens that need a server state the demo does not have: answered here, the real server is not asked. */
async function mocked(size) {
  const me = { user: { id: "u1", username: "robin_w", displayName: "Robin", isAdmin: false }, deviceId: "d1", devices: [], identities: [], passkeys: 0 };
  const cases = [
    ["30-providers", "#/signin", {}],
    ["31-finish", "#/finish", { "/api/auth/ticket": { known: false, name: "Robin", email: "robin@example.com", username: null } }],
    ["32-waiting", "#/home", { "/api/me": { ...me, status: "waiting", approved: true } }],
    ["33-new-device", "#/home", { "/api/me": { ...me, status: "approved", approved: false } }],
  ];
  for (const [name, hash, answers] of cases) {
    const ctx = await browser.createBrowserContext();
    const page = await ctx.newPage();
    await page.setViewport(size.vp);
    await page.evaluateOnNewDocument((l) => localStorage.setItem("lang", l), size.lang);
    page.on("pageerror", (e) => problems.push(`${size.key} ${name} pageerror: ${e.message}`));
    const all = { "/api/auth/providers": { firebase: { apiKey: "x", authDomain: "x.firebaseapp.com", projectId: "x", appId: "x", providers: ["google", "microsoft", "github", "email"] }, discord: true }, ...answers };
    await page.setRequestInterception(true);
    page.on("request", (r) => {
      const hit = all[new URL(r.url()).pathname];
      if (hit) r.respond({ status: 200, contentType: "application/json", body: JSON.stringify(hit) });
      else r.continue();
    });
    await page.goto(BASE + "/" + hash, { waitUntil: "networkidle0" });
    await sleep(1200);
    const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    if (over > 1) problems.push(`${size.key} ${name}: overflow ${over}px`);
    await page.screenshot({ path: join(OUT, `${size.key}-${name}.png`), fullPage: true });
    await ctx.close();
  }
}

for (const size of sizes) {
  if (only && !size.key.startsWith(only)) continue;
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  await page.setViewport(size.vp);
  await page.evaluateOnNewDocument((l) => localStorage.setItem("lang", l), size.lang);
  let demo = false;
  page.on("pageerror", (e) => problems.push(`${size.key} pageerror: ${e.message}`));
  page.on("console", (m) => { if (["error", "warning"].includes(m.type()) && !/Failed to load resource/.test(m.text())) problems.push(`${size.key} console: ${m.text()}`); });
  page.on("request", (r) => { if (demo && (/\/api\//.test(r.url()) || /^wss?:/.test(r.url()))) problems.push(`${size.key} demo sent a request: ${r.url()}`); });

  const shot = async (name, full = false) => {
    await sleep(700);
    const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    const wide = await page.evaluate(() => [...document.querySelectorAll("main *")].filter((e) => { const r = e.getBoundingClientRect(); return r.width && (r.right > innerWidth + 1 || r.left < -1) && !e.closest(".online-row, .tabs, .seg, .device"); }).slice(0, 3).map((e) => e.className || e.tagName));
    if (over > 1 || wide.length) problems.push(`${size.key} ${name}: overflow ${over}px ${wide.join(",")}`);
    await page.screenshot({ path: join(OUT, `${size.key}-${name}.png`), fullPage: full, captureBeyondViewport: full });
  };
  const click = async (sel, re = ".") => {
    await sleep(150);
    const ok = await page.evaluate((s, r) => { const el = [...document.querySelectorAll(s)].find((e) => new RegExp(r, "i").test((e.textContent + " " + (e.getAttribute("aria-label") ?? "")).trim())); if (el) { el.click(); return true; } return false; }, sel, re);
    if (!ok) throw new Error(`${size.key}: no element ${sel} ${re}`);
  };
  const go = async (hash) => { await page.evaluate((h) => (location.hash = h), "#/" + hash); await sleep(500); };
  const esc = async () => { await page.keyboard.press("Escape"); await sleep(400); };

  const first = await page.goto(BASE + "/", { waitUntil: "networkidle0" });
  if (!first.headers()["content-security-policy"]) problems.push(`${size.key}: page has no content security policy`);
  await sleep(600);
  await shot("01-landing");
  // sections appear while scrolling, so scroll through once like a person would
  for (let y = 0; y < 5000; y += 300) { await page.evaluate((v) => scrollTo(0, v), y); await sleep(120); }
  if (await page.evaluate(() => document.querySelector(".waiting-reveal"))) problems.push(`${size.key}: a start page section never appeared`);
  await page.evaluate(() => scrollTo(0, 0));
  await shot("01-landing-full", true);
  await click(".hero-actions a", "Passkey");
  await shot("02-signin");
  await click(".auth-switch a");
  await sleep(400);
  await click(".auth-card button.primary");
  await shot("02-register-invalid");
  await page.type("#u", "player_one");
  await page.type("#d", "Player");
  await click(".auth-card button.primary");
  await sleep(400);
  await shot("02-register-invite");
  await page.type("#i", "wrong-code");
  await click(".auth-card button.primary");
  await sleep(400);
  await shot("02-register-passkey");
  await click(".auth-card button.primary");
  await page.waitForSelector(".auth-msg", { timeout: 10000 }).catch(() => {});
  await sleep(500);
  await shot("02-register-failed");
  if (!(await page.$(".auth-msg"))) problems.push(`${size.key}: a wrong invite code showed no message`);
  if (await page.evaluate(() => [...document.images].some((i) => !i.naturalWidth))) problems.push(`${size.key}: the logo did not load`);

  await page.goto(BASE + "/?demo#/home", { waitUntil: "networkidle0" });
  demo = true;
  await sleep(1200);
  await shot("03-home");
  await shot("03-home-full", true);
  await go("friends");
  await shot("04-friends");
  await click(".row-main", "Mia");
  await shot("05-friend-profile");
  await esc();
  await go("chats");
  await shot("06-chats");
  await go("chats/mia");
  await shot("07-chat");
  await page.type("textarea", size.lang === "de" ? "Bin gleich da!" : "Be right there!");
  await page.keyboard.press("Enter");
  await sleep(2200);
  await shot("08-chat-reply");
  await click(".thread-head button", "Sicherheitsnummer|Safety number");
  await shot("09-safety");
  await esc();
  await go("chats/crew");
  await shot("10-group-chat");
  await go("chats");
  await click(".title-row button", "Neue Gruppe|New group");
  await shot("11-new-group");
  await esc();

  await go("chats/mia");
  await click(".thread-head button", "Videoanruf|Video call");
  await sleep(900);
  await shot("12-call-ringing");
  await sleep(2600);
  await shot("13-call-active");
  await click(".call .ctl", "Bildschirm teilen|Share screen");
  await shot("14-call-share");
  await click(".call .ctl", "Auflegen|Hang up");
  await sleep(500);

  await go("party");
  await shot("15-party-lobby");
  await click("main .btn", "Mit Video beitreten|Join with video");
  await sleep(1500);
  if (await page.evaluate(() => { const d = document.querySelector(".dock")?.getBoundingClientRect(); return !!d && [...document.querySelectorAll(".controls .ctl")].some((b) => b.getBoundingClientRect().bottom > d.top); })) problems.push(`${size.key}: party buttons hide behind the dock`);
  await shot("16-party-room");
  await click("main .ctl", "Party verlassen|Leave party");
  await sleep(500);

  await go("family");
  await shot("17-family-week");
  await shot("17-family-week-full", true);
  await click(".seg button", "^\\s*(Monat|Month)\\s*$");
  await shot("18-family-month");
  await click(".seg button", "^\\s*(Tag|Day)\\s*$");
  await shot("19-family-day");
  await click(".seg button", "^\\s*(Woche|Week)\\s*$");
  for (const [n, re] of [["20-family-games", "Spiele|Games"], ["21-family-apps", "Alle Apps|All apps"], ["22-family-wrapped", "Wrapped"], ["23-family-store", "Store"]]) {
    await click("[role=tab]", "^\\s*(" + re + ")\\s*$");
    await shot(n);
  }
  await go("link/BCDF-GHJK");
  await shot("25-link");
  await go("profile");
  await shot("24-profile");
  await shot("24-profile-full", true);
  await go("settings");
  await shot("26-settings");
  await shot("26-settings-full", true);
  await go("admin");
  await shot("27-admin");
  await shot("27-admin-full", true);

  // a reload starts over
  await go("chats/mia");
  await page.reload({ waitUntil: "networkidle0" });
  await sleep(1200);
  if (await page.evaluate(() => /Bin gleich da|Be right there/.test(document.body.innerText))) problems.push(`${size.key}: demo data survived a reload`);
  await ctx.close();
  await mocked(size);
}
await browser.close();
console.log(problems.length ? "PROBLEMS:\n" + [...new Set(problems)].join("\n") : "NO PROBLEMS");
