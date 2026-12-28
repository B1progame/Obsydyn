// History between the website and the PC app's crate (crates/obsydyn-online), both directions, in a real page
// against the real program. Needs a fresh local server and the built example:
//   cargo build -p obsydyn-online --example history
//   BASE=http://localhost:9281 PC=<…/target/debug/examples/history.exe> node history-pc-check.mjs
import puppeteer from "puppeteer-core";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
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


const pcDir = mkdtempSync(join(tmpdir(), "obsydyn-pc-"));
const child = spawn(process.env.PC, [BASE, pcDir], { stdio: ["pipe", "pipe", "inherit"] });
const answers = [], waiting = [];
createInterface({ input: child.stdout }).on("line", (l) => (waiting.length ? waiting.shift()(JSON.parse(l)) : answers.push(JSON.parse(l))));
const pc = (op, more = {}) => new Promise((res) => { if (answers.length) return res(answers.shift()); waiting.push(res); child.stdin.write(JSON.stringify({ op, ...more }) + "\n"); });
const stepUntil = async (fn, ms = 40000) => { const end = Date.now() + ms; let r; do { r = await pc("step"); if (r.error) console.log("pc:", r.error); else if (fn(r.view, r)) return r; await sleep(700); } while (Date.now() < end); return null; };
const words = (list) => (list ?? []).filter((m) => (m.text ?? "").includes("GEHEIM")).map((m) => m.text.slice(0, 22));

try {
  const alice = await user("alice"); await register(alice, "alice", "dev-bootstrap-invite");
  const bob = await user("bob");
  await register(bob, "bob", (await api(alice, "POST", "/api/admin/invites", { approve: false })).code);
  await api(bob, "POST", "/api/friends/request", { username: "alice" });
  await api(alice, "POST", "/api/friends/respond", { userId: bob.id, accept: true });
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
  for (let i = 1; i <= 30; i++) await say(alice, `GEHEIM lang ${String(i).padStart(2, "0")} ` + "abc def ".repeat(130));
  await chat(alice, group); await chat(bob, group);
  await say(alice, "GEHEIM Gruppe 1"); await say(bob, "GEHEIM Gruppe 2");
  await sleep(1500);
  await go(alice, "#/home");

  // ---- the PC is new and asks ------------------------------------------------
  const link = await pc("link");
  await alice.page.goto(link.url, slow);
  await click(alice, "button", "^ *Connect");
  const linked = await until(async () => (await pc("poll")).linked);
  check(linked, "the PC is linked by the website");
  const first = await stepUntil((v) => v.offer, 20000);
  check(!!first, "the new PC offers to get the history");
  await pc("ask");
  const own = await stepUntil((v) => v.own?.state === "open");
  check(!!own, "PC: the request waits with a code");
  await go(alice, "#/home");
  check(await until(async () => asked(alice)), "website: asked whether the PC gets it");
  check((await sheetCode(alice)).replace(/\s/g, "") === own.view.own.code.replace(/\s/g, ""), "the same code on both: " + own.view.own.code);
  await sleep(1200);
  await click(alice, "dialog[open] button", "Send history");
  check(await until(async () => (await api(alice, "GET", "/api/history")).asks[0]?.state === "sent", 40000), "website: sent in pieces");
  const got = await stepUntil((v) => v.got != null);
  check(!!got && got.view.got >= 39, "PC: picked up " + got?.view.got + " messages");
  check((await api(alice, "GET", "/api/history")).asks.length === 0, "nothing of it stays on the server");
  const one = await pc("chat", { conv: bob.id });
  const w = words(one.kept);
  check(w.filter((t) => t.includes("eins")).length === 6 && w.filter((t) => t.includes("lang")).length === 30, "PC keeps them all, in order: " + w.length);
  check(one.kept.some((m) => m.gone) && !w.some((t) => t.includes("weg fuer")), "what was deleted stays deleted");
  check(Object.values(one.kept.find((m) => (m.text ?? "").includes("eins 2"))?.rx ?? {}).length === 1, "the reaction is there");
  check(one.kept.map((m) => m.at).every((t, i, a) => !i || a[i - 1] <= t) && new Set(one.kept.map((m) => m.id)).size === one.kept.length, "sorted, nothing twice");
  check(words((await pc("chat", { conv: group })).kept).length === 2, "PC: the group came too");
  check(!readFileSync(join(pcDir, "history.kept")).includes("GEHEIM"), "the file on the PC is sealed");
  // later: what arrives now is on the server, what was brought over stays
  await chat(alice, bob.id); await say(alice, "GEHEIM danach");
  await pc("send", { to: bob.id, text: "GEHEIM vom PC" });
  await sleep(1500);
  const after = await pc("chat", { conv: bob.id });
  check(after.server.filter((t) => (t ?? "").includes("GEHEIM")).length === 2 && words(after.kept).length === w.length, "a full load from the server does not drop the kept ones");

  // ---- a new browser asks, only the PC answers --------------------------------
  const web2 = await addDevice(alice, "web2");
  await until(async () => asked(alice));
  await click(alice, "dialog[open] button", "Not now");
  await alice.page.close();
  await web2.page.close();
  await open(web2); await go(web2, "#/home");
  await click(web2, ".history button", "Get history from your other device");
  check(await has(web2, "waiting for your other device"), "website: the request waits");
  const webCode = (await code(web2)).replace(/\s/g, "");
  const q = await stepUntil((v) => v.question);
  check(!!q && q.view.question.code.replace(/\s/g, "") === webCode, "PC: asked, with the same code " + webCode);
  await web2.page.close();
  await pc("answer", { id: q.view.question.id, code: "000000000000", yes: true });
  check((await pc("step")).view.question != null, "a yes with another code does nothing");
  await pc("answer", { id: q.view.question.id, code: q.view.question.code, yes: true });
  const sent = await pc("step");
  check(!sent.error && sent.progress.some((p) => p.startsWith("send ")), "PC: sent " + sent.progress.at(-1));
  const grep = (dir) => readdirSync(dir).some((f) => { const p = join(dir, f); return statSync(p).isDirectory() ? grep(p) : readFileSync(p).includes("GEHEIM"); });
  if (process.env.STATE) check(!grep(process.env.STATE), "no plain text in the server's files");
  await open(web2); await go(web2, "#/home");
  check(await has(web2, "messages are now on this device", 40000), "website: picked up");
  await click(web2, ".history button", "^ *Done");
  await chat(web2, bob.id);
  const there = await lines(web2);
  const n = (re) => there.filter((l) => re.test(l)).length;
  check(n(/GEHEIM eins/) === 6 && n(/GEHEIM lang/) === 30 && n(/danach/) === 1 && n(/vom PC/) === 1, "website: everything the PC had is there, once: " + there.length);
  check(n(/weg fuer/) === 0, "website: deleted stays deleted");
  await chat(web2, group);
  check((await lines(web2)).filter((l) => l.includes("GEHEIM Gruppe")).length === 2, "website: the group too");

  // ---- no from the PC ---------------------------------------------------------
  await open(alice); await go(alice, "#/home");
  const web3 = await addDevice(alice, "web3");
  await until(async () => asked(alice));
  await click(alice, "dialog[open] button", "Not now");
  await alice.page.close();
  await go(web3, "#/home");
  await click(web3, ".history button", "Get history from your other device");
  const q3 = await stepUntil((v) => v.question);
  await pc("answer", { id: q3.view.question.id, code: q3.view.question.code, yes: false });
  check((await pc("step")).view.question == null, "PC: not asked again after no");
  await go(web3, "#/home");
  check(await has(web3, "declined"), "website: says it was declined");
} catch (e) {
  fails.push(e.message);
  console.log(e);
}
child.kill();
await browser.close();
console.log(fails.length ? "\n" + fails.map((f) => "FAIL " + f).join("\n") : "\nall good");
process.exit(fails.length ? 1 : 0);
