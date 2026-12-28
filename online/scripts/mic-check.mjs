// The iPhone app and its microphone, with a counted getUserMedia: never asked without a tap, asked once over
// party, pages and calls, renewed by the button, kept only with the switch, and handed over to Safari.
// Fresh local server state, BASE=http://localhost:9100. Pictures: review/online/shots12/.
import puppeteer from "puppeteer-core";
import { mkdirSync } from "node:fs";

const BASE = process.env.BASE ?? "http://localhost:9100";
const OUT = (await import("node:url")).fileURLToPath(new URL("../../review/online/shots12/", import.meta.url));
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await puppeteer.launch({
  executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe", headless: true,
  args: ["--mute-audio", "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", "--no-first-run", "--disable-background-timer-throttling", "--disable-renderer-backgrounding", "--disable-backgrounding-occluded-windows"],
});
let failed = 0;
const check = (ok, msg) => { if (!ok) failed++; console.log((ok ? "ok   " : "FAIL ") + msg); };
const until = async (fn, ms = 20000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await fn().catch(() => false)) return true; await sleep(200); } return false; };
const errors = [];
const PHONE = { width: 390, height: 844, deviceScaleFactor: 2 };
const APP_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148";
const SAFARI_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1";

function probes(lang) {
  if (!localStorage.getItem("lang")) localStorage.setItem("lang", lang);
  // counted requests, and every microphone track there ever was (copies too)
  window.__asked = []; window.__mics = [];
  const real = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
  navigator.mediaDevices.getUserMedia = async (c) => {
    window.__asked.push(c.audio ? "mic" : "cam");
    const s = await real(c);
    window.__mics.push(...s.getAudioTracks());
    return s;
  };
  const clone = MediaStreamTrack.prototype.clone;
  MediaStreamTrack.prototype.clone = function () { const t = clone.call(this); if (t.kind === "audio") window.__mics.push(t); return t; };
  window.__vis = "visible";
  Object.defineProperty(document, "visibilityState", { get: () => window.__vis });
}

async function device(name, { ua, standalone } = {}) {
  const ctx = await browser.createBrowserContext();
  await ctx.overridePermissions(BASE, ["camera", "microphone", "clipboard-read", "clipboard-write", "clipboard-sanitized-write"]);
  const page = await ctx.newPage();
  await page.setViewport(PHONE);
  if (ua) await page.setUserAgent(ua);
  if (standalone) await page.evaluateOnNewDocument(() => Object.defineProperty(navigator, "standalone", { get: () => true }));
  await page.evaluateOnNewDocument(probes, "de");
  page.on("pageerror", (e) => errors.push(name + ": " + e.message));
  const cdp = await page.createCDPSession();
  await cdp.send("WebAuthn.enable");
  const { authenticatorId } = await cdp.send("WebAuthn.addVirtualAuthenticator", { options: { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } });
  return { ctx, page, cdp, authenticatorId };
}
const closeSheets = (p) => p.page.waitForSelector("dialog[open] .sheet", { timeout: 3000 }).then(() => p.page.keyboard.press("Escape")).catch(() => {});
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
  await p.page.waitForSelector(".dock", { timeout: 20000 });
  await closeSheets(p);
}
const api = (p, method, path, body) => p.page.evaluate(async (m, u, b) => (await fetch(u, { method: m, headers: b ? { "content-type": "application/json" } : undefined, body: b ? JSON.stringify(b) : undefined })).json(), method, path, body);
/** a real click on the first visible control that matches */
async function press(p, selector, re = ".") {
  const found = await until(async () => {
    const h = await p.page.evaluateHandle((s, r) => [...document.querySelectorAll(s)].find((e) => !e.disabled && e.getClientRects().length && new RegExp(r, "i").test((e.textContent + " " + (e.getAttribute("aria-label") ?? "")).trim())) ?? null, selector, re);
    const el = h.asElement();
    if (!el) return false;
    await el.click();
    return true;
  }, 10000);
  if (!found) throw new Error(`no control ${selector} ${re}: ${(await p.page.evaluate(() => document.body.innerText)).slice(0, 300).replaceAll("\n", " | ")}`);
}
const has = (p, sel) => p.page.$(sel).then(Boolean);
const text = (p) => p.page.evaluate(() => document.body.innerText);
const asked = (p, kind = "mic") => p.page.evaluate((k) => window.__asked.filter((x) => x === k).length, kind);
const live = (p) => p.page.evaluate(() => window.__mics.filter((t) => t.readyState === "live").map((t) => t.enabled));
const hash = (p) => p.page.evaluate(() => location.hash);
const shot = async (p, name) => { await sleep(500); await p.page.screenshot({ path: OUT + name + ".png" }); };
/** what the iPhone does to the microphone, on every track that is still open */
const system = (p, what) => p.page.evaluate((what) => {
  for (const t of window.__mics.filter((t) => t.readyState === "live")) {
    if (what === "mute") { Object.defineProperty(t, "muted", { get: () => true, configurable: true }); t.dispatchEvent(new Event("mute")); }
    else { Object.defineProperty(t, "readyState", { get: () => "ended", configurable: true }); t.dispatchEvent(new Event("ended")); }
  }
}, what);
const visibility = (p, v) => p.page.evaluate((v) => { window.__vis = v; document.dispatchEvent(new Event("visibilitychange")); }, v);

const alice = await device("alice", { ua: APP_UA, standalone: true }), bob = await device("bob");
await register(alice, "alice", "dev-bootstrap-invite", "Alice");
const invite = await api(alice, "POST", "/api/admin/invites", { uses: 1, approve: false });
await register(bob, "bobby", invite.code, "Bobby");
for (const p of [alice, bob]) p.id = (await api(p, "GET", "/api/me")).user.id;
await api(bob, "POST", "/api/friends/request", { username: "alice" });
await api(alice, "POST", "/api/friends/respond", { userId: bob.id, accept: true });
for (const p of [alice, bob]) await p.page.reload({ waitUntil: "networkidle0" });

const startParty = async () => {
  await press(alice, ".dock a", "Party");
  await alice.page.waitForSelector("main .btn.primary.big", { timeout: 15000 });
  // the view remembers who was at the table: only an empty one is filled first
  if (await alice.page.$eval("main .btn.primary.big", (e) => e.disabled)) {
    await press(alice, "button.seat-in");
    await alice.page.waitForSelector("dialog[open]");
    await press(alice, "dialog[open] button, dialog[open] label", "Bobby");
    await press(alice, "dialog[open] .btn.primary.big");
  }
  await press(alice, "main .btn.primary.big", "Party starten");
  await alice.page.waitForSelector(".party-bar .ctl.end", { timeout: 20000 });
};

check((await asked(alice)) === 0, "nothing is asked before a tap");
await startParty();
check((await asked(alice)) === 1, "starting a party asks once");
await press(bob, ".dock a", "Party");
await press(bob, "main .btn", "^Beitreten");
await bob.page.waitForSelector(".party-bar .ctl.end", { timeout: 20000 });
await press(alice, ".party-bar .ctl", "Kamera");
check(await until(async () => (await asked(alice, "cam")) === 1) && (await asked(alice)) === 1, "the camera asks for the camera only");
await shot(alice, "party-app-390");

const frozen = await hash(alice);
await press(alice, ".dock a", "Chats"); await press(alice, ".seg a", "Freunde");
check(await until(async () => /Freunde/.test(await alice.page.$eval("main h1", (e) => e.textContent))) && (await hash(alice)) === frozen, "the dock changes the page, the address stands still");
await press(alice, ".dock a", "Chats");
await press(alice, "a.row-item", "Bobby");
check(await until(() => has(alice, ".composer textarea")) && (await hash(alice)) === frozen, "into a chat, same address");
await press(alice, "a.back");
check(await until(async () => !(await has(alice, ".composer textarea"))) && (await hash(alice)) === frozen, "and back");
await press(alice, ".dock a", "Ich");
await press(alice, "a.row-item[href='#/settings/calls']");
check(await until(() => has(alice, ".miclog")) && (await hash(alice)) === frozen, "into the settings");
await press(alice, ".miclog summary");
await shot(alice, "settings-log-390");
await alice.page.$eval(".miclog", (e) => e.scrollIntoView({ block: "center" }));
await shot(alice, "log-390");

// a call during the party, and back into it: the live microphone is copied
await press(bob, ".dock a", "Chats");
await press(bob, "a.row-item", "Bobby|Alice");
await press(bob, ".thread-head .icon-btn", "Sprachanruf");
await press(alice, "dialog.call .ctl.go");
check(await until(async () => /00:0[1-9]/.test(await alice.page.$eval("dialog.call .call-head p", (e) => e.textContent))), "the call connects");
check((await asked(alice)) === 1, "answering during a party asks nothing");
await shot(alice, "call-app-390");
await press(alice, "dialog.call .ctl.end");
await sleep(2000);
check((await asked(alice)) === 1 && (await live(alice)).length === 1, "back in the party with the same microphone, the copy is closed");

// the system takes the microphone
await press(alice, ".dock a", "Party");
await system(alice, "mute");
await sleep(2000);
check(!(await has(alice, ".mic-again")), "it first waits for the system to give it back");
check(await until(() => has(alice, ".mic-again"), 8000) && (await asked(alice)) === 1, "then a button, and still nothing was asked");
await shot(alice, "mic-again-party-390");
await press(alice, ".dock a", "Start");
check(await until(() => has(alice, ".live-bar .mic-again")), "the bar above the dock has the button too");
await shot(alice, "mic-again-bar-390");
await alice.page.evaluate(() => { const b = document.querySelector(".mic-again"); b.click(); b.click(); });
check(await until(async () => !(await has(alice, ".mic-again"))) && (await asked(alice)) === 2, "the button renews it: one tap, two clicks, one request");
await system(alice, "end");
check(await until(() => has(alice, ".mic-again"), 8000) && (await asked(alice)) === 2, "an ended track: button, no request");
await visibility(alice, "hidden");
await sleep(500);
await visibility(alice, "visible");
await sleep(5000);
check((await asked(alice)) === 2, "leaving and returning asks nothing");
await press(alice, ".mic-again");
check(await until(async () => !(await has(alice, ".mic-again"))) && (await asked(alice)) === 3, "and the tap renews");

const before = await hash(alice);
await press(alice, ".live-btn.end");
check(await until(async () => (await hash(alice)) === "#/home") && (await live(alice)).length === 0, `microphone closed: the address is written once (${before} to ${await hash(alice)})`);

// the switch
await press(alice, ".dock a", "Ich");
await press(alice, "a.row-item[href='#/settings/calls']");
await alice.page.waitForSelector(".miclog");
const toggle = () => alice.page.evaluate(() => [...document.querySelectorAll("label.toggle")].find((l) => l.textContent.includes("Mikrofon bereithalten")));
check(await alice.page.evaluate(() => { const l = [...document.querySelectorAll("label.toggle")].find((e) => e.textContent.includes("Mikrofon bereithalten")); return !!l && !l.querySelector("input").checked; }), "the switch is there and off");
await press(alice, "label.toggle", "Mikrofon bereithalten");
await alice.page.evaluate(() => [...document.querySelectorAll("label.toggle")].find((e) => e.textContent.includes("Mikrofon bereithalten")).scrollIntoView({ block: "center" }));
await shot(alice, "switch-390");
await startParty();
const n = await asked(alice);
await press(alice, ".party-bar .ctl.end");
await sleep(1500);
check(JSON.stringify(await live(alice)) === "[false]", "after the party exactly one track stays, switched off");
await startParty();
check((await asked(alice)) === n, "the next party does not ask");
await press(alice, ".party-bar .ctl.end");
await sleep(1500);
await visibility(alice, "hidden");
await sleep(300);
check((await live(alice)).length === 0, "in the background it is released");
await visibility(alice, "visible");

// Safari takes over
await startParty();
await bob.page.evaluate(() => { location.hash = "#/party"; }); // Bob sits in a chat, where there is no dock
if (await has(bob, ".party-bar .ctl.end")) { await press(bob, ".party-bar .ctl.end"); await sleep(2500); } // still at the first table
await press(bob, "main .btn", "^Beitreten");
await bob.page.waitForSelector(".party-bar .ctl.end", { timeout: 20000 });
const link = await alice.page.$eval(".safari-move a", (a) => a.getAttribute("href"));
check(/^x-safari-http.*\/#\/party\/[\w-]+$/.test(link), "the button opens this party in Safari: " + link);
await alice.page.$eval(".safari-move", (e) => e.scrollIntoView({ block: "center" }));
await shot(alice, "safari-button-390");
const safari = await device("safari", { ua: SAFARI_UA });
const creds = await alice.cdp.send("WebAuthn.getCredentials", { authenticatorId: alice.authenticatorId });
for (const c of creds.credentials) await safari.cdp.send("WebAuthn.addCredential", { authenticatorId: safari.authenticatorId, credential: c });
// what a tap on the link does in the app, without leaving the test
await alice.page.$eval(".safari-move a", (a) => { a.addEventListener("click", (e) => e.preventDefault(), { once: true }); a.click(); });
await safari.page.goto(link.replace(/^x-safari-/, ""), { waitUntil: "networkidle0" });
await press(safari, ".auth-card button.primary, button.primary", "Passkey");
await until(async () => /Neues Gerät bestätigen/.test(await text(safari)));
const waiting = (await api(alice, "GET", "/api/me")).devices?.find((d) => d.approved === 0) ?? (await api(alice, "GET", "/api/devices")).devices?.find((d) => d.approved === 0);
check(!!waiting && (await has(alice, ".party-bar .ctl.end")), "Safari signs in; meanwhile the app keeps its seat");
await api(alice, "POST", "/api/devices/approve", { id: waiting?.id });
check(await until(async () => has(safari, ".dock"), 30000), "approved");
await closeSheets(safari);
check(await until(async () => /Tippe auf Beitreten/.test(await text(safari))), "the wish survived the sign-in: the party is offered");
await shot(safari, "safari-join-390");
await press(safari, "main .btn", "^Beitreten");
await safari.page.waitForSelector(".party-bar .ctl.end", { timeout: 20000 });
check(await until(async () => !(await has(alice, ".party-bar"))), "the app lets go once Safari has joined");
await sleep(2000);
check((await has(safari, ".party-bar")) && (await has(bob, ".party-bar")) && /2 von|2 /.test(await bob.page.$eval(".lead-line", (e) => e.textContent)), "both seats are still taken");
check(await safari.page.$eval(".safari-allow", (e) => /Website-Einstellungen/.test(e.textContent)), "Safari says how to allow the microphone for good");
await safari.page.$eval(".safari-allow", (e) => e.scrollIntoView({ block: "center" }));
await shot(safari, "safari-allow-390");

check(await alice.page.evaluate(() => (JSON.parse(sessionStorage.getItem("mic.log") ?? "[]")).some((l) => /asked with/.test(l.what))), "the log records the requests");
check(!errors.length, "no page errors " + errors.join(" / "));
await browser.close();
process.exit(failed ? 1 : 0);
