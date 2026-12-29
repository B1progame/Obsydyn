// Notifications on a desktop browser without push (Brave with Google's push service off:
// pushManager.subscribe rejects with AbortError). Two tabs of one person, so "one tab only" is measured.
// Headless Chrome keeps no notifications, so showNotification is recorded in the page.
// Fresh local server state, BASE=http://localhost:8796. SHOT=<file.png> saves the status.
import puppeteer from "puppeteer-core";

const BASE = process.env.BASE ?? "http://localhost:8796";
// INVITE: the start code of that server, if it is not the one from wrangler.toml.
const BOOTSTRAP = process.env.INVITE ?? "dev-bootstrap-invite";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await puppeteer.launch({
  executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe", headless: true, protocolTimeout: 120000,
  args: ["--mute-audio", "--no-first-run", "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", "--disable-background-timer-throttling", "--disable-renderer-backgrounding"],
});
let failed = 0, passed = 0;
const check = (ok, msg) => { ok ? passed++ : failed++; console.log((ok ? "ok   " : "FAIL ") + msg); };
const until = async (fn, ms = 15000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await fn().catch(() => false)) return true; await sleep(200); } return false; };

/** runs in every page: a browser whose push service is off, and a record of what would be shown */
function probes(mode) {
  if (!localStorage.getItem("lang")) localStorage.setItem("lang", "en");
  window.__shown = [];
  ServiceWorkerRegistration.prototype.showNotification = async function (title, o) { window.__shown.push({ title, body: o.body, tag: o.tag, data: o.data }); };
  PushManager.prototype.getSubscription = async () => null;
  PushManager.prototype.subscribe = async () => {
    if (mode === "push") return { endpoint: "https://fcm.googleapis.com/fcm/send/test-" + Math.random().toString(36).slice(2), options: {}, unsubscribe: async () => true };
    throw new DOMException("Registration failed - push service error", "AbortError");
  };
  // this server may have no push key of its own: without one the page would not even try
  const real = window.fetch.bind(window);
  window.fetch = (url, o) => String(url).endsWith("/api/push/key") ? Promise.resolve(new Response(JSON.stringify({ key: "BAEC" }), { headers: { "content-type": "application/json" } })) : real(url, o);
  Object.defineProperty(navigator, "brave", { value: { isBrave: async () => true } });
  // headless calls every page focused: the test says which one is in front
  window.__front = true;
  document.hasFocus = () => window.__front;
}

async function open(ctx, mode = "nopush", ua) {
  const page = await ctx.newPage();
  page.setDefaultTimeout(30000);
  if (ua) await page.setUserAgent(ua);
  await page.setViewport({ width: 1280, height: 900 });
  await page.evaluateOnNewDocument(probes, mode);
  page.on("pageerror", (e) => check(false, "page error: " + e.message));
  const cdp = await page.createCDPSession();
  await cdp.send("WebAuthn.enable");
  await cdp.send("WebAuthn.addVirtualAuthenticator", { options: { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } });
  return page;
}
async function person() {
  const ctx = await browser.createBrowserContext();
  await ctx.overridePermissions(BASE, ["notifications", "microphone", "camera"]);
  return { ctx, page: await open(ctx) };
}
const click = (page, sel, re) => page.evaluate((s, r) => { const el = [...document.querySelectorAll(s)].find((e) => new RegExp(r, "i").test(e.textContent + " " + (e.getAttribute("aria-label") ?? ""))); el?.click(); return !!el; }, sel, re);
async function register(page, username, invite) {
  await page.goto(BASE + "/", { waitUntil: "networkidle0" });
  await click(page, "a", "Create account"); await page.waitForSelector("#u");
  await page.type("#u", username); await page.type("#d", username);
  await page.click(".auth-card button.primary"); await page.waitForSelector("#i");
  await page.type("#i", invite); await page.click(".auth-card button.primary");
  await page.waitForSelector(".auth-who"); await page.click(".auth-card button.primary");
  await page.waitForSelector(".dock");
  const note = await page.waitForSelector(".sheet-wrap button.primary", { timeout: 8000 }).catch(() => null);
  if (note) { await note.evaluate((b) => b.click()); await sleep(800); }
}
const api = (page, m, p, b) => page.evaluate(async (m, p, b) => (await fetch(p, { method: m, headers: b ? { "content-type": "application/json" } : undefined, body: b ? JSON.stringify(b) : undefined })).json(), m, p, b);
const go = async (page, hash) => { await page.evaluate((h) => { location.hash = h; }, hash); await sleep(700); };
const say = async (page, text) => { await page.waitForSelector(".composer textarea"); await page.type(".composer textarea", text); await sleep(150); await page.$eval(".composer .send", (b) => b.click()); };
const front = (page, yes) => page.evaluate((yes) => { window.__front = yes; dispatchEvent(new Event(yes ? "focus" : "blur")); }, yes);

const alice = await person(), bob = await person();
await register(alice.page, "alice", BOOTSTRAP);
const invite = async () => (await api(alice.page, "POST", "/api/admin/invites", { note: "n", approve: false })).code;
await register(bob.page, "bobby", await invite());
await api(alice.page, "POST", "/api/friends/request", { username: "bobby" });
const aliceId = (await api(alice.page, "GET", "/api/me")).user.id, bobId = (await api(bob.page, "GET", "/api/me")).user.id;
await api(bob.page, "POST", "/api/friends/respond", { userId: aliceId, accept: true });

// bob switches notifications on; this browser cannot subscribe
await bob.page.evaluate(() => localStorage.setItem("notify", "1"));
await bob.page.goto(BASE + "/#/settings/notifications", { waitUntil: "networkidle0" });
await bob.page.reload({ waitUntil: "networkidle0" });
if (!(await bob.page.$(".panel.notify"))) await click(bob.page, "a, button", "Notifications");
const status = await until(() => bob.page.$(".open-only").then(Boolean));
check(status, "AbortError: the calm status is shown");
const text = await bob.page.$eval(".panel.notify", (e) => e.textContent);
check(/while Obsydyn is open/.test(text) && /brave:\/\/settings\/privacy/.test(text) && /Use Google services for push messaging/.test(text), "it names Brave's setting and where it is");
check(!/could not be set up/.test(text) && !(await bob.page.$(".panel.notify .err")), "no red error on a desktop");
check(await bob.page.$eval(".open-only", (e) => ![...e.querySelectorAll("button")].some((b) => b.classList.contains("primary"))), "retry is a secondary button");
if (process.env.SHOT) await (await bob.page.$(".panel.notify")).screenshot({ path: process.env.SHOT });

const second = await open(bob.ctx);
await second.goto(BASE + "/#/home", { waitUntil: "networkidle0" });
const tabs = [bob.page, second];
const shown = async () => (await Promise.all(tabs.map((p) => p.evaluate(() => window.__shown)))).flat();
const clear = () => Promise.all(tabs.map((p) => p.evaluate(() => { window.__shown = []; })));
const away = async () => { for (const p of tabs) await front(p, false); await sleep(300); };

await click(bob.page, ".panel.notify button", "test notification");
await until(async () => (await shown()).length > 0, 5000);
check((await shown()).some((n) => n.tag === "obsydyn-test"), "the test notification works without push");

await go(alice.page, "#/chats/" + bobId);
/** sends from alice and says what bob's tabs showed */
async function message(body) {
  await clear();
  await say(alice.page, body);
  await until(async () => (await shown()).length > 0, 6000);
  await sleep(1500);
  return shown();
}
await away();
let got = await message("secret words");
check(got.length === 1, "a message with both tabs away: exactly one notification (" + got.length + ")");
check(got[0]?.title === "alice" && got[0]?.body === "New message" && !JSON.stringify(got).includes("secret"), "name and no message text");
check(got[0]?.data === "/#/chats/" + aliceId, "a click leads to that chat");
await front(second, true); await sleep(300);
got = await message("in front");
check(got.length === 0, "nothing while one tab is in front (" + got.length + ")");

await go(bob.page, "#/chats/" + aliceId);
await away();
got = await message("chat open behind another window");
check(got.length === 1, "the open chat in a window that is not in front still notifies (" + got.length + ")");

await go(bob.page, "#/settings/notifications");
if (!(await bob.page.$(".panel.notify"))) await click(bob.page, "a, button", "Notifications");
await bob.page.waitForSelector(".panel.notify input[role=switch]");
const toggle = () => bob.page.$eval(".panel.notify input[role=switch]", (e) => e.click());
await toggle(); await away();
check((await message("switched off")).length === 0, "switch 'Messages' off: nothing");
await toggle();
await api(bob.page, "PUT", "/api/mutes", { conv: aliceId, hours: 0 }); await sleep(800);
await away();
check((await message("muted")).length === 0, "a muted chat: nothing");
await api(bob.page, "PUT", "/api/mutes", { conv: aliceId, hours: null }); await sleep(800);

await away(); await clear();
await click(alice.page, "button.icon-btn", "audio|voice call");
await until(async () => (await shown()).length > 0); await sleep(3000);
got = await shown();
check(got.length === 1 && got[0].body === "Is calling you", "an incoming call, once (" + got.map((n) => n.body).join(", ") + ")");
await clear();
await click(alice.page, "button", "hang up|end call|cancel");
await until(async () => (await shown()).length > 0, 8000); await sleep(1500);
got = await shown();
check(got.length === 1 && got[0].body === "Missed call", "a missed call, once (" + got.map((n) => n.body).join(", ") + ")");

const carol = await person();
await register(carol.page, "carol", await invite());
await away(); await clear();
await api(carol.page, "POST", "/api/friends/request", { username: "bobby" });
await until(async () => (await shown()).length > 0); await sleep(1500);
got = await shown();
check(got.length === 1 && got[0].title === "carol" && got[0].data === "/#/friends", "a friend request, once (" + got.length + ")");

await away(); await clear();
await api(alice.page, "POST", "/api/party", { invite: [bobId] });
await until(async () => (await shown()).length > 0); await sleep(1500);
got = await shown();
check(got.length === 1 && got[0].data === "/#/party", "a party invitation, once (" + got.length + ")");

// a browser where push works: the service worker speaks, the page stays quiet
await second.close();
tabs.pop();
const works = await open(bob.ctx, "push");
await works.goto(BASE + "/#/home", { waitUntil: "networkidle0" });
check(await until(() => works.evaluate(() => localStorage.getItem("push") === "1")), "push that works is subscribed");
tabs.splice(0, 1, works);
await bob.page.close();
await away();
check((await message("with push")).length === 0, "with push the page shows nothing of its own");

// phones keep what they had
const phone = await open(bob.ctx, "nopush", "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36");
await works.close();
await phone.goto(BASE + "/#/settings/notifications", { waitUntil: "networkidle0" });
if (!(await phone.$(".panel.notify"))) await click(phone, "a, button", "Notifications");
check(await until(() => phone.$eval(".panel.notify", (e) => /could not be set up/.test(e.textContent))) && !(await phone.$(".open-only")), "Android: the status is as before");

console.log(`${passed} passed, ${failed} failed`);
await browser.close();
process.exit(failed ? 1 : 0);
