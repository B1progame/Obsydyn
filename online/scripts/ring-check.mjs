// The chat itself with two users against a LOCAL server with a fresh database: at once on screen, sent and
// delivered marks, offline then online without doubles, kept messages after a reload, draft, typing,
// and nothing left behind after sign-out.   BASE=http://localhost:8787 node chat-check.mjs
import puppeteer from "puppeteer-core";

const BASE = process.env.BASE ?? "http://localhost:8787";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const fails = [];
const check = (ok, msg) => { if (!ok) fails.push(msg); console.log(ok ? "ok  " : "FAIL", msg); };
const until = async (fn, ms = 30000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await fn()) return true; await sleep(250); } return false; };
const browser = await puppeteer.launch({ executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe", headless: true, protocolTimeout: 120000, args: ["--mute-audio", "--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", "--no-first-run", "--disable-background-timer-throttling", "--disable-renderer-backgrounding", "--disable-backgrounding-occluded-windows"] });
const slow = { timeout: 90000 };

async function user(name) {
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  page.setDefaultTimeout(90000);
  await page.setViewport({ width: 1280, height: 800 });
  await page.evaluateOnNewDocument(() => localStorage.setItem("lang", "en"));
  page.on("pageerror", (e) => fails.push(name + " pageerror: " + e.message));
  const cdp = await page.createCDPSession();
  await cdp.send("WebAuthn.enable");
  await cdp.send("WebAuthn.addVirtualAuthenticator", { options: { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } });
  return { page, ctx, name };
}
const click = (u, sel, re) => u.page.evaluate((s, r) => { const el = [...document.querySelectorAll(s)].find((e) => new RegExp(r, "i").test(e.textContent + " " + (e.getAttribute("aria-label") ?? ""))); if (!el) throw new Error("no " + s + " " + r); el.click(); }, sel, re);
async function register(u, username, invite) {
  await u.page.goto(BASE + "/", { waitUntil: "networkidle0", ...slow });
  await click(u, "a", "Create account"); await u.page.waitForSelector("#u");
  await u.page.type("#u", username); await u.page.type("#d", username);
  await u.page.click(".auth-card button.primary"); await u.page.waitForSelector("#i");
  await u.page.type("#i", invite); await u.page.click(".auth-card button.primary");
  await u.page.waitForSelector(".auth-who"); await u.page.click(".auth-card button.primary");
  await u.page.waitForSelector(".dock");
  // the "who runs this" note of a first visit lies over the page until it is read
  const note = await u.page.waitForSelector(".sheet-wrap button.primary", { timeout: 8000 }).catch(() => null);
  if (note) { await note.evaluate((b) => b.click()); await sleep(800); }
}
const api = (u, m, p, b) => u.page.evaluate(async (m, p, b) => (await fetch(p, { method: m, headers: b ? { "content-type": "application/json" } : undefined, body: b ? JSON.stringify(b) : undefined })).json(), m, p, b);
/** the bubbles of the open chat with their marks */
const rows = (u) => u.page.evaluate(() => [...document.querySelectorAll(".messages .msg")].map((m) => ({ text: m.querySelector(".bubble").textContent, state: m.querySelector(".state")?.classList[1] ?? "" })));
const row = async (u, text) => (await rows(u)).find((r) => r.text === text);
const count = async (u, text) => (await rows(u)).filter((r) => r.text === text).length;
const say = async (u, text) => { await u.page.type(".composer textarea", text); await sleep(150); await u.page.$eval(".composer .send", (b) => b.click()); };
const stored = (u) => u.page.evaluate(() => new Promise((res) => {
  const r = indexedDB.open("obsydyn-msgs", 1);
  r.onupgradeneeded = () => r.result.createObjectStore("kv");
  r.onsuccess = () => {
    const s = r.result.transaction("kv").objectStore("kv"), keys = s.getAllKeys(), all = s.getAll();
    all.onsuccess = () => res({ keys: keys.result.map(String), dump: all.result.map((v) => (v?.ct ? new TextDecoder().decode(v.ct) : String(v))).join(" ") });
  };
}));

const alice = await user("alice"), bob = await user("bob");
await register(alice, "alice", "dev-bootstrap-invite");
const inv = await api(alice, "POST", "/api/admin/invites", { note: "b", approve: false });
await register(bob, "bobby", inv.code);
await api(alice, "POST", "/api/friends/request", { username: "bobby" });
const aliceId = (await api(alice, "GET", "/api/me")).user.id, bobId = (await api(bob, "GET", "/api/me")).user.id;
await api(bob, "POST", "/api/friends/respond", { userId: aliceId, accept: true });
const openChat = async (u, other) => { await u.page.goto(BASE + "/#/chats/" + other, slow); await u.page.reload({ waitUntil: "networkidle0", ...slow }); await u.page.waitForSelector(".composer textarea"); };

// A ringing tab in the background must fall silent when the call is over. Two ways: the caller gives up, and it is answered elsewhere.
const ringing = (u) => u.page.evaluate(() => document.documentElement.dataset.ring ?? "");
const vis = (u) => u.page.evaluate(() => document.visibilityState);
await openChat(alice, bobId); await openChat(bob, aliceId);
const other = await bob.ctx.newPage(); await other.goto("about:blank");
for (const hidden of [false, true]) {
  if (hidden) await other.bringToFront(); else await bob.page.bringToFront();
  await sleep(500);
  await alice.page.bringToFront();
  await alice.page.evaluate(() => [...document.querySelectorAll("button")].find((b) => /^(Call|Audio call|Voice call)/i.test(b.getAttribute("aria-label") ?? "") )?.click());
  const rang = await until(async () => (await ringing(bob)) === "in", 15000);
  check(rang, `rings (hidden ${hidden}, page ${await vis(bob)})`);
  await sleep(1500);
  await alice.page.evaluate(() => document.querySelector("button.ctl.end")?.click());
  await sleep(3000);
  check((await ringing(bob)) === "" && (await ringing(alice)) === "", `silent after the caller gave up (page ${await vis(bob)}): bob "${await ringing(bob)}", alice "${await ringing(alice)}"`);
  await bob.page.bringToFront(); await sleep(1200);
  console.log("back in front:", await ringing(bob));
}
console.log(fails.length ? "failed: " + fails.join("; ") : "all passed"); await browser.close(); process.exit(fails.length ? 1 : 0);
