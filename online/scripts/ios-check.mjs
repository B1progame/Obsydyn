// Obsydyn on an iPhone, as far as a headless browser can stand in for one (iPhone user agent, emulated Home
// Screen mode). A real iPhone is not tested by this.
import puppeteer from "puppeteer-core";
process.chdir(new URL(".", import.meta.url).pathname.slice(1));

const BASE = process.env.BASE ?? "http://localhost:8797";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 15000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await Promise.resolve().then(fn).catch(() => false)) return true; await sleep(250); } return false; };
let failed = 0, passed = 0;
const check = (ok, msg) => { ok ? passed++ : failed++; console.log((ok ? "ok   " : "FAIL ") + msg); };

const browser = await puppeteer.launch({ executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe", headless: true, args: ["--mute-audio", "--no-first-run", "--disable-background-timer-throttling", "--disable-renderer-backgrounding"] });
const errors = [];
async function person(name) {
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  await page.setViewport({ width: 1280, height: 800 });
  await page.evaluateOnNewDocument(() => { if (!localStorage.getItem("lang")) localStorage.setItem("lang", "de"); });
  page.on("pageerror", (e) => { if (!/localStorage.*Access is denied/.test(e.message)) errors.push(name + ": " + e.message); });
  page.on("dialog", (d) => d.accept());
  const cdp = await page.createCDPSession();
  await cdp.send("WebAuthn.enable");
  const { authenticatorId } = await cdp.send("WebAuthn.addVirtualAuthenticator", { options: { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } });
  return { ctx, page, name, cdp, authenticatorId };
}
async function register(p, username, invite, display) {
  await p.page.goto(BASE + "/#/register", { waitUntil: "networkidle0" });
  await p.page.waitForSelector("#u");
  await p.page.type("#u", username);
  await p.page.type("#d", display);
  await p.page.click(".auth-card button.primary");
  await p.page.waitForSelector("#i");
  await p.page.type("#i", invite);
  await p.page.click(".auth-card button.primary");
  await p.page.waitForSelector(".auth-who");
  await p.page.click(".auth-card button.primary");
  await p.page.waitForSelector(".dock", { timeout: 15000 });
  // the first-run notes lie over the page until they are closed
  await p.page.waitForSelector("dialog[open] .sheet", { timeout: 4000 }).then(() => p.page.keyboard.press("Escape")).catch(() => {});
}
const api = (page, method, path, body) => page.evaluate(async (m, p, b) => { const r = await fetch(p, { method: m, headers: b ? { "content-type": "application/json" } : undefined, body: b ? JSON.stringify(b) : undefined }); return { status: r.status, ...(await r.json()) }; }, method, path, body);
const text = (page) => page.evaluate(() => document.body.innerText);
const says = (page, re, ms) => until(async () => re.test(await text(page)), ms);
async function press(page, selector, re = ".") {
  const found = await until(async () => {
    const handle = await page.evaluateHandle((s, r) => [...document.querySelectorAll(s)].find((e) => !e.disabled && e.getClientRects().length && new RegExp(r, "i").test((e.textContent + " " + (e.getAttribute("aria-label") ?? "")).trim())) ?? null, selector, re);
    const el = handle.asElement();
    if (!el) return false;
    await el.click();
    return true;
  }, 8000);
  if (!found) throw new Error(`no control ${selector} ${re}: ${(await text(page)).slice(0, 300).replaceAll("\n", " | ")}`);
}
const go = async (p, hash) => { await p.page.evaluate((h) => (location.hash = h), hash); await sleep(400); };
async function say(p, friend, words) {
  await go(p, "#/chats/" + friend.id);
  await p.page.waitForSelector(".composer textarea");
  await p.page.type(".composer textarea", words);
  await p.page.click(".composer .send");
}
const sheet = async (p, name) => { await go(p, "#/friends"); await press(p.page, "button.row-main", name); await p.page.waitForSelector("dialog[open] .sheet"); };
const close = async (p) => { await p.page.keyboard.press("Escape"); await until(async () => !(await p.page.$("dialog[open]"))); };

const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1";
// an iPhone browser ("safari") or the page added to the Home Screen ("app")
async function phone(name, mode) {
  const p = await person(name);
  await p.page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
  await p.page.setUserAgent(IPHONE);
  if (mode === "app") await p.page.evaluateOnNewDocument(() => {
    Object.defineProperty(navigator, "standalone", { get: () => true });
    window.__asked = 0;
    window.Notification = class { static get permission() { return localStorage.getItem("perm") || "default"; } static requestPermission() { window.__asked++; return Promise.resolve("default"); } };
  });
  return p;
}
try {
  const pc = await person("desk");
  await register(pc, "alice", "dev-bootstrap-invite", "Alice");
  const creds = await pc.cdp.send("WebAuthn.getCredentials", { authenticatorId: pc.authenticatorId });
  let used = 0; const copy = async (p) => { used += 5; for (const c of creds.credentials) await p.cdp.send("WebAuthn.addCredential", { authenticatorId: p.authenticatorId, credential: { ...c, signCount: c.signCount + used } }); };
  // the desk is asked by a pop-up on whatever page it shows
  const approve = async () => { await go(pc, "#/home"); await press(pc.page, "dialog[open] .ask button.primary"); };

  const safari = await phone("safari", "safari");
  await copy(safari);
  await safari.page.goto(BASE + "/#/signin", { waitUntil: "networkidle0" });
  await press(safari.page, ".auth-card button.primary", "Passkey");
  check(await says(safari.page, /Neues Gerät bestätigen/), "Safari on the iPhone signs in and waits for approval");
  await approve();
  check(await until(async () => !!(await safari.page.$(".dock"))), "and gets in after the desk approves it");
  await go(safari, "#/home");
  check(await says(safari.page, /Zum Home-Bildschirm/), "in Safari the three steps are shown after sign-in");
  await press(safari.page, ".ios-install button", "Nicht jetzt");
  check(await until(async () => !(await safari.page.$(".ios-install"))), "and can be put away");
  await go(safari, "#/profile");
  check(await says(safari.page, /Zum Home-Bildschirm/) && !/nicht unterstützt/i.test(await text(safari.page)), "Profile keeps them, instead of saying unsupported");
  await safari.page.screenshot({ path: "../../review/online/ios-safari-profile.png" });

  const app = await phone("app", "app");
  await copy(app);
  await app.page.goto(BASE + "/#/signin", { waitUntil: "networkidle0" });
  check(await says(app.page, /Google und E\-Mail melden/) && !(await app.page.$(".provider")) && !(await app.page.$(".mail-row")), "Home Screen app: passkey or code, no pop-up and no mail link, and it says why");
  await press(app.page, ".auth-card button.primary", "Passkey");
  check(await says(app.page, /Neues Gerät bestätigen/), "the Home Screen app is a new device with its own key");
  await approve();
  check(await until(async () => !!(await app.page.$(".dock"))), "approved from the desk, it opens");
  await go(app, "#/settings/notifications");
  check(!(await app.page.$(".ios-install")), "no install steps inside the app");
  await press(app.page, ".notify button.primary", "Benachrichtig|Mitteilung");
  check(await app.page.evaluate(() => window.__asked === 1), "one tap asks for the permission");
  check(await app.page.evaluate(() => document.documentElement.scrollWidth <= 390 && document.querySelector(".dock").getBoundingClientRect().bottom <= 844), "390x844: nothing wider than the screen, the bar sits inside it");
  await app.page.screenshot({ path: "../../review/online/ios-standalone-profile.png" });
  await app.page.evaluate(() => localStorage.setItem("perm", "denied"));
  await app.page.reload({ waitUntil: "networkidle0" });
  check(await says(app.page, /Einstellungen > Mitteilungen > Obsydyn/), "after a no, it says where to switch it on");

  // the service worker, run by hand: the iPhone engine must always get a visible notification
  const sw = await (await fetch(BASE + "/sw.js")).text();
  const run = async (ua, info, visible) => {
    const shown = [], on = {};
    let badge = null, waited;
    const self = { navigator: { userAgent: ua, language: "de", setAppBadge: async (n) => (badge = n) }, addEventListener: (k, f) => (on[k] = f), registration: { showNotification: async (t, o) => shown.push(o) }, clients: { matchAll: async () => (visible ? [{ visibilityState: "visible" }] : []) } };
    new Function("self", "fetch", sw)(self, async () => ({ json: async () => info }));
    on.push({ waitUntil: (p) => (waited = p) });
    await waited;
    return { shown, badge };
  };
  const a = await run(IPHONE, { kind: "msg", conv: "user_x1", unread: 2 }, true);
  check(a.shown.length === 1 && a.shown[0].data === "/#/chats/user_x1" && a.badge === 2 && a.shown[0].body === "Neue Nachricht", "push on iPhone: always visible, no message text, opens the chat, badge");
  const b = await run("Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 Chrome/140 Safari/537.36", { kind: "msg" }, true);
  check(b.shown.length === 0, "other browsers stay quiet while the page is open");
} catch (e) {
  check(false, e.message);
}
check(errors.length === 0, "no page errors" + (errors.length ? ": " + [...new Set(errors)].join(" | ") : ""));
await browser.close();
console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
