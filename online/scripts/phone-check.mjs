// Phone behaviour in real browsers: rings are told to the server, a paused microphone is shown to both sides,
// and a party survives a dropped or silently dead connection and a reload. Fresh server state, BASE=…
import puppeteer from "puppeteer-core";

const BASE = process.env.BASE ?? "http://localhost:8795";
const only = (process.env.ONLY ?? "").split(",").filter(Boolean);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await puppeteer.launch({
  executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe",
  headless: true,
  args: ["--mute-audio", "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", "--no-first-run", "--disable-background-timer-throttling", "--disable-renderer-backgrounding", "--disable-backgrounding-occluded-windows"],
});
let failed = 0, passed = 0;
const check = (ok, msg) => { ok ? passed++ : failed++; console.log((ok ? "ok   " : "FAIL ") + msg); };
const until = async (fn, ms = 15000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await fn().catch(() => false)) return true; await sleep(250); } return false; };

/** runs in every page: keeps hold of the connections, and lets a test swap devices for its own */
function probes() {
  if (!localStorage.getItem("lang")) localStorage.setItem("lang", "de");
  window.__pcs = [];
  const Real = window.RTCPeerConnection;
  window.RTCPeerConnection = class extends Real {
    constructor(c) { super(c); window.__pcs.push(this); }
    setRemoteDescription(d) {
      if (window.__noRoute && d?.sdp) d = { type: d.type, sdp: d.sdp.replace(/a=candidate:[^\r\n]*\r\n/g, "") };
      return super.setRemoteDescription(d);
    }
    addIceCandidate(c) { return window.__noRoute ? Promise.resolve() : super.addIceCandidate(c); }
  };
  // a moving picture stands in for the screen
  navigator.mediaDevices.getDisplayMedia = async () => {
    const c = document.createElement("canvas");
    c.width = 640; c.height = 360;
    const x = c.getContext("2d");
    let n = 0;
    const id = setInterval(() => { x.fillStyle = `hsl(${(n += 17) % 360} 60% 40%)`; x.fillRect(0, 0, 640, 360); }, 60);
    const s = c.captureStream(20);
    const track = s.getVideoTracks()[0], stop = track.stop.bind(track);
    track.stop = () => { clearInterval(id); stop(); };
    return s;
  };
  const real = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
  navigator.mediaDevices.getUserMedia = async (c) => {
    if (window.__micDenied) throw new DOMException("denied", "NotAllowedError");
    if (window.__noCamera && c.video) throw new DOMException("none", "NotFoundError");
    return real(c);
  };
}

const errors = [];
async function tab(ctx, name) {
  const page = await ctx.newPage();
  await page.setViewport({ width: 1100, height: 760 });
  await page.evaluateOnNewDocument(probes);
  page.on("pageerror", (e) => errors.push(name + ": " + e.message));
  return page;
}
async function person(name) {
  const ctx = await browser.createBrowserContext();
  await ctx.overridePermissions(BASE, ["camera", "microphone"]);
  const page = await tab(ctx, name);
  const cdp = await page.createCDPSession();
  await cdp.send("WebAuthn.enable");
  await cdp.send("WebAuthn.addVirtualAuthenticator", { options: { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } });
  return { ctx, page, name };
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
const api = (page, method, path, body) => page.evaluate(async (m, p, b) => (await fetch(p, { method: m, headers: b ? { "content-type": "application/json" } : undefined, body: b ? JSON.stringify(b) : undefined })).json(), method, path, body);

const text = (page) => page.evaluate(() => document.body.innerText);
const says = (page, re, ms) => until(async () => re.test(await text(page)), ms);
/** a real mouse click on the control with this text or label */
async function press(page, selector, re = ".") {
  const found = await until(async () => {
    const handle = await page.evaluateHandle((s, r) => [...document.querySelectorAll(s)].find((e) => !e.disabled && e.getClientRects().length && new RegExp(r, "i").test((e.textContent + " " + (e.getAttribute("aria-label") ?? "")).trim())) ?? null, selector, re);
    const el = handle.asElement();
    if (!el) return false;
    await el.click();
    return true;
  }, 8000);
  if (!found) throw new Error(`no control ${selector} ${re}: ${(await text(page)).slice(0, 200).replaceAll("\n", " | ")}`);
}

/** bytes, sound energy and pictures that arrived on all open connections of a page */
const received = (page) => page.evaluate(async () => {
  const sum = { audio: 0, energy: 0, frames: 0, connections: 0, ufrag: "", sdp: 0 };
  for (const pc of window.__pcs) {
    if (pc.signalingState === "closed") continue;
    if (pc.connectionState === "connected") sum.connections++;
    sum.ufrag += /a=ice-ufrag:(\S+)/.exec(pc.remoteDescription?.sdp ?? "")?.[1] ?? "";
    sum.sdp = Math.max(sum.sdp, pc.localDescription?.sdp.length ?? 0);
    (await pc.getStats()).forEach((r) => {
      if (r.type !== "inbound-rtp") return;
      if (r.kind === "audio") { sum.audio += r.bytesReceived; sum.energy += r.totalAudioEnergy ?? 0; }
      else sum.frames += r.framesDecoded ?? 0;
    });
  }
  return sum;
});
const flowing = async (page, ms = 1800) => {
  const a = await received(page);
  await sleep(ms);
  const b = await received(page);
  return { audio: b.audio - a.audio, energy: b.energy - a.energy, frames: b.frames - a.frames, connections: b.connections, ufrag: b.ufrag, sdp: b.sdp };
};
/** sound arrives and something on the page is really playing it */
const hears = async (page, streams = 1) => until(async () => {
  const f = await flowing(page, 1500);
  const playing = await page.evaluate(() => [...document.querySelectorAll("audio")].filter((a) => !a.paused && !a.muted && a.srcObject?.getAudioTracks().some((t) => t.readyState === "live")).length);
  return f.audio > 1500 && f.energy > 0 && playing >= streams;
}, 25000);
const sees = (page) => until(async () => (await flowing(page, 1500)).frames > 5, 20000);
const blind = (page) => until(async () => (await flowing(page, 1200)).frames === 0, 15000);
const idle = (page, ms = 8000) => until(async () => !(await page.$("dialog.call")), ms);
const ringing = (page) => page.evaluate(() => document.documentElement.dataset.ring ?? "");

const openChat = async (p, friend) => {
  await p.page.evaluate((id) => (location.hash = "#/chats/" + id), friend.id);
  await p.page.waitForSelector(".thread-head .icon-btn:not(.back)");
  await sleep(200);
};
const callFrom = (page, video = false) => press(page, ".thread-head .icon-btn", video ? "Videoanruf" : "Sprachanruf");
const answer = (page) => press(page, "dialog.call .ctl.go");
const decline = (page) => press(page, "dialog.call .ctl.end", "Ablehnen");
const hangup = async (page) => { await press(page, "dialog.call .ctl.end", "Auflegen"); };

// ---- three accounts, all friends ----
const alice = await person("alice"), bob = await person("bob"), carol = await person("carol");
await register(alice, "alice", "dev-bootstrap-invite", "Alice");
const invite = await api(alice.page, "POST", "/api/admin/invites", { uses: 2, approve: false });
await register(bob, "bobby", invite.code, "Bobby");
await register(carol, "carol", invite.code, "Carol");
for (const p of [alice, bob, carol]) p.id = (await api(p.page, "GET", "/api/me")).user.id;
for (const [from, to] of [[alice, bob], [alice, carol], [bob, carol]]) {
  await api(from.page, "POST", "/api/friends/request", { username: to === bob ? "bobby" : "carol" });
  await api(to.page, "POST", "/api/friends/respond", { userId: from.id, accept: true });
}
for (const p of [alice, bob, carol]) await p.page.reload({ waitUntil: "networkidle0" });
const everybodyIdle = async () => {
  for (const p of [alice, bob, carol]) {
    if (await p.page.$("dialog.call")) await press(p.page, "dialog.call .ctl.end").catch(() => {});
    await idle(p.page);
  }
};
const part = async (name, job) => {
  if (only.length && !only.includes(name)) return;
  console.log("-- " + name);
  try { await job(); }
  catch (e) { check(false, name + ": " + e.message); }
  await everybodyIdle();
};

// keeps hold of sockets and microphones, so a test can break them the way a phone does
for (const p of [alice, bob, carol]) await p.page.evaluateOnNewDocument(() => {
  window.__ws = [];
  const Real = window.WebSocket;
  window.WebSocket = class extends Real { constructor(u) { super(u); window.__ws.push(this); } };
  window.__mics = [];
  const get = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
  navigator.mediaDevices.getUserMedia = async (c) => { const s = await get(c); window.__mics.push(s); return s; };
});
for (const p of [alice, bob, carol]) await p.page.reload({ waitUntil: "networkidle0" });
const mic = (page, type) => page.evaluate((t) => window.__mics.at(-1).getAudioTracks()[0].dispatchEvent(new Event(t)), type);

await part("rings", async () => {
  const rings = [];
  const watch = (r) => { if (r.url().endsWith("/api/signal")) { const b = JSON.parse(r.postData() ?? "{}"); if (b.ring) rings.push(b.ring); } };
  alice.page.on("request", watch);
  await openChat(alice, bob);
  await callFrom(alice.page);
  await until(async () => (await ringing(bob.page)) === "in");
  await hangup(alice.page);
  await sleep(600);
  check(rings[0] === "start" && rings.at(-1) === "end", "an unanswered call rings, then counts as missed: " + rings.join(","));
  rings.length = 0;
  await openChat(bob, alice);
  await callFrom(alice.page);
  await answer(bob.page);
  await hears(alice.page);
  await hangup(alice.page);
  await sleep(600);
  check(rings.includes("start") && !rings.includes("end"), "an answered call is not a missed one: " + rings.join(","));
  alice.page.off("request", watch);
});

await part("pause", async () => {
  await openChat(alice, bob);
  await openChat(bob, alice);
  await callFrom(alice.page);
  await answer(bob.page);
  await hears(alice.page);
  await mic(bob.page, "mute");
  check(await says(bob.page, /Mikrofon vom System pausiert/, 5000), "call: a microphone taken by the system is said to its owner");
  check(await says(alice.page, /Bobby: Mikrofon pausiert/, 8000), "call: and to the other side");
  await mic(bob.page, "unmute");
  check(await until(async () => !/pausiert/.test(await text(alice.page)) && !/pausiert/.test(await text(bob.page))), "call: both notices go when it is back");
  await hangup(alice.page);
});

const toParty = (p) => p.page.evaluate(() => (location.hash = "#/party"));
await part("party", async () => {
  for (const p of [alice, bob]) await toParty(p);
  await press(alice.page, ".seat.free button");
  await press(alice.page, "dialog .picker button", "Bobby");
  await press(alice.page, "dialog .btn", "An den Tisch setzen");
  await press(alice.page, "main .btn", "^Party starten");
  await press(bob.page, "main .btn", "^Beitreten");
  check(await hears(alice.page) && await hears(bob.page), "party: both hear each other");

  await mic(bob.page, "mute");
  check(await says(alice.page, /Mikro pausiert/, 8000), "party: the others see a paused microphone");
  await mic(bob.page, "unmute");
  check(await until(async () => !/pausiert/.test(await text(alice.page))), "party: and that it is back");

  // the line drops (a phone switching networks or waking up)
  const before = await bob.page.evaluate(() => window.__ws.length);
  await bob.page.evaluate(() => window.__ws.at(-1).close(4000));
  await sleep(1000);
  check(/2 von 5/.test(await text(alice.page)), "a dropped connection keeps the seat for a moment");
  check(await until(async () => bob.page.evaluate((n) => window.__ws.length > n && window.__ws.at(-1).readyState === 1, before)), "and reconnects");
  check(await hears(alice.page) && await hears(bob.page), "and both still hear each other");

  // the line is dead without saying so
  const count = await bob.page.evaluate(() => { window.__ws.at(-1).send = () => {}; return window.__ws.length; });
  check(await until(async () => bob.page.evaluate((n) => window.__ws.length > n, count), 30000), "a silently dead line is noticed and replaced");
  check(await hears(alice.page) && await hears(bob.page), "and the party goes on");

  await bob.page.reload({ waitUntil: "networkidle0" });
  await toParty(bob);
  check(await says(alice.page, /1 von 5/, 8000), "a reload frees the seat at once");
  await press(bob.page, "main .btn", "^Beitreten");
  check(await hears(alice.page) && await hears(bob.page), "after joining again both hear each other");

  const second = await tab(alice.ctx, "alice-2");
  await second.goto(BASE + "/#/party", { waitUntil: "networkidle0" });
  await press(second, "main .btn", "^Beitreten");
  check(await hears(bob.page) && await hears(second), "a second tab takes the seat");
  check(await until(async () => !(await alice.page.$("main .party-bar"))), "and the first one lets go of it");
  await press(second, "main .ctl.end", "Party verlassen");
  await second.close();
  await press(bob.page, "main .ctl.end", "Party verlassen");
});

await part("settings", async () => {
  await bob.ctx.overridePermissions(BASE, ["camera", "microphone", "notifications"]);
  await bob.page.setViewport({ width: 390, height: 844 });
  await bob.page.evaluate(() => { localStorage.setItem("notify", "1"); location.hash = "#/settings/notifications"; });
  await bob.page.reload({ waitUntil: "networkidle0" });
  check(await says(bob.page, /Anrufe und verpasste Anrufe/, 8000), "the profile offers which kinds wake this device");
  check(await bob.page.evaluate(() => document.documentElement.scrollWidth <= 390), "390 px: nothing wider than the screen");
  await press(bob.page, ".notify .toggle", "Party-Einladungen");
  await sleep(600);
  check((await api(bob.page, "GET", "/api/push/prefs")).off.join() === "party", "and remembers it");
  await bob.page.$eval(".notify", (e) => e.scrollIntoView({ block: "center" })); // the real screen: a picture of a tall card alone misplaces fixed parts
  await bob.page.screenshot({ path: decodeURIComponent(new URL("../../review/online/notify-settings.png", import.meta.url).pathname.slice(1)) });
});

check(errors.length === 0, "no page errors" + (errors.length ? ": " + [...new Set(errors)].join(" | ") : ""));
await browser.close();
console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
