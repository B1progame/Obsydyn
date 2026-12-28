// "Get my history from my other device" in the real page: an old device ("Safari"), a home screen app whose icon
// was removed and added again, and a stranger's device. Needs a fresh local server (empty database):
//   BASE=http://localhost:9281 node history-check.mjs   (STATE=<wrangler state dir> also searches the server's files; SHOTS=dir)
import puppeteer from "puppeteer-core";
import { mkdirSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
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
  await click(d, "button, a", "another device");
  const code = await d.page.waitForSelector(".code-in .bignumber").then((e) => e.evaluate((x) => x.textContent));
  await main.page.goto(BASE + "/#/link/" + code, slow);
  await click(main, "button", "^ *Connect");
  await d.page.waitForSelector(".dock"); await note(d);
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

try {
  const alice = await user("alice"); await register(alice, "alice", "dev-bootstrap-invite");
  const invite = async (u, name) => {
    const inv = await api(alice, "POST", "/api/admin/invites", { approve: false });
    await register(u, name, inv.code);
    await api(u, "POST", "/api/friends/request", { username: "alice" });
    await api(alice, "POST", "/api/friends/respond", { userId: u.id, accept: true });
  };
  const bob = await user("bob"); await invite(bob, "bob");
  const stranger = await user("carol");
  await register(stranger, "carol", (await api(alice, "POST", "/api/admin/invites", { approve: false })).code);

  // the home screen app of the first days
  const icon1 = await addDevice(alice, "icon1", { ios: true });
  await go(alice, "#/home");

  const group = (await api(alice, "POST", "/api/groups", { name: "Crew", members: [bob.id] })).id;
  await chat(alice, bob.id); await chat(bob, alice.id);
  for (let i = 1; i <= 6; i++) await say(i % 2 ? alice : bob, `GEHEIM eins ${i}`);
  await say(alice, "GEHEIM weg fuer alle");
  await say(bob, "GEHEIM weg fuer mich");
  await until(async () => (await bubble(alice, "weg fuer mich")) === 1);
  await menu(alice, "weg fuer alle", "Delete for everyone");
  await sleep(6500);
  await menu(alice, "weg fuer mich", "Delete for me");
  await sleep(6500);
  await menu(alice, "GEHEIM eins 2", "Heart");
  await sleep(800);
  // long ones, so that there is more than one piece
  for (let i = 1; i <= 30; i++) await say(alice, `GEHEIM lang ${String(i).padStart(2, "0")} ` + "abc def ".repeat(130));
  await photo(alice);
  check(await until(async () => !!(await alice.page.$(".messages .msg img"))), "old device: the photo is sent");
  await chat(alice, group); await chat(bob, group);
  await say(alice, "GEHEIM Gruppe 1"); await say(bob, "GEHEIM Gruppe 2"); await say(alice, "GEHEIM Gruppe 3");
  await sleep(1500);
  await chat(alice, bob.id);
  const before = { bob: await lines(alice) };
  await chat(alice, group); before.group = await lines(alice);
  check(before.bob.filter((l) => l.includes("GEHEIM")).length >= 36, "old device: " + before.bob.length + " lines with bob");

  // the icon is removed (its storage with it) and added again
  await icon1.ctx.close();
  await go(alice, "#/home");
  const icon2 = await user("icon2", { ios: true });
  await codeSignIn(alice, icon2);
  // right after letting it in, the old device is asked once; "not now" here, so the other way is tried
  check(await until(async () => asked(alice)), "right after approving: the old device is asked whether the new one gets it");
  check((await sheetCode(alice)).replace(/\s/g, "").length === 12, "with a code to compare");
  await click(alice, "dialog[open] button", "Not now");
  await alice.page.close(); // Safari goes to the background: only one of the two is in front

  await go(icon2, "#/home");
  check(await has(icon2, "this device is new"), "the new app says why it is empty");
  check((await records(icon2)) === 0 || !/GEHEIM eins/.test(await text(icon2)), "and nothing old is there");
  await shot(icon2, "new-empty");
  await click(icon2, ".history button", "Get history from your other device");
  check(await has(icon2, "waiting for your other device"), "the request waits");
  const mine = await code(icon2);
  await shot(icon2, "new-waiting");

  // the stranger gets nowhere
  const theirs = await api(stranger, "GET", "/api/history");
  check(Array.isArray(theirs.asks) && !theirs.asks.length, "a stranger sees no request");
  const askId = (await api(icon2, "GET", "/api/history")).asks[0].id;
  check((await api(stranger, "POST", `/api/history/${askId}/begin`, {})).status_ === 404, "and cannot answer it");
  check((await api(stranger, "GET", `/api/history/${askId}/part/0`)).status_ === 404, "nor read a piece");
  check((await api(stranger, "POST", "/api/history", { device: icon2.device })).status_ === 403, "nor ask in this person's name");
  check((await api(bob, "GET", "/api/history")).asks.length === 0, "a friend sees nothing either");
  await icon2.page.close();

  // Safari is opened again; the connection breaks in the middle of the sending
  await open(alice);
  await alice.page.setRequestInterception(true);
  let cut = 0, puts = 0;
  alice.page.on("request", (r) => {
    if (r.method() === "PUT" && r.url().includes("/api/history/")) { puts++; if (puts === 2 && !cut++) return void r.abort(); }
    void r.continue();
  });
  await go(alice, "#/home");
  check(await until(async () => asked(alice)), "opened again later, the old device asks");
  check((await sheetCode(alice)) === mine, "the same code on both: " + mine);
  await shot(alice, "old-question");
  check(await until(async () => asked(alice)), "still asked after a reload");
  await sleep(1200);
  await click(alice, "dialog[open] button", "Send history");
  check(await has(alice, "not fully sent"), "cut off: it says so");
  check(cut === 1, "one piece was cut off");
  await go(alice, "#/home"); // reload, as after a lock screen: goes on without asking again
  check(await until(async () => (await api(alice, "GET", "/api/history")).asks[0]?.state === "sent", 40000), "after the reload it finishes by itself");
  check(!(await asked(alice)), "without asking a second time");
  await alice.page.close();

  // what waits on the server is sealed
  const stateDir = process.env.STATE;
  const grep = (dir) => readdirSync(dir).some((f) => { const p = join(dir, f); return statSync(p).isDirectory() ? grep(p) : readFileSync(p).includes("GEHEIM"); });
  if (stateDir) check(!grep(stateDir), "no plain text in the server's files while the pieces wait");

  // the app is opened again, long after Safari was closed
  await open(icon2);
  await go(icon2, "#/home");
  check(await has(icon2, "messages are now on this device", 40000), "the new app picks it up with the old one closed");
  await shot_done(icon2);
  async function shot_done(u) {
    await u.page.screenshot({ path: `${SHOTS}/${String(++shots).padStart(2, "0")}-new-done-wide-en.png` });
    await u.page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 }); await sleep(600);
    await u.page.screenshot({ path: `${SHOTS}/${String(++shots).padStart(2, "0")}-new-done-phone-en.png` });
    await u.page.setViewport({ width: 1280, height: 800 });
  }
  check(await has(icon2, "old entry"), "it offers to remove the dead entry of the removed icon");
  const n = (await api(icon2, "GET", "/api/me")).devices.filter((d) => !d.revoked).length;
  await click(icon2, ".history button", "^ *Remove");
  check(await until(async () => (await api(icon2, "GET", "/api/me")).devices.filter((d) => !d.revoked).length === n - 1), "removed after the yes");
  await click(icon2, ".history button", "^ *Done");
  check((await api(icon2, "GET", "/api/history")).asks.length === 0, "nothing of it stays on the server");

  const norm = (l) => l.map((x) => x.replace(/ (Sent|Delivered|Read)\b/g, "").replace(/\s+/g, " ").trim()).filter((x) => x.includes("GEHEIM"));
  await chat(icon2, bob.id);
  const got = await lines(icon2);
  const a = norm(before.bob), b = norm(got);
  check(b.length === a.length && b.every((x, i) => x.slice(0, 40) === a[i].slice(0, 40)), `the chat with bob: same lines in the same order (${a.length} / ${b.length})`);
  check((await bubble(icon2, "weg fuer alle")) === 0 && (await bubble(icon2, "weg fuer mich")) === 0, "deleted stays deleted");
  check(await icon2.page.$$eval(".messages .msg", (e) => e.some((x) => x.textContent.includes("eins 2") && !!x.querySelector("[class*=react], [class*=rx]"))), "the reaction came along");
  await icon2.page.screenshot({ path: `${SHOTS}/${String(++shots).padStart(2, "0")}-new-chat.png` });
  await go(icon2, "#/chats/" + bob.id);
  check((await lines(icon2)).length === got.length, "a reload keeps them and doubles nothing");
  await chat(icon2, group);
  const g = norm(await lines(icon2));
  check(g.length === 3 && norm(before.group).every((x, i) => g[i]?.slice(0, 30) === x.slice(0, 30)), "the group too: " + g.length);

  // photos come straight from the other device once both are open
  await open(alice); await go(alice, "#/home");
  await chat(icon2, bob.id);
  const arrived = await until(async () => !!(await icon2.page.$(".messages .msg img")), 40000);
  check(arrived, "the photo arrives while both are open");
  // new messages still work on both, and nothing is asked again
  await chat(alice, bob.id); await chat(bob, alice.id); await say(bob, "GEHEIM danach");
  check(await until(async () => (await bubble(icon2, "danach")) === 1 && (await bubble(alice, "danach")) === 1), "new messages reach both");
  check(!(await asked(alice)), "the old device is not asked again");

  // no
  await chat(alice, bob.id); await go(alice, "#/home");
  const third = await user("third");
  await codeSignIn(alice, third);
  check(await until(async () => asked(alice)), "a third device: asked again");
  await click(alice, "dialog[open] button", "Not now");
  await go(third, "#/home");
  await click(third, ".history button", "Get history from your other device");
  check(await until(async () => asked(alice)), "the old device, open, hears of the request at once");
  await click(alice, "dialog[open] button", "^ *No$");
  check(await has(third, "declined on the other device"), "declined: the new one says so");
  check((await records(third)) === 0 || !/GEHEIM eins/.test(await text(third)), "and gets nothing");
  await go(alice, "#/settings/devices");
  check(await find(alice, ".history-care button", "Send history to"), "later, too: under Devices and sign-in");
  check(/delete the icon/i.test(await text(alice)), "it says what deleting the icon does");
  await shot(alice, "devices-page");

  // a removed device gets nothing and loses what it had
  await go(third, "#/home");
  await chat(alice, bob.id); await say(alice, "GEHEIM fuer drei"); await chat(third, bob.id);
  check(await until(async () => (await records(third)) > 0), "the third device keeps what it reads");
  await api(alice, "DELETE", "/api/devices/" + third.device);
  check(await until(async () => (await third.page.evaluate(() => location.hash)) === "#/signin"), "removed: signed out");
  check(await until(async () => (await records(third)) === 0), "and nothing of the chats stays on it");
  check((await api(third, "GET", "/api/history")).status_ === 401, "and no history for it");
  await third.ctx.close();

  // a session that merely ran out keeps everything
  await alice.page.close();
  await chat(icon2, bob.id);
  const kept = await records(icon2);
  const cdp = await icon2.page.createCDPSession();
  await cdp.send("Network.clearBrowserCookies");
  await go(icon2, "#/home");
  check(await until(async () => (await icon2.page.evaluate(() => location.hash)) !== "#/home" || !(await icon2.page.$(".dock"))), "without its session it is signed out");
  await sleep(1500);
  check(kept > 0 && (await records(icon2)) === kept, `and keeps its sealed records (${kept} / ${await records(icon2)})`);
  await open(alice); await go(alice, "#/home");
  await codeSignIn(alice, icon2);
  await chat(icon2, bob.id);
  check((await bubble(icon2, "GEHEIM eins 1")) === 1, "signed in again, the old messages are still there");
  check(!(await asked(alice)), "the same device again: nothing to ask");

  // a real sign-out still leaves nothing
  await go(icon2, "#/profile");
  await click(icon2, "button", "^ *Sign out$");
  check(await until(async () => (await icon2.page.evaluate(() => location.hash)) === "#/signin"), "sign-out");
  check(await until(async () => (await records(icon2)) === 0), "after a sign-out nothing is left");
  check(!(await icon2.page.evaluate(() => Object.keys(localStorage).some((k) => k.startsWith("hist-") || k === "device-id"))), "no notes about it either");

  check(!traffic.some((t) => t.includes("GEHEIM")), `no plain text on the wire (${traffic.length} bodies and frames looked at)`);
  if (stateDir) check(!grep(stateDir), "no plain text in the server's files at the end");
} catch (e) {
  fails.push(String(e?.stack ?? e));
  console.log("FAIL", String(e?.stack ?? e));
}
await browser.close();
console.log(fails.length ? "\nFAILED:\n" + fails.join("\n") : "\nall good");
process.exit(fails.length ? 1 : 0);
