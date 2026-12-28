// The new-device warnings in the real page: two to three made-up people, real passkeys (virtual authenticator).
// Needs a fresh local server (empty database):  BASE=http://localhost:9531 node trust-check.mjs  (SHOTS=dir)
import puppeteer from "puppeteer-core";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
const BASE = process.env.BASE ?? "http://localhost:8787";
const SHOTS = process.env.SHOTS ?? join(import.meta.dirname, "..", "..", "review", "online", "shots5", "trust");
mkdirSync(SHOTS, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const fails = [];
const check = (ok, msg) => { if (!ok) fails.push(msg); console.log(ok ? "ok  " : "FAIL", msg); };
const until = async (fn, ms = 20000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await fn().catch(() => false)) return true; await sleep(300); } return false; };
const browser = await puppeteer.launch({ executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe", headless: true, protocolTimeout: 120000, args: ["--mute-audio", "--no-first-run"] });
const slow = { timeout: 90000 };
let shots = 0;
const shot = async (u, name) => { await sleep(500); await u.page.screenshot({ path: `${SHOTS}/${String(++shots).padStart(2, "0")}-${name}.png` }); };

async function open(u) {
  const page = (u.page = await u.ctx.newPage());
  page.setDefaultTimeout(60000);
  await page.setViewport({ width: 1280, height: 800 });
  await page.evaluateOnNewDocument(() => {
    if (!localStorage.getItem("lang")) localStorage.setItem("lang", "en");
    localStorage.setItem("greeted", "xmas" + new Date().toDateString());
    const fake = new EventTarget(); let h = null;
    Object.defineProperties(fake, { height: { get: () => h ?? innerHeight }, width: { get: () => innerWidth }, offsetTop: { get: () => 0 }, offsetLeft: { get: () => 0 }, scale: { get: () => 1 } });
    Object.defineProperty(window, "visualViewport", { get: () => fake });
    window.__keyboard = (up) => { h = up ? innerHeight - 336 : null; fake.dispatchEvent(new Event("resize")); fake.dispatchEvent(new Event("scroll")); };
  });
  page.on("pageerror", (e) => fails.push(u.name + " pageerror: " + e.message));
  const cdp = await page.createCDPSession();
  await cdp.send("WebAuthn.enable");
  await cdp.send("WebAuthn.addVirtualAuthenticator", { options: { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } });
  return u;
}
const user = async (name) => open({ name, ctx: await browser.createBrowserContext() });
const api = (u, m, p, b) => u.page.evaluate(async (m, p, b) => (await fetch(p, { method: m, headers: b ? { "content-type": "application/json" } : undefined, body: b ? JSON.stringify(b) : undefined })).json(), m, p, b);
const click = (u, sel, re) => u.page.evaluate((s, r) => { const el = [...document.querySelectorAll(s)].find((e) => new RegExp(r, "i").test((e.getAttribute("aria-label") ?? "") + " " + e.textContent.trim())); if (!el) throw new Error("no " + s + " " + r + " :: " + document.body.innerText.slice(0, 300)); el.click(); }, sel, re);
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
/** a second browser of the same account, confirmed by the first one */
async function addDevice(main, name) {
  const d = await user(name);
  await d.page.goto(BASE + "/#/signin", { waitUntil: "networkidle0", ...slow });
  await click(d, "button, a", "another device");
  const code = await d.page.waitForSelector(".code-in .bignumber").then((e) => e.evaluate((x) => x.textContent));
  const back = main.page.url();
  await main.page.goto(BASE + "/#/link/" + code, slow);
  await main.page.waitForFunction(() => [...document.querySelectorAll("button")].some((b) => /^\s*Connect/.test(b.textContent)));
  await click(main, "button", "^ *Connect");
  await d.page.waitForSelector(".dock"); await note(d);
  await main.page.goto(back, slow);
  return d;
}
const go = async (u, hash) => { await u.page.goto(BASE + "/" + hash, slow); await u.page.reload({ waitUntil: "networkidle0", ...slow }); await sleep(1200); };
const chat = async (u, conv) => { await go(u, "#/chats/" + conv); await u.page.waitForSelector(".composer textarea"); };
const trustText = (u) => u.page.$$eval(".trust", (e) => e.map((x) => x.innerText.replace(/\s+/g, " ")).join(" | "));
const safetySheet = (u) => u.page.$(".sheet-wrap .safety");
const asking = (u) => u.page.evaluate(() => [...document.querySelectorAll("dialog[open]")].some((d) => /Check before sending|Vor dem Senden/.test(d.getAttribute("aria-label") ?? d.textContent)));
const sheetClick = (u, re) => click(u, "dialog[open] button", re);
const count = (u, sel, text) => u.page.$$eval(sel, (e, t) => e.filter((x) => !t || x.textContent.trim() === t).length, text);
const bubbles = (u, text) => count(u, ".messages .msg .bubble", text);
const say = async (u, text) => { await u.page.type(".composer textarea", text); await sleep(200); await u.page.$eval(".composer .send", (b) => b.click()); };
async function menu(u, sel, entry) {
  await u.page.evaluate((s) => { const el = [...document.querySelectorAll(s)].at(-1).closest(".content"); el.firstElementChild.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 2, pointerType: "mouse" })); el.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true })); }, sel);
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
const sticker = async (u) => {
  await u.page.$eval(".attach .plus", (b) => b.click()); await sleep(400);
  await click(u, ".attach [role=menuitem]", "GIF"); await u.page.waitForSelector("dialog[open] button .sticker, dialog[open] button svg");
  await sleep(400);
  await u.page.evaluate(() => [...document.querySelectorAll("dialog[open] button")].find((b) => b.querySelector(".sticker")).click());
};
/** as after a comparison followed by a new device: what the page keeps about this person */
const holdAgain = async (u, friend) => {
  await u.page.evaluate((me, f) => { const k = "trust:" + me, b = JSON.parse(localStorage.getItem(k)); b[f] = { ...b[f], checked: true, held: true, fresh: [b[f].pubs.at(-1)] }; localStorage.setItem(k, JSON.stringify(b)); }, u.id, friend);
  await u.page.reload({ waitUntil: "networkidle0", ...slow }); await u.page.waitForSelector(".composer textarea"); await sleep(1500);
};
const dismissSheets = async (u) => { for (let i = 0; i < 3 && (await u.page.$("dialog[open]")); i++) { await u.page.keyboard.press("Escape"); await sleep(500); } };
const layout = (u) => u.page.evaluate(() => {
  const r = (e) => e.getBoundingClientRect(), hit = (a, b) => a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1;
  const lines = [...document.querySelectorAll(".trust")].map(r), c = document.querySelector(".composer"), head = document.querySelector(".thread-head"), dock = document.querySelector(".dock");
  const vh = visualViewport.height, out = [];
  if (document.documentElement.scrollWidth > innerWidth) out.push("wider than the screen");
  for (const l of lines) {
    if (c && hit(l, r(c))) out.push("line over composer");
    if (head && hit(l, r(head))) out.push("line over the chat head");
    if (dock && getComputedStyle(dock).visibility !== "hidden" && r(dock).height && hit(l, r(dock))) out.push("line under the dock");
    if (l.bottom > vh + 1 || l.top < -1) out.push("line off screen " + Math.round(l.top) + "-" + Math.round(l.bottom) + " of " + vh);
  }
  if (c && r(c).bottom > vh + 1) out.push("composer off screen");
  const m = document.querySelector(".messages");
  if (m && r(m).height < 60) out.push("messages only " + Math.round(r(m).height) + " px");
  const d = document.querySelector("dialog[open] .sheet");
  if (d) for (const b of d.querySelectorAll("button")) if (r(b).bottom > innerHeight + 1 && d.scrollHeight <= d.clientHeight) out.push("sheet button cut: " + b.textContent);
  return out.join("; ");
});

const run = async (name, fn) => { console.log("--- " + name); try { await fn(); } catch (e) { check(false, name + " stopped: " + e.message.slice(0, 300)); for (const [i, p] of (await browser.pages()).entries()) await p.screenshot({ path: `${SHOTS}/zz-stop-${name}-${i}.png` }).catch(() => {}); } };

const alice = await user("alice"), bob = await user("bob");
await register(alice, "alice", "dev-bootstrap-invite");
const invite = async (u, name) => { await register(u, name, (await api(alice, "POST", "/api/admin/invites", { note: name, approve: false })).code); await api(alice, "POST", "/api/friends/request", { username: name }); await api(u, "POST", "/api/friends/respond", { userId: alice.id, accept: true }); };
await invite(bob, "bob");
let bob2;

await run("case1", async () => {
  await chat(alice, bob.id); await say(alice, "before the update"); await sleep(1500);
  await alice.page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("trust:")).forEach((k) => localStorage.removeItem(k)));
  await go(alice, "#/chats"); check((await trustText(alice)) === "", "first visit after the update: no notice in the list");
  await chat(alice, bob.id); check((await trustText(alice)) === "" && !(await alice.page.$("dialog[open]")), "and none in the chat"); await shot(alice, "c1-first-visit");
});

await run("case2", async () => {
  bob2 = await addDevice(bob, "bob2");
  const live = await until(async () => /new device/.test(await trustText(alice)), 6000);
  console.log("note: line appears without a reload: " + live);
  await chat(alice, bob.id);
  check(await until(async () => /bob has a new device/i.test(await trustText(alice))), "the line is in the chat: " + (await trustText(alice)));
  await shot(alice, "c2-line");
  await (await alice.page.$(".trust button")).click(); check(await until(async () => !!(await safetySheet(alice))), "Compare opens the safety number"); await shot(alice, "c2-compare");
  await alice.page.keyboard.press("Escape"); await sleep(700);
  check(!(await safetySheet(alice)), "Escape closes it");
  const focus = await alice.page.evaluate(() => document.activeElement.tagName + " " + (document.activeElement.textContent.trim().slice(0, 30)));
  check(focus === "BUTTON Compare", "focus is back on Compare: " + focus);
  await click(alice, ".trust button", "Got it"); await sleep(400);
  check((await trustText(alice)) === "", "Got it takes the line away");
  await chat(alice, bob.id); check((await trustText(alice)) === "", "a reload keeps the answer");
  await bob2.page.close();
});

await run("case3", async () => {
  // compare in the page, as a person would
  await alice.page.$eval('.thread-head button[aria-label="Safety number"]', (b) => b.click()); await sleep(600);
  await sheetClick(alice, "numbers match"); await sleep(500);
  check(await alice.page.evaluate(() => /You have compared this number/.test(document.body.innerText)), "compared is shown"); await shot(alice, "c3-compared");
  await dismissSheets(alice);
  await chat(bob, alice.id); await say(bob, "react to me"); 
  await chat(alice, bob.id);
  await until(async () => (await bubbles(alice, "react to me")) === 1);
  const bob3 = await addDevice(bob, "bob3"); await bob3.page.close();
  await chat(bob, alice.id);
  await alice.page.bringToFront();
  await say(alice, "secret text");
  check(await until(async () => asking(alice)), "text: asks first"); await shot(alice, "c3-ask-text");
  await sleep(1500); check((await bubbles(bob, "secret text")) === 0, "nothing is sent while it asks");
  await sheetClick(alice, "Do not send"); await sleep(1500);
  check((await bubbles(alice, "secret text")) === 1, "Do not send keeps the typed text in the chat");
  check(await alice.page.evaluate(() => /Not sent/i.test(document.querySelector(".messages").innerHTML)), "marked as not sent");
  check((await bubbles(bob, "secret text")) === 0, "and it is not sent"); await shot(alice, "c3-not-sent");
  await chat(alice, bob.id); check((await bubbles(alice, "secret text")) === 1, "a reload keeps the text"); check((await bubbles(bob, "secret text")) === 0 && !(await asking(alice)), "no send or question by itself after the reload");
  await click(alice, ".messages button", "Try again");
  check(await until(async () => asking(alice)), "trying again asks again");
  await sheetClick(alice, "Send anyway");
  check(await until(async () => (await bubbles(bob, "secret text")) === 1), "Send anyway sends it");
  await sleep(2000); check((await bubbles(bob, "secret text")) === 1 && (await bubbles(alice, "secret text")) === 1, "exactly once");

  for (const [what, act, sel] of [["photo", photo, ".messages .media"], ["sticker", sticker, ".messages .msg .sticker"]]) {
    await holdAgain(alice, bob.id);
    const before = await count(bob, sel), mine = await count(alice, sel);
    await act(alice);
    check(await until(async () => asking(alice), 40000), what + ": asks first"); await shot(alice, "c3-ask-" + what);
    await sheetClick(alice, "Do not send"); await sleep(2500);
    check((await count(bob, sel)) === before, what + ": Do not send sends nothing");
    check((await count(alice, sel)) === mine + 1, what + ": stays to be sent again");
    await click(alice, ".messages button", "Try again");
    check(await until(async () => asking(alice), 40000), what + ": again asks");
    await sheetClick(alice, "Send anyway");
    check(await until(async () => (await count(bob, sel)) === before + 1, 40000), what + ": Send anyway sends it");
    await sleep(2500); check((await count(bob, sel)) === before + 1, what + ": exactly once");
  }

  const rx = ".messages .rx button";
  await holdAgain(alice, bob.id);
  const react = async () => menu(alice, ".messages .msg:not(.mine) .bubble", "heart|love");
  await react();
  check(await until(async () => asking(alice)), "reaction: asks first"); await shot(alice, "c3-ask-reaction");
  await sheetClick(alice, "Do not send"); await sleep(2500);
  check((await count(bob, rx)) === 0 && (await count(alice, rx)) === 0, "reaction: Do not send leaves none"); await shot(alice, "c3-reaction-refused");
  await react(); await until(async () => asking(alice)); await sheetClick(alice, "Send anyway");
  check(await until(async () => (await count(bob, rx)) === 1), "reaction: Send anyway sends it");
  await sleep(1500); check((await count(bob, rx)) === 1 && (await count(alice, rx)) === 1, "reaction: exactly once");

  await holdAgain(alice, bob.id);
  const gone = ".messages .bubble.gone", mineText = ".messages .msg.mine p.bubble";
  const del = () => menu(alice, mineText, "Delete for everyone");
  await del();
  check(await until(async () => asking(alice), 15000), "delete: asks first"); await shot(alice, "c3-ask-delete");
  await sheetClick(alice, "Do not send"); await sleep(2500);
  check((await bubbles(alice, "secret text")) === 1 && (await bubbles(bob, "secret text")) === 1, "delete: Do not send keeps the message");
  const toasts = await alice.page.evaluate(() => document.body.innerText);
  check(!/Are you connected/.test(toasts) && /Not sent[.]/.test(toasts), "delete: a refused delete says not sent, not that the connection is gone"); await shot(alice, "c3-delete-refused");
  await del(); await until(async () => asking(alice), 15000); await sheetClick(alice, "Send anyway");
  check(await until(async () => (await bubbles(bob, "secret text")) === 0), "delete: Send anyway deletes there");
  await sleep(1500); check((await count(bob, gone)) <= 1 && (await bubbles(alice, "secret text")) === 0, "delete: once, gone on both sides");
});

await run("case4", async () => {
  await go(alice, "#/chats"); 
  const alice2 = await addDevice(alice, "alice2");
  const live = await until(async () => /added to your account/.test(await alice.page.evaluate(() => document.body.innerText)), 6000);
  console.log("note: own notice without a reload: " + live);
  await go(alice, "#/chats");
  // the page that confirmed it knows it already; a third look must be a device that did not
  console.log("note: on the confirming device: " + (await trustText(alice)));
  await go(alice2, "#/chats"); check((await trustText(alice2)) === "", "the new device itself shows nothing");
  const alice3 = await addDevice(alice2, "alice3"); await alice3.page.close();
  await go(alice, "#/chats");
  check(await until(async () => /added to your account/.test(await trustText(alice))), "my other device shows the notice: " + (await trustText(alice)));
  await shot(alice, "c4-own-notice");
  await go(alice, "#/settings/devices"); await shot(alice, "c4-settings");
  const me = await api(alice, "GET", "/api/me");
  const fresh = await alice.page.evaluate((id) => JSON.parse(localStorage.getItem("trust:" + id))[id].fresh, alice.id);
  const bad = me.devices.find((d) => !d.revoked && fresh.includes(d.pub));
  const before = await alice.page.$$eval("button", (b) => b.filter((x) => /Remove|Sign out/.test(x.textContent)).length);
  check(!!bad && before > 0, "settings has a way to remove it");
  await alice.page.evaluate((label) => { const rows = [...document.querySelectorAll(".row-item")].filter((r) => r.textContent.includes(label) && [...r.querySelectorAll("button")].some((b) => /Remove/.test(b.textContent))); [...rows.at(-1).querySelectorAll("button")].find((b) => /Remove/.test(b.textContent)).click(); }, bad.label);
  await sleep(2000);
  await go(alice, "#/chats"); check(!/added to your account/.test(await trustText(alice)), "after removing it the notice is gone: " + (await trustText(alice)));
  await shot(alice, "c4-removed");
  await alice2.page.close();
});

await run("case5", async () => {
  await bob.page.close();
  const carol = await user("carol"); await invite(carol, "carol");
  await open(bob); await go(bob, "#/chats");
  const g = await api(alice, "POST", "/api/groups", { name: "Crew", members: [bob.id, carol.id] });
  await bob.page.close();
  await chat(alice, g.id); await say(alice, "hello crew"); await sleep(1500);
  check(!/carol/i.test(await trustText(alice)), "no notice for carol yet: " + (await trustText(alice)));
  const carol2 = await addDevice(carol, "carol2"); await carol2.page.close();
  await chat(alice, g.id);
  check(await until(async () => /carol has a new device/i.test(await trustText(alice))), "group: the line names the member: " + (await trustText(alice)));
  await shot(alice, "c5-group");
  await say(alice, "still works");
  check(await until(async () => (await bubbles(alice, "still works")) === 1 && !(await asking(alice))), "group: not compared, so no question");
  await chat(alice, g.id);
  alice.group = g.id; alice.carol = carol;
});

await run("case6", async () => {
  const carol = alice.carol, g = alice.group;
  for (const [lang, size] of [["de", "phone"], ["en", "phone"], ["de", "wide"], ["en", "wide"]]) {
    await alice.page.evaluate((l) => localStorage.setItem("lang", l), lang);
    await alice.page.setViewport(size === "phone" ? { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true } : { width: 1280, height: 800 });
    const tag = `c6-${size}-${lang}`, again = async () => holdAgain(alice, carol.id);
    await chat(alice, carol.id); await again();
    if (size === "phone") { await alice.page.focus(".composer textarea"); await alice.page.evaluate(() => window.__keyboard(true)); await sleep(700); }
    check((await layout(alice)) === "", tag + " line: " + (await layout(alice)));
    await shot(alice, tag + "-line");
    await alice.page.focus(".composer textarea");
    await say(alice, "hallo " + tag);
    check(await until(async () => asking(alice)), tag + ": asks");
    // on a phone the keyboard goes down when the question takes the focus
    await alice.page.evaluate(() => window.__keyboard(false)); await sleep(700);
    check((await layout(alice)).replace(/line [^;]*(; )?/g, "") === "", tag + " sheet: " + (await layout(alice)));
    const inside = await alice.page.evaluate(() => [!!document.activeElement?.closest("dialog[open]"), document.activeElement.tagName + " " + document.activeElement.className]);
    check(inside[0], tag + ": focus is in the question: " + inside[1]);
    await shot(alice, tag + "-ask");
    await click(alice, "dialog[open] button", "Compare|Vergleichen"); check(await until(async () => !!(await safetySheet(alice))), tag + ": Compare from the question"); await sleep(400);
    await shot(alice, tag + "-safety");
    await alice.page.keyboard.press("Escape"); await sleep(800);
    check(await until(async () => asking(alice)), tag + ": Escape returns to the question");
    await alice.page.keyboard.press("Escape"); await sleep(800);
    check(!(await asking(alice)) && !(await alice.page.$("dialog[open]")), tag + ": Escape closes the question (not sent)");
    const at = await alice.page.evaluate(() => document.activeElement?.tagName + " " + document.activeElement?.className);
    check(/TEXTAREA/.test(at), tag + ": focus back in the composer: " + at);
    // back while the question is open
    await say(alice, "zurueck " + tag); await until(async () => asking(alice));
    await alice.page.evaluate(() => history.back()); await sleep(1200);
    const after = await alice.page.evaluate(() => ({ hash: location.hash, dialog: !!document.querySelector("dialog[open]") }));
    check(!after.dialog, tag + ": Back closes the question: " + JSON.stringify(after));
    await shot(alice, tag + "-back");
    await dismissSheets(alice);
  }
});

await browser.close();
console.log(fails.length ? "\nFAILED:\n" + fails.join("\n") : "\nall good");
process.exit(fails.length ? 1 : 0);
