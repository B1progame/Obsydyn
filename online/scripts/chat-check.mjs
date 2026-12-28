// The chat itself with two users against a LOCAL server with a fresh database: at once on screen, sent and
// delivered marks, offline then online without doubles, kept messages after a reload, draft, typing,
// and nothing left behind after sign-out.   BASE=http://localhost:8787 node chat-check.mjs
import puppeteer from "puppeteer-core";

const BASE = process.env.BASE ?? "http://localhost:8787";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const fails = [];
const check = (ok, msg) => { if (!ok) fails.push(msg); console.log(ok ? "ok  " : "FAIL", msg); };
const until = async (fn, ms = 30000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await fn()) return true; await sleep(250); } return false; };
const browser = await puppeteer.launch({ executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe", headless: true, protocolTimeout: 120000, args: ["--mute-audio", "--no-first-run", "--disable-background-timer-throttling", "--disable-renderer-backgrounding", "--disable-backgrounding-occluded-windows"] });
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
await openChat(alice, bobId);
await sleep(2500);
await bob.page.goto(BASE + "/#/home", slow); await bob.page.reload({ waitUntil: "networkidle0", ...slow }); await bob.page.waitForSelector(".dock");
await sleep(1500);

await say(alice, "first words");
check(await until(async () => (await row(alice, "first words"))?.state === "sent" || (await row(alice, "first words"))?.state === "delivered"), "a sent message is marked");
check(await until(async () => (await row(alice, "first words"))?.state === "delivered"), "delivered once the other device has it");
check((await alice.page.$eval(".composer textarea", (e) => e.value)) === "", "the input is empty again");

// offline, then online: stays in order, goes by itself, once
await alice.page.setOfflineMode(true);
await say(alice, "offline one");
await say(alice, "offline two");
check(await until(async () => (await row(alice, "offline two"))?.state === "failed"), "without a connection it says not sent");
check(!!(await alice.page.$(".messages .again")), "and offers to try again");
await alice.page.setOfflineMode(false);
check(await until(async () => ["sent", "delivered"].includes((await row(alice, "offline two"))?.state)), "back online it goes by itself");
await openChat(bob, aliceId);
check(await until(async () => (await count(bob, "offline two")) === 1), "the other side has it");
await sleep(1000);
const got = (await rows(bob)).map((r) => r.text);
check(JSON.stringify(got) === JSON.stringify(["first words", "offline one", "offline two"]), "in the order written, none twice: " + JSON.stringify(got));

// typing
await sleep(2500); // the socket of the reloaded page
await bob.page.type(".composer textarea", "hmm");
check(await until(async () => !!(await alice.page.$(".typing")), 6000), "the other side sees the typing");
check(await until(async () => !(await alice.page.$(".typing")), 12000), "and it goes away again");

// draft and kept messages: with the message and chat requests cut off, what is kept still shows
await bob.page.type(".composer textarea", " draft");
await sleep(1200);
const s = await stored(bob);
check(s.keys.some((k) => k.includes("|c:" + aliceId)) && !/first words|offline|draft/.test(s.dump), "kept on the device, and sealed");
await bob.page.setRequestInterception(true);
const cut = (q) => (/\/api\/(messages|inbox|friends|groups)/.test(q.url()) ? q.abort() : q.continue());
bob.page.on("request", cut);
await bob.page.reload({ waitUntil: "domcontentloaded", ...slow });
check(await until(async () => (await count(bob, "first words")) === 1), "after a reload the chat shows without fetching it");
check(await until(async () => (await bob.page.$eval(".composer textarea", (e) => e.value).catch(() => "")) === "hmm draft"), "the draft is still there");
bob.page.off("request", cut);
await bob.page.setRequestInterception(false);

// a chat cleared on this device leaves nothing
await openChat(bob, aliceId);
await bob.page.evaluate(() => { window.confirm = () => true; });
await bob.page.$eval(".thread-head .icon-btn:last-child", (b) => b.click());
await sleep(800);
await click(bob, "button", "Clear history");
check(await until(async () => !(await stored(bob)).keys.some((k) => k.includes("|c:" + aliceId))), "clearing the chat removes it from the store");

// sign-out empties everything
check((await stored(alice)).keys.length > 0, "something is kept before sign-out");
await alice.page.goto(BASE + "/#/settings", slow);
await sleep(1500);
await click(alice, "button", "^\\s*Sign out\\s*$");
check(await until(async () => (await stored(alice)).keys.length === 0), "after sign-out the store is empty");

await browser.close();
console.log(fails.length ? "\nFAILED:\n" + fails.join("\n") : "\nall good");
process.exit(fails.length ? 1 : 0);
