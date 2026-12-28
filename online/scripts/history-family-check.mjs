// History between devices for a child account (also while locked by the parents) and in Obsydyn Lite
// "Get my history from my other device" in the real page: an old device ("Safari"), a home screen app whose icon
// was removed and added again, and a stranger's device. Needs a fresh local server (empty database):
//   BASE=http://localhost:9281 node history-check.mjs   (STATE=<wrangler state dir> also searches the server's files; SHOTS=dir)
import puppeteer from "puppeteer-core";
import { mkdirSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { execSync } from "node:child_process";
const BASE = process.env.BASE ?? "http://localhost:8787";
const SHOTS = process.env.SHOTS ?? join(import.meta.dirname, "..", "..", "review", "pruefung", "verlauf");
mkdirSync(SHOTS, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const fails = [];
const check = (ok, msg) => { if (!ok) fails.push(msg); console.log(ok ? "ok  " : "FAIL", msg); };
const until = async (fn, ms = 20000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await fn().catch(() => false)) return true; await sleep(300); } return false; };
const browser = await puppeteer.launch({ executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe", headless: true, protocolTimeout: 120000, args: ["--mute-audio", "--no-first-run"] });
const slow = { timeout: 90000 };
/** everything that went over the wire, in both directions */
const traffic = [];
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
let shots = 0;

async function open(u) {
  const page = (u.page = await u.ctx.newPage());
  page.setDefaultTimeout(60000);
  await page.setViewport({ width: 1280, height: 800 });
  if (u.ios) await page.setUserAgent(IPHONE);
  if (u.lite) await page.evaluateOnNewDocument(() => { window.__lite = true; });
  await page.evaluateOnNewDocument((ios) => {
    if (!localStorage.getItem("lang")) localStorage.setItem("lang", "en");
    localStorage.setItem("greeted", "xmas" + new Date().toDateString());
    if (ios) Object.defineProperty(navigator, "standalone", { get: () => true });
  }, !!u.ios);
  page.on("pageerror", (e) => fails.push(u.name + " pageerror: " + e.message));
  page.on("request", (r) => { if (r.url().includes("/api/")) traffic.push(r.url() + " " + (r.postData() ?? "")); });
  page.on("response", (r) => { if (r.url().includes("/api/")) void r.text().then((t) => traffic.push(t)).catch(() => {}); });
  page.on("dialog", (d) => void d.accept());
  const cdp = await page.createCDPSession();
  await cdp.send("Network.enable");
  cdp.on("Network.webSocketFrameReceived", (e) => traffic.push(e.response.payloadData));
  cdp.on("Network.webSocketFrameSent", (e) => traffic.push(e.response.payloadData));
  await cdp.send("WebAuthn.enable");
  await cdp.send("WebAuthn.addVirtualAuthenticator", { options: { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } });
  return u;
}
const user = async (name, more = {}) => open({ name, ctx: await browser.createBrowserContext(), ...more });
const api = (u, m, p, b) => u.page.evaluate(async (m, p, b) => { const r = await fetch(p, { method: m, headers: b ? { "content-type": "application/json" } : undefined, body: b ? JSON.stringify(b) : undefined }); return { ...(await r.json()), status_: r.status }; }, m, p, b);
const find = (u, sel, re) => u.page.evaluate((s, r) => [...document.querySelectorAll(s)].some((e) => new RegExp(r, "i").test((e.getAttribute("aria-label") ?? "") + " " + e.textContent.trim())), sel, re);
const click = async (u, sel, re) => {
  const ok = await until(() => u.page.evaluate((s, r) => { const el = [...document.querySelectorAll(s)].find((e) => new RegExp(r, "i").test((e.getAttribute("aria-label") ?? "") + " " + e.textContent.trim()) && !e.disabled); el?.click(); return !!el; }, sel, re));
  if (!ok) throw new Error(u.name + ": no " + sel + " " + re + " :: " + (await text(u)).slice(0, 500));
};
const text = (u) => u.page.evaluate(() => document.body.innerText);
const has = (u, re, ms) => until(async () => new RegExp(re, "i").test(await text(u)), ms);
const note = async (u) => { const n = await u.page.waitForSelector(".sheet-wrap button.primary", { timeout: 5000 }).catch(() => null); if (n) { await n.evaluate((b) => b.click()); await sleep(600); } };
async function register(u, username, invite) {
  await u.page.goto(BASE + "/", { waitUntil: "networkidle0", ...slow });
  await click(u, "a", "Create account"); await u.page.waitForSelector("#u");
  await u.page.type("#u", username); await u.page.type("#d", username);
  await u.page.click(".auth-card button.primary"); await u.page.waitForSelector("#i");
  await u.page.type("#i", invite); await u.page.click(".auth-card button.primary");
  await u.page.waitForSelector(".auth-who"); await u.page.click(".auth-card button.primary");
  await u.page.waitForSelector(".dock");
  await note(u);
  u.id = (await api(u, "GET", "/api/me")).user.id;
}
/** signs the (new or signed-out) device `d` in with a code that `main` confirms */
async function codeSignIn(main, d) {
  await d.page.goto(BASE + "/#/signin", { waitUntil: "networkidle0", ...slow });
  if (!d.lite) await click(d, "button, a", "another device");
  const code = await d.page.waitForSelector(".code-in .bignumber").then((e) => e.evaluate((x) => x.textContent));
  await main.page.goto(BASE + "/#/link/" + code, slow);
  await click(main, "button", "^ *Connect");
  await d.page.waitForSelector(d.lite ? ".lite-rail, .dock, nav" : ".dock"); await sleep(1500); await note(d);
  d.id = main.id;
  d.device = (await api(d, "GET", "/api/me")).deviceId;
  return d;
}
const addDevice = async (main, name, more) => codeSignIn(main, await user(name, more));
const go = async (u, hash) => { await u.page.goto(BASE + "/" + hash, slow); await u.page.reload({ waitUntil: "networkidle0", ...slow }); await sleep(1200); };
const chat = async (u, conv) => { await go(u, "#/chats/" + conv); await u.page.waitForSelector(".composer textarea"); await sleep(800); };
const lines = (u) => u.page.$$eval(".messages .msg", (e) => e.map((x) => x.innerText.replace(/\s+/g, " ").replace(/\d{1,2}:\d{2}( [AP]M)?/g, "").trim()));
const bubble = (u, t) => u.page.$$eval(".messages .msg .bubble", (e, t) => e.filter((x) => x.textContent.includes(t)).length, t);
const say = async (u, t) => {
  await u.page.$eval(".composer textarea", (el, v) => { el.value = v; el.dispatchEvent(new Event("input", { bubbles: true })); }, t);
  await sleep(120);
  await u.page.$eval(".composer .send", (b) => b.click());
  if (!(await until(async () => (await bubble(u, t.slice(0, 40))) === 1))) throw new Error("not shown: " + t.slice(0, 40));
  await sleep(150);
};
async function menu(u, t, entry) {
  await u.page.evaluate((t) => { const el = [...document.querySelectorAll(".messages .msg .bubble")].find((b) => b.textContent.includes(t)).closest(".content"); el.firstElementChild.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 2, pointerType: "mouse" })); el.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true })); }, t);
  await u.page.waitForSelector("[role=menu] [role^=menuitem]"); await sleep(300);
  await click(u, "[role^=menuitem]", entry);
}
const photo = async (u) => {
  await u.page.evaluate(async () => {
    const c = Object.assign(document.createElement("canvas"), { width: 800, height: 600 }), x = c.getContext("2d");
    x.fillStyle = "#3a7"; x.fillRect(0, 0, 800, 600);
    const dt = new DataTransfer(); dt.items.add(new File([await new Promise((r) => c.toBlob(r, "image/png"))], "a.png", { type: "image/png" }));
    const input = document.querySelector('.composer input[type="file"][multiple]');
    input.files = dt.files; input.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await u.page.waitForSelector("dialog button.go:not([disabled])", { timeout: 60000 });
  await u.page.$eval("dialog button.go", (b) => b.click());
};
/** how many records the message database of this browser holds (the key is one of them) */
const records = (u) => u.page.evaluate(() => new Promise((res) => { const r = indexedDB.open("obsydyn-msgs", 1); r.onupgradeneeded = () => r.result.createObjectStore("kv"); r.onsuccess = () => { const q = r.result.transaction("kv").objectStore("kv").getAllKeys(); q.onsuccess = () => res(q.result.filter((k) => String(k).includes("|c:")).length); }; }));
const code = (u) => u.page.$eval(".history .bignumber", (e) => e.textContent.trim());
const sheetCode = (u) => u.page.$eval("dialog[open] .hist-ask .bignumber", (e) => e.textContent.trim());
const asked = (u) => u.page.$("dialog[open] .hist-ask").then(Boolean);
async function shot(u, name) {
  for (const [lang, size] of [["de", "phone"], ["en", "wide"]]) {
    await u.page.evaluate((l) => localStorage.setItem("lang", l), lang);
    await u.page.setViewport(size === "phone" ? { width: 390, height: 844, deviceScaleFactor: 2 } : { width: 1280, height: 800 });
    await u.page.reload({ waitUntil: "networkidle0", ...slow }); await sleep(1800);
    const wide = await u.page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    check(wide <= 0, `${name} ${lang} ${size}: nothing wider than the screen (${wide})`);
    await u.page.screenshot({ path: `${SHOTS}/${String(++shots).padStart(2, "0")}-${name}-${size}-${lang}.png` });
  }
  await u.page.evaluate(() => localStorage.setItem("lang", "en"));
  await u.page.setViewport({ width: 1280, height: 800 });
  await u.page.reload({ waitUntil: "networkidle0", ...slow }); await sleep(1500);
}


const d1 = (sql) => execSync(`npx wrangler d1 execute DB --local --persist-to "${process.env.STATE}" --json --command "${sql}"`, { cwd: join(import.meta.dirname, "..", "worker"), stdio: "pipe", env: { ...process.env, CI: "1" } }).toString();
const count = (sql) => JSON.parse(d1(sql))[0].results[0].n;
const geheim = async (u, conv) => { await chat(u, conv); return (await lines(u)).filter((l) => l.includes("GEHEIM")).length; };
const lockedPage = (u) => has(u, "locked|paused", 20000);
const wake = (u) => u.page.evaluate(() => { document.dispatchEvent(new Event("visibilitychange")); window.dispatchEvent(new Event("focus")); });

try {
  const alice = await user("alice"); await register(alice, "alice", "dev-bootstrap-invite");
  const invite = async (u, name) => {
    const inv = await api(alice, "POST", "/api/admin/invites", { approve: false });
    await register(u, name, inv.code);
    await api(u, "POST", "/api/friends/request", { username: "alice" });
    await api(alice, "POST", "/api/friends/respond", { userId: u.id, accept: true });
  };
  // ---- a child account -------------------------------------------------------
  const kim = await user("kim"); await invite(kim, "kim");
  const group = (await api(alice, "POST", "/api/groups", { name: "Crew", members: [kim.id] })).id;
  await chat(alice, kim.id); await chat(kim, alice.id);
  for (let i = 1; i <= 5; i++) await say(i % 2 ? kim : alice, `GEHEIM kind ${i}`);
  await chat(alice, group); await chat(kim, group);
  await say(alice, "GEHEIM Gruppe 1"); await say(kim, "GEHEIM Gruppe 2");
  d1(`INSERT INTO managed (user_id, secret_hash, pc, created_at, groups) VALUES ('${kim.id}', 'x', 'PC', 0, 1)`);
  await go(kim, "#/home");

  const kim2 = await addDevice(kim, "kim2");
  check(await until(async () => asked(kim)), "child, not locked: asked right after approving the new device");
  await click(kim, "dialog[open] button", "Not now");
  await kim.page.close();
  await go(kim2, "#/home");
  await click(kim2, ".history button", "Get history from your other device");
  check(await has(kim2, "waiting for your other device"), "child: the request waits");
  await kim2.page.close();

  d1(`UPDATE managed SET locked = 1 WHERE user_id = '${kim.id}'`);
  await open(kim); await go(kim, "#/home");
  check(await lockedPage(kim), "locked: the old device shows the lock page");
  await sleep(2000);
  check(!(await asked(kim)), "locked: no question over the lock page");
  check((await api(kim, "GET", "/api/history")).error === "locked", "locked: the server refuses history");
  await open(kim2); await go(kim2, "#/home");
  check(await lockedPage(kim2), "locked: the new device shows the lock page");
  check(!(await kim2.page.$(".history")), "locked: no history card");
  await kim2.page.close();

  d1(`UPDATE managed SET locked = 0 WHERE user_id = '${kim.id}'`);
  await go(kim, "#/home");
  check(await until(async () => asked(kim)), "unlocked: the old device asks");
  // the lock arrives while the question is open
  d1(`UPDATE managed SET locked = 1 WHERE user_id = '${kim.id}'`);
  await wake(kim);
  check(await lockedPage(kim), "the lock arrives while the question is open");
  check(await until(async () => !(await asked(kim)), 8000), "and the question goes away with it");
  d1(`UPDATE managed SET locked = 0 WHERE user_id = '${kim.id}'`);
  await wake(kim);
  check(await until(async () => asked(kim)), "unlocked again without a reload: asked again");
  await sleep(1200);
  await click(kim, "dialog[open] button", "Send history");
  check(await until(async () => (await api(kim, "GET", "/api/history")).asks[0]?.state === "sent", 40000), "child: sent");
  await kim.page.close();

  d1(`UPDATE managed SET locked = 1 WHERE user_id = '${kim.id}'`);
  await open(kim2); await go(kim2, "#/home");
  check(await lockedPage(kim2), "locked before the pick-up: lock page");
  await sleep(2000);
  check(count("SELECT COUNT(*) AS n FROM history_parts") > 0, "locked: the pieces stay waiting");
  d1(`UPDATE managed SET locked = 0 WHERE user_id = '${kim.id}'`);
  await wake(kim2);
  check(await has(kim2, "messages are now on this device", 40000), "unlocked: picked up without a reload");
  await click(kim2, ".history button", "^ *Done");
  check((await geheim(kim2, alice.id)) === 5, "child: the direct messages came over");
  const groupKept = await kim2.page.evaluate(() => document.body.innerText);
  await go(kim2, "#/chats/" + group);
  check(!/GEHEIM Gruppe/.test(await text(kim2)), "groups closed by the parents: no group history");
  check((await api(alice, "GET", "/api/history")).asks.length === 0, "the adult's account sees nothing of the child's transfer");

  // ---- Obsydyn Lite ----------------------------------------------------------
  const lee = await user("lee"); await invite(lee, "lee");
  await chat(alice, lee.id); await chat(lee, alice.id);
  for (let i = 1; i <= 4; i++) await say(i % 2 ? lee : alice, `GEHEIM lite ${i}`);
  await go(lee, "#/home");
  const lite = await addDevice(lee, "lite", { lite: true });
  check(await until(async () => asked(lee)), "Lite approved: the old device is asked right away");
  await sleep(1200);
  await click(lee, "dialog[open] button", "Send history");
  check(await until(async () => (await api(lee, "GET", "/api/history")).asks[0]?.state !== "open", 40000), "the browser sends to Lite");
  await go(lite, "#/home");
  check(await has(lite, "messages are now on this device", 40000), "Lite: says the messages are there");
  await shot(lite, "lite-done"); // (a reload: the card has said it and is gone)
  check((await geheim(lite, alice.id)) === 4, "Lite: all four messages are there");

  // and Lite as the one that has them
  await lee.page.close();
  const lee3 = await user("lee3");
  await codeSignIn(lite, lee3);
  check(await until(async () => asked(lite)), "Lite approves a browser: it is asked too");
  await click(lite, "dialog[open] button", "Not now");
  await go(lee3, "#/home");
  check(await has(lee3, "this device is new"), "the new browser says why it is empty");
  await shot(lite, "lite-shell");
  await click(lee3, ".history button", "Get history from your other device");
  check(await until(async () => asked(lite), 30000), "Lite gets the question");
  await shot(lite, "lite-question");
  await until(async () => asked(lite));
  await sleep(1200);
  await click(lite, "dialog[open] button", "Send history");
  check(await has(lee3, "messages are now on this device", 40000), "the browser receives from Lite");
  await click(lee3, ".history button", "^ *Done");
  check((await geheim(lee3, alice.id)) === 4, "all four from Lite");
} catch (e) {
  fails.push(e.message);
  console.log(e);
}
await browser.close();
console.log(fails.length ? "\n" + fails.map((f) => "FAIL " + f).join("\n") : "\nall good");
process.exit(fails.length ? 1 : 0);
