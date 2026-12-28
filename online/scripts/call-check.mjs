// Calls between two and three real browsers with fake microphones and cameras. It measures what
// actually arrives (WebRTC statistics and playing audio elements), not what the page claims.
// Fresh local server state, BASE=http://localhost:8795. ONLY=glare,share runs single parts.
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
    (window.__asked ??= []).push((c.audio ? "mic" : "") + (c.video ? "cam" : ""));
    return real(c);
  };
}

const errors = [];
async function tab(ctx, name) {
  const page = await ctx.newPage();
  await page.setViewport({ width: 1100, height: 760 });
  await page.evaluateOnNewDocument(probes);
  // JITTER=1: signals leave the phone late and overtake each other, as on a bad mobile network
  if (process.env.JITTER) await page.evaluateOnNewDocument(() => {
    const real = window.fetch; let n = 0;
    window.fetch = async (u, o) => { if (/\/signal$/.test(String(u?.url ?? u))) await new Promise((r) => setTimeout(r, [900, 0, 500, 1300, 100][n++ % 5])); return real(u, o); };
  });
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
    // a closing sheet covers the page for a quarter of a second: click only what is really on top, as a person would
    await el.scrollIntoView();
    if (!await el.evaluate((e) => { const r = e.getBoundingClientRect(), h = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return h === e || e.contains(h); })) return false;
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
const connectCall = async (video = false) => {
  await openChat(alice, bob);
  await openChat(bob, alice);
  await callFrom(alice.page, video);
  await answer(bob.page);
};

await part("call", async () => {
  await openChat(alice, bob);
  await callFrom(alice.page);
  check(await until(async () => (await ringing(bob.page)) === "in"), "the called person hears a ringtone");
  check((await ringing(alice.page)) === "out", "the caller hears a dial tone");
  await answer(bob.page);
  check(await hears(alice.page), "call: alice hears bob");
  check(await hears(bob.page), "call: bob hears alice");
  check((await ringing(alice.page)) === "" && (await ringing(bob.page)) === "", "ringing stops once connected");
  await press(bob.page, "dialog.call .ctl", "Stumm");
  check(await says(alice.page, /Bobby ist stumm/), "the other side sees that somebody muted");
  await press(alice.page, "dialog.call .ctl", "Verkleinern");
  check(await until(async () => !(await alice.page.$("dialog.call[open]"))) && !!(await alice.page.$("textarea")), "minimised: the chat is usable");
  await press(bob.page, "dialog.call .ctl", "Ton an");
  check(await hears(alice.page), "and the sound goes on");
  await press(alice.page, ".live-back");
  await hangup(alice.page);
  check(await idle(bob.page), "hanging up ends it on both sides");
});

await part("decline", async () => {
  await openChat(alice, bob);
  await callFrom(alice.page);
  await decline(bob.page);
  check(await says(alice.page, /Anruf abgelehnt/, 6000), "decline: the caller is told at once");
  check(await idle(alice.page) && (await ringing(alice.page)) === "", "and the dial tone stops");
  await bob.page.evaluate(() => (window.__micDenied = true));
  await sleep(500);
  await callFrom(alice.page);
  await answer(bob.page);
  check(await idle(alice.page), "called person without microphone permission: the caller stops waiting");
  await bob.page.evaluate(() => (window.__micDenied = false));
});

await part("busy", async () => {
  await connectCall();
  check(await hears(bob.page), "busy: the first call runs");
  await openChat(carol, bob);
  await callFrom(carol.page);
  check(await says(carol.page, /in einem anderen Anruf/, 10000), "a third person is told the line is busy");
  check(await hears(bob.page), "and the first call is untouched");
});

await part("glare", async () => {
  await openChat(alice, bob);
  await openChat(bob, alice);
  await Promise.all([callFrom(alice.page), callFrom(bob.page)]);
  check(await hears(alice.page), "both call at once: alice hears bob");
  check(await hears(bob.page), "both call at once: bob hears alice");
  await hangup(bob.page);
  check(await idle(alice.page), "one call came out of it");
});

await part("tabs", async () => {
  const second = await tab(bob.ctx, "bob-tab2");
  await second.goto(BASE + "/#/home", { waitUntil: "networkidle0" });
  await bob.page.bringToFront();
  await openChat(alice, bob);
  await callFrom(alice.page);
  check(!!(await until(async () => !!(await bob.page.$("dialog.call")) && !!(await second.$("dialog.call")))), "second tab: both tabs ring");
  await bob.page.bringToFront();
  await answer(bob.page);
  await second.bringToFront(); // a background tab draws nothing, so it cannot finish fading out
  check(await idle(second), "the tab that did not answer stops ringing");
  await bob.page.bringToFront();
  check(await hears(alice.page), "alice hears bob");
  check(await hears(bob.page), "bob hears alice in the tab that answered");
  await sleep(4000);
  check(!(await second.$("dialog.call")) && (await second.evaluate(() => window.__pcs.length)) === 0, "the other tab never takes over");
  await hangup(alice.page);
  await idle(bob.page);
  await callFrom(alice.page);
  await until(async () => !!(await second.$("dialog.call")));
  await second.bringToFront();
  await decline(second);
  await bob.page.bringToFront();
  check(await idle(bob.page) && (await says(alice.page, /Anruf abgelehnt/, 6000)), "declining in one tab ends the ringing everywhere");
  await second.close();
});

await part("share", async () => {
  await connectCall();
  await hears(alice.page);
  let first = 0;
  for (const round of [1, 2, 3]) {
    await press(alice.page, "dialog.call .ctl", "Bildschirm teilen");
    check(await sees(bob.page), `screen share ${round}: the picture arrives`);
    check(await hears(bob.page), `screen share ${round}: and the voice of the one sharing`);
    check(await hears(alice.page), `screen share ${round}: and the answer`);
    const size = (await received(alice.page)).sdp;
    if (round === 1) first = size;
    else check(size < first * 1.25, `screen share ${round}: the description did not grow (${first} -> ${size})`);
    await press(alice.page, "dialog.call .ctl", "Teilen beenden");
    check(await blind(bob.page), `screen share ${round}: stopping ends the picture`);
  }
  await press(bob.page, "dialog.call .ctl", "Bildschirm teilen");
  check(await sees(alice.page), "the called person can share too");
  check(await hears(alice.page), "and is still heard");
});

await part("video", async () => {
  await connectCall(true);
  check(await sees(alice.page) && await sees(bob.page), "video call: pictures both ways");
  check(await hears(alice.page) && await hears(bob.page), "video call: sound both ways");
  await hangup(alice.page);
  await idle(bob.page);
  await bob.page.evaluate(() => (window.__noCamera = true));
  await connectCall(true);
  check(await says(bob.page, /nur mit Ton/, 8000), "no camera: said in words");
  check(await hears(alice.page), "no camera: the call goes on with sound");
  await bob.page.evaluate(() => (window.__noCamera = false));
});

// a voice call that gets a camera later, on either side or both at once. The microphone is never asked again
await part("camera", async () => {
  await connectCall();
  check(await hears(alice.page) && await hears(bob.page), "camera: the voice call runs");
  for (const p of [alice, bob]) await p.page.evaluate(() => (window.__asked = []));
  const picture = (p) => p.page.evaluate(() => { const v = document.querySelector("dialog.call .call-stage video"); return !!v && v.videoWidth > 0 && !v.paused && v.srcObject.getVideoTracks().some((x) => x.readyState === "live"); });
  const none = (p) => p.page.evaluate(() => !document.querySelector("dialog.call .call-stage video"));
  const own = (p) => p.page.evaluate(() => !!document.querySelector("dialog.call .call-self video"));
  const cam = (p, on) => press(p.page, "dialog.call .ctl", on ? "Kamera an" : "Kamera aus");
  for (const round of [1, 2]) {
    await cam(alice, true);
    check(await until(() => picture(bob)) && await sees(bob.page), `camera on (${round}): the other side gets the picture`);
    check(await own(alice), "and there is a preview of oneself");
    check(await hears(alice.page) && await hears(bob.page), "sound goes on");
    await cam(alice, false);
    check(await until(() => none(bob)) && await blind(bob.page), `camera off (${round}): the picture leaves the other side`);
    check(!(await own(alice)), "and the preview is gone");
  }
  await Promise.all([cam(alice, true), cam(bob, true)]);
  check(await until(() => picture(alice)) && await until(() => picture(bob)) && await sees(alice.page) && await sees(bob.page), "both switch on at the same moment: pictures both ways");
  await Promise.all([cam(alice, false), cam(bob, false)]);
  check(await until(() => none(alice)) && await until(() => none(bob)), "both switch off at the same moment");
  await Promise.all([cam(alice, true), cam(bob, true)]);
  check(await sees(alice.page) && await sees(bob.page), "and on again together");
  await press(alice.page, "dialog.call .ctl", "Bildschirm teilen");
  await sleep(1500);
  const wide = () => bob.page.evaluate(() => document.querySelector("dialog.call .call-stage video")?.videoHeight === 360 && document.querySelector("dialog.call .call-stage video")?.videoWidth === 640);
  check(await until(wide), "a shared screen is shown before the camera");
  await cam(alice, false); await cam(alice, true);
  await sleep(2500);
  check(await wide(), "also when the camera is switched on during the share");
  await press(alice.page, "dialog.call .ctl", "Teilen beenden");
  await cam(alice, false); await cam(bob, false);
  check(await hears(alice.page) && await hears(bob.page), "sound goes on after all of it");
  const asked = (await alice.page.evaluate(() => window.__asked)).concat(await bob.page.evaluate(() => window.__asked));
  check(asked.length > 0 && asked.every((x) => x === "cam"), "the microphone was never asked for again: " + asked.join(","));
  // on a phone: front and back
  await hangup(alice.page);
  await idle(bob.page);
  await alice.page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
  await connectCall();
  await cam(alice, true);
  await sees(bob.page);
  await alice.page.evaluate(() => (window.__asked = []));
  await press(alice.page, "dialog.call .seat-flip", "Kamera wechseln");
  check(await until(async () => (await alice.page.evaluate(() => window.__asked)).join() === "cam") && await sees(bob.page), "front and back: a new camera picture arrives, without the microphone");
  await alice.page.setViewport({ width: 1100, height: 760 });
});
await part("network", async () => {
  await connectCall();
  await hears(alice.page);
  await bob.page.setOfflineMode(true);
  await sleep(6000);
  await bob.page.setOfflineMode(false);
  check(await hears(alice.page) && await hears(bob.page), "short network loss: both still hear each other");
  await sleep(4000);
  const before = (await received(alice.page)).ufrag;
  // the browser cannot be made to lose packets, so the failure is reported to the page by hand
  await alice.page.evaluate(() => {
    const pc = window.__pcs.filter((p) => p.signalingState !== "closed").pop();
    Object.defineProperty(pc, "connectionState", { configurable: true, get: () => "failed" });
    pc.onconnectionstatechange();
    setTimeout(() => delete pc.connectionState, 800);
  });
  check(await says(alice.page, /wiederhergestellt/, 5000), "a failed path is announced");
  check(await until(async () => (await received(alice.page)).ufrag !== before, 15000), "and a new path is negotiated");
  check(await hears(alice.page) && await hears(bob.page), "sound goes on after it");
  check(await until(async () => !/wiederhergestellt/.test(await text(alice.page)), 20000) && !!(await alice.page.$("dialog.call")), "the call stays and the notice goes");
  await press(alice.page, "dialog.call .ctl", "Bildschirm teilen");
  check(await sees(bob.page), "signalling still works afterwards");
  await alice.page.reload({ waitUntil: "networkidle0" });
  check(await idle(bob.page, 6000), "reloading ends the call for the other side at once");
});

await part("missed", async () => {
  await openChat(alice, bob);
  await bob.page.evaluate(() => (location.hash = "#/home"));
  await callFrom(alice.page);
  await until(async () => !!(await bob.page.$("dialog.call")));
  await hangup(alice.page);
  await idle(bob.page);
  await bob.page.reload({ waitUntil: "networkidle0" });
  check(await says(bob.page, /Anruf von Alice verpasst/, 8000), "a missed call is still listed after a reload");
});

await part("noroute", async () => {
  for (const p of [alice, bob]) await p.page.evaluate(() => (window.__noRoute = true));
  await connectCall();
  check(await says(alice.page, /Relay \(TURN\)/, 50000), "no direct way and no relay: the caller is told why");
  check(await idle(bob.page, 20000), "and the other side ends too");
  for (const p of [alice, bob]) await p.page.evaluate(() => (window.__noRoute = false));
});

// ---- party ----
const toParty = (p) => p.page.evaluate(() => (location.hash = "#/party"));
const leave = async (p) => { await toParty(p); await press(p.page, "main .ctl.end", "Party verlassen"); };
await part("party", async () => {
  for (const p of [alice, bob, carol]) await toParty(p);
  await press(alice.page, ".seat.free button");
  await press(alice.page, "dialog .picker button", "Bobby");
  await press(alice.page, "dialog .picker button", "Carol");
  await press(alice.page, "dialog .btn", "An den Tisch setzen");
  await press(alice.page, "main .btn", "^Party starten");
  await press(bob.page, "main .btn", "^Beitreten");
  check(await hears(bob.page), "party: the second one hears the first");
  check(await hears(alice.page), "party: and is heard");
  await press(carol.page, "main .btn", "^Beitreten");
  for (const p of [carol, alice, bob]) check(await hears(p.page, 2), `party of three: ${p.name} hears both others`);
  await leave(bob);
  check(await says(alice.page, /2 von 5/), "one leaves, the others stay");
  check(await hears(alice.page) && await hears(carol.page), "and still hear each other");
  await press(alice.page, "main .ctl", "Einladen");
  check(await says(alice.page, /sitzen schon am Tisch/, 4000), "inviting when everyone is at the table says so");
  await alice.page.keyboard.press("Escape");
  await press(bob.page, "main .btn", "^Beitreten");
  for (const p of [bob, alice, carol]) check(await hears(p.page, 2), `rejoined: ${p.name} hears both others`);
  for (const round of [1, 2]) {
    await press(alice.page, "main .ctl", "Bildschirm teilen");
    check(await sees(bob.page) && await sees(carol.page), `party screen share ${round}: both see it`);
    check(await hears(bob.page, 2) && await hears(carol.page, 2), `party screen share ${round}: the voices stay`);
    await press(alice.page, "main .ctl", "Teilen beenden");
    check(await blind(bob.page), `party screen share ${round}: stopped`);
  }
  // a camera that joins a party which began with sound only
  const seat = (p, name) => p.page.evaluate((n) => { const v = document.querySelector(`.seat video[aria-label="${n}"]`); return !!v && v.videoWidth > 0 && !v.paused && v.srcObject.getVideoTracks().some((x) => x.readyState === "live" && !x.muted); }, name);
  await alice.page.evaluate(() => (window.__asked = []));
  for (const round of [1, 2]) {
    await press(alice.page, "main .ctl", "Kamera an");
    check(await until(() => seat(bob, "Alice")) && await until(() => seat(carol, "Alice")), `party camera ${round}: both see it`);
    check(await until(() => seat(alice, "Alice")), `party camera ${round}: and I see myself`);
    check(await hears(bob.page, 2) && await hears(carol.page, 2), `party camera ${round}: the voices stay`);
    if (round === 1) { await press(bob.page, "main .ctl", "Kamera an"); check(await until(() => seat(alice, "Bobby")) && await until(() => seat(carol, "Bobby")), "two cameras at once"); await alice.page.screenshot({ path: decodeURIComponent(new URL("../../review/online/shots7/party-cameras.png", import.meta.url).pathname.slice(1)) }); }
    await press(alice.page, "main .ctl", "Kamera aus");
    check(await until(async () => !(await bob.page.$('.seat video[aria-label="Alice"]'))) && await until(async () => !(await carol.page.$('.seat video[aria-label="Alice"]'))), `party camera ${round}: off shows the picture again, not black`);
  }
  check((await alice.page.evaluate(() => window.__asked.join())) === "cam,cam", "the camera asks for the camera only, never for the microphone again");
  await leave(carol);
  await press(carol.page, "main .btn", "^Beitreten");
  check(await until(() => seat(carol, "Bobby")), "who joins later sees a running camera");
  check(!(await carol.page.$('.seat video[aria-label="Alice"]')), "and no black picture of a camera that is off");
  if (process.env.JITTER) for (let i = 1; i <= 6; i++) {
    await leave(carol);
    await press(carol.page, "main .btn", "^Beitreten");
    const at = Date.now(), seen = await until(() => seat(carol, "Bobby"));
    check(seen, `joins later ${i} on a bad network: sees the camera after ${((Date.now() - at) / 1000).toFixed(1)} s`);
    check(await hears(carol.page, 2), `joins later ${i} on a bad network: hears both`);
  }
  await press(bob.page, "main .ctl", "Kamera aus");
  await alice.page.evaluate(() => (location.hash = "#/home"));
  check(await hears(alice.page, 2), "on another page the party is still audible");
  await openChat(carol, bob);
  await openChat(bob, carol);
  await callFrom(carol.page);
  await answer(bob.page);
  check(await says(bob.page, /Party-Mikrofon/, 8000), "a call during a party mutes the party microphone");
  check(await hears(carol.page), "the call itself is audible");
  await hangup(carol.page);
  for (const p of [alice, bob, carol]) await leave(p).catch(() => {});
});

// cameras switched on at the very same moment, on connections that never carried a picture: that is where two new
// offers cross. Everybody has to see everybody, moving, within 8 s
await part("partycams", async () => {
  const all = [alice, bob, carol], label = { alice: "Alice", bob: "Bobby", carol: "Carol" };
  for (const p of all) await toParty(p);
  await press(alice.page, ".seat.free button");
  await press(alice.page, "dialog .picker button", "Bobby");
  await press(alice.page, "dialog .picker button", "Carol");
  await press(alice.page, "dialog .btn", "An den Tisch setzen");
  await press(alice.page, "main .btn", "^Party starten");
  const moving = (p, n) => p.page.evaluate(async (n) => { const q = () => document.querySelector(`.seat video[aria-label="${n}"]`); const v = q(); if (!v || !v.videoWidth || v.paused) return false; const a = v.getVideoPlaybackQuality().totalVideoFrames; await new Promise((r) => setTimeout(r, 400)); return q() === v && v.getVideoPlaybackQuality().totalVideoFrames > a; }, n);
  const gone = (p, n) => p.page.evaluate((n) => !document.querySelector(`.seat video[aria-label="${n}"]`), n);
  const together = async (who, on) => {
    const at = Date.now() + 700;
    await Promise.all(who.map((p) => p.page.evaluate(async (at, text) => { await new Promise((r) => setTimeout(r, at - Date.now())); const b = [...document.querySelectorAll("main .ctl")].find((e) => e.textContent.includes(text)); if (!b) throw new Error("no button " + text); b.click(); }, at, on ? "Kamera an" : "Kamera aus")));
  };
  const expect = async (who, on, msg) => {
    const start = Date.now(), missing = new Set(who.flatMap((p) => who.map((o) => p.name + ">" + o.name)));
    while (missing.size && Date.now() - start < 8000) {
      for (const p of who) for (const o of who) if (missing.has(p.name + ">" + o.name) && await (on ? moving : gone)(p, label[o.name])) missing.delete(p.name + ">" + o.name);
      if (missing.size) await sleep(250);
    }
    check(!missing.size, msg + (missing.size ? " (missing: " + [...missing].join(", ") + ")" : ` (${((Date.now() - start) / 1000).toFixed(1)} s)`));
  };
  const rounds = Number(process.env.ROUNDS ?? 5);
  for (const who of [[alice, bob], all]) {
    const [, ...others] = who;
    for (const p of [bob, carol]) await leave(p).catch(() => {});
    for (let round = 1; round <= rounds; round++) {
      for (const p of others) await press(p.page, "main .btn", "^Beitreten");
      for (const p of who) await hears(p.page, who.length - 1);
      for (const p of who) if (!(await until(() => p.page.evaluate(() => [...document.querySelectorAll("main .ctl")].some((e) => e.textContent.includes("Kamera an"))), 20000))) throw new Error(p.name + " is not at the table: " + (await text(p.page)).slice(0, 300).replaceAll("\n", " | "));
      await sleep(500);
      await together(who, true);
      await expect(who, true, `${who.length} switch on together ${round}: everybody sees everybody`);
      await together(who, false);
      await expect(who, false, `${who.length} switch off together ${round}`);
      await together(who, true);
      await expect(who, true, `${who.length} on again together ${round}`);
      await together(who, false);
      await expect(who, false, `${who.length} off again ${round}`);
      for (const p of others) await leave(p);
    }
  }
  await leave(alice);
});
// an old answer about the room, asked for before joining and delivered after it, must not throw anybody out
await part("partyrace", async () => {
  // the party page remembers whom one picked last time: a fresh page starts with empty seats
  await alice.page.evaluate(() => (location.hash = "#/home"));
  await sleep(500);
  for (const p of [alice, bob, carol]) await toParty(p);
  await press(alice.page, ".seat.free button");
  await press(alice.page, "dialog .picker button", "Bobby");
  await press(alice.page, "dialog .picker button", "Carol");
  await press(alice.page, "dialog .btn", "An den Tisch setzen");
  await press(alice.page, "main .btn", "^Party starten");
  await bob.page.evaluate(() => {
    const real = window.fetch;
    window.__late = 0;
    window.fetch = async (path, init) => {
      const held = window.__hold && path === "/api/party" && (init?.method ?? "GET") === "GET";
      const r = await real(path, init);
      if (held) { window.__late++; await new Promise((done) => setTimeout(done, 2500)); }
      return r;
    };
  });
  await until(() => bob.page.evaluate(() => [...document.querySelectorAll("main .btn")].some((e) => /^Beitreten/.test(e.textContent.trim()))));
  await bob.page.evaluate(() => { window.__hold = true; });
  await press(carol.page, "main .btn", "^Beitreten"); // tells everybody: Bob asks for the room, the answer is held back
  check(await until(() => bob.page.evaluate(() => window.__late > 0)), "an answer about the room is on its way");
  await bob.page.evaluate(() => { window.__hold = false; });
  await press(bob.page, "main .btn", "^Beitreten");
  await sleep(4000);
  check(await bob.page.evaluate(() => [...document.querySelectorAll("main .ctl")].some((e) => e.textContent.includes("Kamera an"))), "joining survives an old answer that arrives late");
  for (const p of [alice, bob, carol]) check(await hears(p.page, 2), `${p.name} hears both others`);
  for (const p of [alice, bob, carol]) await leave(p).catch(() => {});
});
check(errors.length === 0, "no page errors" + (errors.length ? ": " + [...new Set(errors)].join(" | ") : ""));
await browser.close();
console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
