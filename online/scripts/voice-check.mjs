// Voice effects in real browsers: what the other side receives (its pitch is measured), switching live, noise
// removal with it, mute, reload, twenty calls, a party of three, settings, Lite, CPU. Fresh local server, BASE as in
// noise-check. ONLY=call,remember,many,party,settings,lite,iphone,cpu  SHOTS=<folder> for pictures
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import puppeteer from "puppeteer-core";

const BASE = process.env.BASE ?? "http://localhost:8795";
const only = (process.env.ONLY ?? "").split(",").filter(Boolean);
const wants = (name) => !only.length || only.includes(name);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const RATE = 48000;

// a voice of our own making: vowels in syllables, one steady pitch of 160 Hz so that a change can be measured
function microphone(seconds) {
  const x = new Float32Array(seconds * RATE), vowels = [[730, 1090], [270, 2290], [300, 870], [530, 1840], [570, 840]];
  for (let i = 0; i < x.length; i++) {
    const t = i / RATE, inSyl = (t * 3) % 1, [a, b] = vowels[Math.floor(t * 3) % 5];
    let v = 0;
    for (let h = 1; h * 160 < 3500; h++) v += (1 / (1 + ((h * 160 - a) / 90) ** 2) + 0.5 / (1 + ((h * 160 - b) / 110) ** 2) + 0.02) * Math.sin(2 * Math.PI * h * 160 * t);
    x[i] = v * Math.sin(Math.PI * Math.min(1, inSyl / 0.9)) ** 0.6 * 0.2;
  }
  return x;
}
const dir = mkdtempSync(join(tmpdir(), "noise-check-")), wav = join(dir, "mic.wav");
{
  const x = microphone(12), b = Buffer.alloc(44 + x.length * 2);
  b.write("RIFF", 0); b.writeUInt32LE(36 + x.length * 2, 4); b.write("WAVEfmt ", 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(RATE, 24); b.writeUInt32LE(RATE * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write("data", 36); b.writeUInt32LE(x.length * 2, 40);
  for (let i = 0; i < x.length; i++) b.writeInt16LE(Math.max(-32767, Math.min(32767, Math.round(x[i] * 32767))), 44 + i * 2);
  writeFileSync(wav, b);
}

const browser = await puppeteer.launch({
  executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe",
  headless: true,
  args: ["--mute-audio", "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", `--use-file-for-fake-audio-capture=${wav}`, "--no-first-run",
    "--disable-background-timer-throttling", "--disable-renderer-backgrounding", "--disable-backgrounding-occluded-windows", "--autoplay-policy=no-user-gesture-required"],
});
let failed = 0;
const check = (ok, msg) => { if (!ok) failed++; console.log((ok ? "ok   " : "FAIL ") + msg); };
const say = (msg) => console.log("num  " + msg);
const until = async (fn, ms = 20000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await fn().catch(() => false)) return true; await sleep(250); } return false; };
const errors = [];

// ---- what it costs: the served worklet, timed on a throttled main thread; the delay, measured on the real graph ----
async function cost() {
  const page = await browser.newPage();
  await page.setBypassCSP(true); // only for this bench: it evaluates the worklet's text
  page.on("pageerror", (e) => errors.push("cost: " + e.message));
  await page.goto(BASE + "/third-party.txt");
  const cdp = await page.createCDPSession();
  for (const rate of [1, 4, 6]) {
    await cdp.send("Emulation.setCPUThrottlingRate", { rate });
    const ms = await page.evaluate(async () => {
      const src = await (await fetch("/noise/worklet.js")).text(), wasm = await (await fetch("/noise/rnnoise.wasm")).arrayBuffer();
      let node;
      new Function("AudioWorkletProcessor", "registerProcessor", src)(class { port = { postMessage() {} }; }, (_, C) => (node = new C({ processorOptions: { wasm } })));
      const x = new Float32Array(480);
      let seed = 1;
      const fill = () => { for (let i = 0; i < 480; i++) x[i] = (((seed = (seed * 75) % 65537) / 65537) - 0.5) * 0.3; };
      for (let i = 0; i < 100; i++) { fill(); node.engine.frame(x); }
      const times = [];
      for (let n = 0; n < 20; n++) {
        const at = performance.now();
        for (let i = 0; i < 100; i++) { fill(); node.engine.frame(x); }
        times.push((performance.now() - at) / 100);
      }
      times.sort((a, b) => a - b);
      return { median: times[10], worst: times[19] };
    });
    say(`CPU ${rate}x: ${ms.median.toFixed(3)} ms per 10 ms frame (${(ms.median * 10).toFixed(1)} % of one core), slowest hundred ${ms.worst.toFixed(3)} ms`);
    check(ms.median < 5, `CPU ${rate}x: under half of the frame time`);
  }
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });
  await page.setBypassCSP(false);
  await page.goto(BASE + "/third-party.txt");
  const d = await page.evaluate(async (pcm) => {
    const ctx = new AudioContext({ sampleRate: 48000 });
    await ctx.resume();
    await ctx.audioWorklet.addModule("/noise/worklet.js");
    const node = new AudioWorkletNode(ctx, "noise", { channelCount: 1, channelCountMode: "explicit", outputChannelCount: [1], processorOptions: { wasm: await (await fetch("/noise/rnnoise.wasm")).arrayBuffer() } });
    let beats = 0, bad = "";
    node.port.onmessage = ({ data }) => (data.type === "beat" ? beats++ : data.type !== "ready" && (bad = data.type));
    const buffer = ctx.createBuffer(1, pcm.length, 48000);
    buffer.copyToChannel(Float32Array.from(pcm), 0);
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    // the same way as in a call: stream in, stream out
    const mic = ctx.createMediaStreamDestination(), sent = ctx.createMediaStreamDestination();
    src.connect(mic);
    ctx.createMediaStreamSource(mic.stream).connect(node);
    node.connect(sent);
    const merge = ctx.createChannelMerger(2), tap = ctx.createScriptProcessor(4096, 2, 1);
    ctx.createMediaStreamSource(mic.stream).connect(merge, 0, 0);
    ctx.createMediaStreamSource(sent.stream).connect(merge, 0, 1);
    const a = [], b = [];
    tap.onaudioprocess = (e) => { a.push(...e.inputBuffer.getChannelData(0)); b.push(...e.inputBuffer.getChannelData(1)); };
    merge.connect(tap); tap.connect(ctx.destination);
    src.start();
    await new Promise((r) => setTimeout(r, pcm.length / 48 + 800));
    await ctx.close();
    let best = 0, delay = 0;
    for (let k = 0; k < 9600; k += 1) {
      let s = 0;
      for (let i = 48000; i + k < b.length; i += 7) s += a[i] * b[i + k];
      if (s > best) { best = s; delay = k; }
    }
    return { delay: delay / 48, base: ctx.baseLatency * 1000, beats, bad };
  }, [...microphone(6)]);
  say(`delay added to what is sent: ${d.delay.toFixed(1)} ms (stream into the context, frames, model, stream out)`);
  check(d.delay > 5 && d.delay < 80, "the added delay stays under 80 ms");
  check(d.beats >= 4 && !d.bad, `the worklet ran for the whole time under the page's CSP (${d.beats} heartbeats ${d.bad})`);

  // does the browser's own noise suppression help or hurt before this one?
  const rec = {};
  for (const ns of [true, false]) {
    const p = await browser.newPage();
    await p.goto(BASE + "/third-party.txt");
    rec[ns] = await p.evaluate(async (ns) => {
      const s = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: ns } });
      const ctx = new AudioContext({ sampleRate: 48000 }), tap = ctx.createScriptProcessor(4096, 1, 1), x = [];
      await ctx.resume();
      ctx.createMediaStreamSource(s).connect(tap); tap.connect(ctx.destination);
      tap.onaudioprocess = (e) => x.push(...e.inputBuffer.getChannelData(0));
      await new Promise((r) => setTimeout(r, 12500));
      s.getTracks().forEach((t) => t.stop()); await ctx.close();
      return x.slice(24000);
    }, ns);
    await p.close();
  }
  const src = readFileSync(new URL("../web/public/noise/worklet.js", import.meta.url), "utf8");
  const wasm = readFileSync(new URL("../web/public/noise/rnnoise.wasm", import.meta.url));
  const clean = (x) => {
    let node;
    new Function("AudioWorkletProcessor", "registerProcessor", src)(class { port = { postMessage() {} }; }, (_, C) => (node = new C({ processorOptions: { wasm } })));
    const out = new Float32Array(x.length);
    for (let i = 0; i + 128 <= x.length; i += 128) node.process([[x.subarray(i, i + 128)]], [[out.subarray(i, i + 128)]]);
    return out;
  };
  /** loud tenth over quiet tenth of 50 ms pieces: how far the voice stands above what is left in the pauses */
  const range = (x) => {
    const db = [];
    for (let i = 0; i + 2400 <= x.length; i += 2400) db.push(10 * Math.log10(x.slice(i, i + 2400).reduce((s, v) => s + v * v, 0) / 2400 + 1e-12));
    db.sort((a, b) => a - b);
    return { voice: db[Math.floor(db.length * 0.9)], floor: db[Math.floor(db.length * 0.15)] };
  };
  for (const ns of [true, false]) {
    const raw = range(Float32Array.from(rec[ns])), out = range(clean(Float32Array.from(rec[ns])));
    say(`browser noiseSuppression ${ns}: microphone voice ${raw.voice.toFixed(1)} dB, pauses ${raw.floor.toFixed(1)} dB; after RNNoise voice ${out.voice.toFixed(1)} dB, pauses ${out.floor.toFixed(1)} dB`);
  }
  await page.close();
}

// ---- the app itself ----
function probes() {
  if (!localStorage.getItem("lang")) localStorage.setItem("lang", "de");
  window.__pcs = [];
  const Real = window.RTCPeerConnection;
  window.RTCPeerConnection = class extends Real { constructor(c) { super(c); window.__pcs.push(this); } };
  window.__asked = 0;
  const gum = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
  window.__mics = [];
  navigator.mediaDevices.getUserMedia = async (c) => { window.__asked++; const s = await gum(c); window.__mics.push(...s.getAudioTracks()); return s; };
  window.__contexts = [];
  const Ctx = window.AudioContext;
  window.AudioContext = class extends Ctx { constructor(o) { super(o); if (o?.sampleRate === 48000) window.__contexts.push(this); } };
}
async function person(name) {
  const ctx = await browser.createBrowserContext();
  await ctx.overridePermissions(BASE, ["camera", "microphone"]);
  const page = await ctx.newPage();
  await page.setViewport({ width: 1100, height: 760 });
  await page.evaluateOnNewDocument(probes);
  page.on("pageerror", (e) => errors.push(name + ": " + e.message));
  page.on("console", (m) => /Content Security Policy/i.test(m.text()) && errors.push(name + ": " + m.text()));
  const cdp = await page.createCDPSession();
  await cdp.send("WebAuthn.enable");
  await cdp.send("WebAuthn.addVirtualAuthenticator", { options: { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } });
  return { ctx, page, name, cdp };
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
  await p.page.waitForSelector("dialog[open] .sheet", { timeout: 4000 }).then(() => p.page.keyboard.press("Escape")).catch(() => {});
}
const api = (page, method, path, body) => page.evaluate(async (m, p, b) => (await fetch(p, { method: m, headers: b ? { "content-type": "application/json" } : undefined, body: b ? JSON.stringify(b) : undefined })).json(), method, path, body);
async function press(page, selector, re = ".") {
  const found = await until(async () => {
    const handle = await page.evaluateHandle((s, r) => [...document.querySelectorAll(s)].find((e) => !e.disabled && e.getClientRects().length && new RegExp(r, "i").test(((e.getAttribute("aria-label") ?? "") + " " + e.textContent).trim())) ?? null, selector, re);
    const el = handle.asElement();
    if (!el) return false;
    // a closing sheet covers the page for a quarter of a second: click only what is really on top, as a person would
    await el.scrollIntoView();
    if (!await el.evaluate((e) => { const r = e.getBoundingClientRect(), h = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return h === e || e.contains(h); })) return false;
    await el.click();
    return true;
  }, 8000);
  if (!found) throw new Error(`no control ${selector} ${re}: ${(await page.evaluate(() => document.body.innerText)).slice(0, 300).replaceAll("\n", " | ")}`);
}
/** energy received per second, all connections */
const energy = async (page, ms = 3000) => {
  const read = () => page.evaluate(async () => {
    let e = 0, bytes = 0;
    for (const pc of window.__pcs) if (pc.signalingState !== "closed") (await pc.getStats()).forEach((r) => { if (r.type === "inbound-rtp" && r.kind === "audio") { e += r.totalAudioEnergy ?? 0; bytes += r.bytesReceived; } });
    return { e, bytes };
  });
  const a = await read(); await sleep(ms); const b = await read();
  return { energy: (b.e - a.e) / (ms / 1000), bytes: b.bytes - a.bytes };
};
const hears = async (page, streams = 1) => until(async () => {
  const f = await energy(page, 1500);
  const playing = await page.evaluate(() => [...document.querySelectorAll("audio")].filter((a) => !a.paused && a.srcObject?.getAudioTracks().some((t) => t.readyState === "live")).length);
  return f.bytes > 1500 && f.energy > 1e-5 && playing >= streams;
}, 25000);
/** what each open connection sends as sound: "plain" microphone or the "clean" copy */
const sends = (page) => page.evaluate(() => window.__pcs.filter((pc) => pc.signalingState !== "closed").flatMap((pc) => pc.getSenders()).filter((s) => s.track?.kind === "audio").map((s) => (/MediaStreamAudioDestination/.test(s.track.label) ? "clean" : "plain")).join());
const toggle = async (p) => {
  await p.page.evaluate(() => (location.hash = "#/settings/calls"));
  await press(p.page, "label.toggle", "Starke Ger");
};
const open = async (p, friend) => {
  await p.page.evaluate((id) => (location.hash = "#/chats/" + id), friend.id);
  await p.page.waitForSelector(".thread-head .icon-btn:not(.back)");
  await sleep(200);
};
const connect = async (a, b) => {
  await open(a, b); await open(b, a);
  await press(a.page, ".thread-head .icon-btn", "Sprachanruf");
  await press(b.page, "dialog.call .ctl.go");
};
// the other side ending it closes this one too: give that a moment before looking for the button
const hangup = async (p) => {
  if (await until(async () => !(await p.page.$("dialog.call")), 3000)) return;
  await press(p.page, "dialog.call .ctl.end", "Auflegen").catch(async (e) => { if (await p.page.$("dialog.call")) throw e; });
  await until(async () => !(await p.page.$("dialog.call")), 8000);
};
const contexts = (page) => page.evaluate(() => window.__contexts.filter((c) => c.state !== "closed").length);
const part = async (name, job) => {
  if (!wants(name)) return;
  console.log("-- " + name);
  try { await job(); } catch (e) { check(false, name + ": " + e.message); }
};


const SHOTS = process.env.SHOTS ?? "";
/** the pitch of every voice that arrives on this page, in Hz (median over two and a half seconds) */
const pitches = (page) => page.evaluate(async () => {
  const ctx = (window.__listen ??= new AudioContext());
  await ctx.resume();
  const els = [...document.querySelectorAll("audio")].filter((a) => !a.paused && a.srcObject?.getAudioTracks().some((t) => t.readyState === "live"));
  return Promise.all(els.map(async (el) => {
    const src = ctx.createMediaStreamSource(el.srcObject), an = ctx.createAnalyser();
    an.fftSize = 4096;
    src.connect(an);
    const x = new Float32Array(4096), found = [];
    for (let n = 0; n < 45; n++) {
      await new Promise((r) => setTimeout(r, 55));
      an.getFloatTimeDomainData(x);
      if (Math.sqrt(x.reduce((s, v) => s + v * v, 0) / x.length) < 0.02) continue;
      const scores = [], min = Math.round(ctx.sampleRate / 450), max = Math.round(ctx.sampleRate / 55);
      let best = 0;
      for (let lag = min; lag <= max; lag++) {
        let c = 0, a = 0, b = 0;
        for (let i = max; i < 4096; i += 2) { c += x[i] * x[i - lag]; a += x[i] ** 2; b += x[i - lag] ** 2; }
        scores[lag] = c / Math.sqrt(a * b + 1e-20);
        if (scores[lag] > best) best = scores[lag];
      }
      if (best < 0.6) continue;
      for (let lag = min + 1; lag < max; lag++) if (scores[lag] > best * 0.9 && scores[lag] >= scores[lag - 1] && scores[lag] >= scores[lag + 1]) { found.push(ctx.sampleRate / lag); break; }
    }
    src.disconnect();
    found.sort((a, b) => a - b);
    return found[found.length >> 1] ?? 0;
  }));
});
const near = (hz, want) => Math.abs(hz / want - 1) < 0.06;
/** waits until every one of the voices arriving here has one of the wanted pitches, each one once */
async function sounds(p, wants, label) {
  let got = [];
  const ok = await until(async () => {
    got = await pitches(p.page);
    const left = [...wants];
    return got.length === wants.length && got.every((hz) => { const i = left.findIndex((w) => near(hz, w)); return i >= 0 && !!left.splice(i, 1); });
  }, 25000);
  check(ok, `${label}: ${p.name} receives ${got.map((v) => v.toFixed(0)).join(" + ")} Hz (wanted ${wants.map((v) => v.toFixed(0)).join(" + ")})`);
}
const PITCH = { "": 160, deep: 121.6, high: 232, giant: 102.4, robot: 115 };
const marked = (p) => p.page.evaluate(() => [...document.querySelectorAll(".voice-mark")].filter((e) => e.getClientRects().length).map((e) => e.textContent.trim()));
const opened = (p) => p.page.$(".voice-panel").then(Boolean);
/** picks an effect the way a person does: the button, the icon */
async function pick(p, id, scope = "dialog.call") {
  if (!await opened(p)) await press(p.page, scope + " .voice-open");
  await press(p.page, `.voice-panel [data-voice="${id || "normal"}"]`);
}
const shut = async (p) => { if (await opened(p)) await press(p.page, ".voice-close"); };
const senderIds = (p) => p.page.evaluate(() => window.__pcs.filter((pc) => pc.signalingState !== "closed").flatMap((pc) => pc.getSenders()).filter((s) => s.track?.kind === "audio").map((s) => s.track.id).join());
const micsLive = (p) => p.page.evaluate(() => window.__mics.filter((t) => t.readyState === "live").length);
const shot = async (p, name) => { if (SHOTS) await p.page.screenshot({ path: join(SHOTS, name + ".png") }); };

const alice = await person("alice"), bob = await person("bob"), carol = await person("carol");
await register(alice, "alice", "dev-bootstrap-invite", "Alice");
const invite = await api(alice.page, "POST", "/api/admin/invites", { uses: 2, approve: false });
await register(bob, "bobby", invite.code, "Bobby");
await register(carol, "carol", invite.code, "Carol");
const all = [alice, bob, carol];
for (const p of all) p.id = (await api(p.page, "GET", "/api/me")).user.id;
for (const [from, to] of [[alice, bob], [alice, carol], [bob, carol]]) {
  await api(from.page, "POST", "/api/friends/request", { username: to === bob ? "bobby" : "carol" });
  await api(to.page, "POST", "/api/friends/respond", { userId: from.id, accept: true });
}
for (const p of all) await p.page.reload({ waitUntil: "networkidle0" });

await part("call", async () => {
  await connect(alice, bob);
  await sounds(bob, [160], "no effect");
  check(await sends(alice.page) === "plain" && await contexts(alice.page) === 0, "no effect: the plain microphone, no audio graph at all");
  for (const id of ["deep", "high", "giant", "robot"]) {
    await pick(alice, id);
    await sounds(bob, [PITCH[id]], id);
  }
  check((await marked(bob)).some((x) => /Alice: Stimme verändert/.test(x)), "bob sees that alice's voice is changed");
  check((await marked(alice)).some((x) => x === "Stimme verändert"), "alice sees her own mark");
  await shot(alice, "anruf-breit");
  await alice.page.setViewport({ width: 390, height: 780 });
  await sleep(600);
  await shot(alice, "anruf-telefon");
  check(await alice.page.evaluate(() => { const r = document.querySelector(".voice-panel").getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight; }), "phone: the whole panel is on the screen");
  await alice.page.setViewport({ width: 1100, height: 760 });

  // switching while talking: twenty times on the same track, nothing renegotiated
  const ids = await senderIds(alice);
  const offers = () => alice.page.evaluate(() => window.__pcs.map((pc) => pc.localDescription?.sdp).join());
  const sdp = await offers();
  const names = ["deep", "high", "giant", "robot", "alien", "radio", "cave", "whisper"];
  const before = await energy(bob.page, 3000);
  for (let i = 0; i < 20; i++) { await pick(alice, names[i % 8]); await sleep(150); }
  check(await senderIds(alice) === ids, "20 switches: the same track throughout");
  check(await offers() === sdp, "20 switches: nothing renegotiated");
  check(await contexts(alice.page) === 1, "20 switches: one audio context");
  const after = await energy(bob.page, 3000);
  check(after.energy > before.energy / 6, `20 switches: still heard (${before.energy.toExponential(1)} -> ${after.energy.toExponential(1)})`);
  for (const id of ["alien", "radio", "cave", "whisper"]) {
    await pick(alice, id);
    await sleep(800);
    const e = await energy(bob.page, 3000);
    check(e.energy > 1e-4 && e.energy < 0.6, `${id}: heard by bob, not too loud (${e.energy.toExponential(1)})`);
  }

  // with noise removal, both ways round
  await pick(alice, "deep");
  await shut(alice);
  await alice.page.evaluate((id) => localStorage.setItem("noise:" + id, "1"), alice.id);
  await hangup(alice);
  await connect(alice, bob);
  check(await until(async () => (await sends(alice.page)) === "clean"), "noise removal on: processed");
  await pick(alice, "deep");
  await sounds(bob, [PITCH.deep], "noise removal and deep");
  check(await contexts(alice.page) === 1, "noise removal and effect: one context");
  await pick(alice, "");
  await sounds(bob, [160], "noise removal, effect off");
  await pick(alice, "high");
  await sounds(bob, [PITCH.high], "noise removal and high");
  await shut(alice);
  const toggleNoise = async () => {
    await press(alice.page, "dialog.call .ctl", "Verkleinern");
    await toggle(alice);
    await alice.page.evaluate(() => (location.hash = "#/home"));
  };
  await toggleNoise();
  await sounds(bob, [PITCH.high], "noise removal switched off during the call, effect stays");
  await press(alice.page, ".live-back");

  // mute really mutes
  await press(alice.page, "dialog.call .ctl", "Stumm");
  await sleep(1500);
  const silent = await energy(bob.page, 3000);
  check(silent.energy < 1e-6, `muted with an effect on: bob hears nothing (${silent.energy.toExponential(1)})`);
  await press(alice.page, "dialog.call .ctl", "Ton an");
  await sounds(bob, [PITCH.high], "unmuted");

  // one tap back
  await pick(alice, "");
  await sounds(bob, [160], "back to normal");
  check(await until(async () => (await sends(alice.page)) === "plain" && (await contexts(alice.page)) === 0, 8000), "back to normal: plain microphone, context closed");
  check(await until(async () => !(await marked(bob)).length), "bob's mark is gone");

  // keyboard: open, walk, choose, Escape
  await shut(alice);
  await alice.page.focus("dialog.call .voice-open");
  await alice.page.keyboard.press("Enter");
  await sleep(300);
  check(await alice.page.evaluate(() => document.activeElement?.dataset.voice === "normal"), "keyboard: opening puts the focus on the current one");
  await alice.page.keyboard.press("Tab");
  await alice.page.keyboard.press("Enter");
  await sounds(bob, [PITCH.deep], "keyboard");
  check(await alice.page.evaluate(() => [...document.querySelectorAll(".voice-panel [data-voice]")].every((b) => b.textContent.trim().length > 1) && document.querySelector('.voice-panel [data-voice="deep"]').getAttribute("aria-pressed") === "true"), "screen reader: every one is named, the chosen one says pressed");
  await alice.page.keyboard.press("Escape");
  await sleep(300);
  check(!await opened(alice) && !!(await alice.page.$("dialog.call[open]")) && await alice.page.evaluate(() => document.activeElement?.classList.contains("voice-open")), "Escape closes the panel only, the focus goes back");
  await hangup(alice);
  check(await until(async () => (await contexts(alice.page)) === 0 && (await micsLive(alice)) === 0, 8000), "after the call: no context, microphone released");
});

await part("remember", async () => {
  await connect(alice, bob);
  await sounds(bob, [160], "next call: the own voice again");
  await pick(alice, "giant");
  await shut(alice);
  await alice.page.reload({ waitUntil: "networkidle0" });
  await hangup(bob);
  await connect(alice, bob);
  await sounds(bob, [160], "after a reload: not remembered");
  await pick(alice, "giant");
  await press(alice.page, ".voice-panel label", "nächsten Anruf");
  await shut(alice);
  await hangup(alice);
  await alice.page.reload({ waitUntil: "networkidle0" });
  await connect(alice, bob);
  await sounds(bob, [PITCH.giant], "remembered because the person said so");
  await pick(alice, "giant");
  await press(alice.page, ".voice-panel label", "nächsten Anruf");
  await pick(alice, "");
  await shut(alice);
  await hangup(alice);
});

await part("many", async () => {
  await alice.page.reload({ waitUntil: "networkidle0" });
  let bad = 0;
  for (let i = 0; i < 20; i++) {
    await connect(alice, bob);
    await pick(alice, "deep");
    if (!await until(async () => (await sends(alice.page)) === "clean", 10000)) bad++;
    await shut(alice);
    await hangup(alice);
    if (!await until(async () => (await contexts(alice.page)) === 0 && (await micsLive(alice)) === 0, 8000)) bad++;
  }
  const made = await alice.page.evaluate(() => window.__contexts.length);
  check(bad === 0, `20 calls with an effect: every time changed, then context closed and microphone released (${bad} misses, ${made} contexts made)`);
});

await part("party", async () => {
  for (const p of all) {
    await p.page.reload({ waitUntil: "networkidle0" });
    await p.page.evaluate(() => (location.hash = "#/party"));
  }
  await press(alice.page, ".seat.free button");
  await press(alice.page, "dialog .picker button", "Bobby");
  await press(alice.page, "dialog .picker button", "Carol");
  await press(alice.page, "dialog .btn", "An den Tisch setzen");
  await press(alice.page, "main .btn", "^Party starten");
  await press(bob.page, "main .btn", "^Beitreten");
  for (const p of [alice, bob]) check(await hears(p.page, 1), `party: ${p.name} hears the other`);
  await pick(alice, "deep", "main");
  await shot(alice, "party-breit");
  await alice.page.setViewport({ width: 390, height: 780 });
  await sleep(500);
  await shot(alice, "party-telefon");
  await alice.page.setViewport({ width: 1100, height: 760 });
  await shut(alice);
  // the third one comes in while the effect is already on
  await press(carol.page, "main .btn", "^Beitreten");
  for (const p of all) check(await hears(p.page, 2), `party of three: ${p.name} hears both others`);
  await sounds(bob, [160, PITCH.deep], "party");
  await sounds(carol, [160, PITCH.deep], "party, joined later");
  for (const p of [bob, carol]) check(await until(async () => (await marked(p)).length === 1), `party: ${p.name} sees one mark`);
  check(await contexts(alice.page) === 1 && await sends(alice.page) === "clean,clean", "party: one graph, the same copy to both");
  await pick(alice, "", "main");
  await shut(alice);
  await sounds(bob, [160, 160], "party, effect off");
  for (const p of [bob, carol]) check(await until(async () => !(await marked(p)).length), `party: ${p.name}'s mark is gone`);
  for (const p of all) {
    await p.page.evaluate(() => (location.hash = "#/party"));
    await press(p.page, "main .ctl.end", "Party verlassen");
  }
  for (const p of all) check(await until(async () => (await contexts(p.page)) === 0 && (await micsLive(p)) === 0, 8000), `party left: ${p.name} has no context and no microphone`);
});

await part("settings", async () => {
  await alice.page.reload({ waitUntil: "networkidle0" });
  await alice.page.evaluate(() => (location.hash = "#/settings/calls"));
  await press(alice.page, '.voice-settings [data-voice="high"]');
  await press(alice.page, ".voice-settings button", "5 Sekunden testen");
  check(await until(async () => (await alice.page.$$(".voice-settings audio[controls]")).length === 2, 20000), "settings: listen to yourself records before and after");
  check(await alice.page.evaluate(() => document.body.innerText.includes("Kopfhörern")), "settings: headphones hint");
  check(await until(async () => (await contexts(alice.page)) === 0 && (await micsLive(alice)) === 0, 8000), "settings test: nothing left behind");
  await alice.page.evaluate(() => document.querySelector(".voice-settings").scrollIntoView());
  await shot(alice, "einstellungen-breit");
  await alice.page.setViewport({ width: 390, height: 780 });
  await sleep(500);
  await alice.page.evaluate(() => document.querySelector(".voice-settings").scrollIntoView());
  await shot(alice, "einstellungen-telefon");
  await alice.page.setViewport({ width: 1100, height: 760 });
});

await part("lite", async () => {
  await alice.page.evaluateOnNewDocument(() => { window.__lite = {}; });
  await alice.page.reload({ waitUntil: "networkidle0" });
  await connect(alice, bob);
  await press(alice.page, "dialog.call .voice-open");
  await sleep(300);
  const walk = await alice.page.evaluate(() => {
    const { walkable, step } = window.__liteNav ?? {};
    if (!walkable) return null;
    const all = walkable(), start = document.activeElement, right = step(start, all, 1, 0);
    return { all: all.filter((e) => e.dataset.voice).length, right: right?.dataset.voice ?? "", start: start.dataset.voice };
  });
  check(walk?.all === 9 && walk.start === "normal" && !!walk.right, `Lite's controller walks the icons (${JSON.stringify(walk)})`);
  await alice.page.keyboard.press("Escape");
  check(!await opened(alice), "Escape (the controller's B) closes it");
  await hangup(alice);
});

const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
function iphone() {
  Object.defineProperty(navigator, "standalone", { get: () => true });
  let shown = "visible";
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => shown });
  window.__show = (v) => { shown = v; document.dispatchEvent(new Event("visibilitychange")); };
  window.__nodes = [];
  window.__blobs = [];
  const url = URL.createObjectURL.bind(URL);
  URL.createObjectURL = (b) => (b.type.startsWith("audio") && window.__blobs.push(b), url(b));
  const Node = window.AudioWorkletNode;
  window.AudioWorkletNode = class extends Node { constructor(c, n, o) { super(c, n, o); window.__nodes.push(this); } };
  // every time a sender gets another track: what, and how long after the last thing the test did
  window.__log = [];
  const replace = RTCRtpSender.prototype.replaceTrack;
  RTCRtpSender.prototype.replaceTrack = function (t) {
    if (t?.kind === "audio") window.__log.push({ clean: /MediaStreamAudioDestination/.test(t.label), at: performance.now() });
    return replace.call(this, t);
  };
}
// iPhone (simulated): the effect only while the app is in front; the mark follows the truth
await part("iphone", async () => {
  await alice.page.setUserAgent(IPHONE);
  await alice.page.evaluateOnNewDocument(iphone);
  await alice.page.reload({ waitUntil: "networkidle0" });
  await connect(alice, bob);
  await pick(alice, "deep");
  check(await alice.page.evaluate(() => /Testversion/.test(document.querySelector(".voice-panel").textContent) && /echten Stimme/.test(document.querySelector(".voice-panel").textContent)), "iPhone: said before use what happens in the background");
  await shot(alice, "iphone-simuliert");
  await sounds(bob, [PITCH.deep], "iPhone");
  await alice.page.evaluate(() => window.__show("hidden"));
  await sounds(bob, [160], "iPhone, app in the background: the plain voice");
  check(await until(async () => !(await marked(bob)).length), "and bob's mark is gone");
  await alice.page.evaluate(() => window.__show("visible"));
  await sounds(bob, [PITCH.deep], "iPhone, back in front");
  check(await until(async () => (await marked(bob)).length === 1), "and the mark is back");
  await press(alice.page, ".voice-panel label", "stumm");
  await alice.page.evaluate(() => window.__show("hidden"));
  await sleep(1500);
  const quiet = await energy(bob.page, 3000);
  check(quiet.energy < 1e-6, `silence chosen: nothing of her in the background (${quiet.energy.toExponential(1)})`);
  await alice.page.evaluate(() => window.__show("visible"));
  await sounds(bob, [PITCH.deep], "iPhone, back from the silence");
  await alice.page.evaluate(() => window.__nodes.at(-1).port.postMessage("stop"));
  await sounds(bob, [160], "iPhone, the worklet dies: the plain voice");
  await hangup(alice);
});

await part("cpu", async () => {
  const page = await browser.newPage();
  await page.setBypassCSP(true); // only for this bench: it evaluates the worklet's text
  await page.goto(BASE + "/third-party.txt");
  const cdp = await page.createCDPSession();
  for (const rate of [1, 4]) {
    await cdp.send("Emulation.setCPUThrottlingRate", { rate });
    const out = await page.evaluate(async () => {
      const src = await (await fetch("/voice/worklet.js")).text();
      let C;
      new Function("AudioWorkletProcessor", "registerProcessor", "sampleRate", src)(class { port = { postMessage() {} }; }, (_, c) => (C = c), 48000);
      const x = new Float32Array(48000 * 3);
      for (let i = 0; i < x.length; i++) for (let h = 1; h < 20; h++) x[i] += (0.1 / h) * Math.sin((2 * Math.PI * h * 150 * i) / 48000);
      const out = {};
      for (const id of ["deep", "high", "giant", "robot", "alien", "radio", "cave", "whisper"]) {
        const node = new C({ processorOptions: { effect: id } }), o = new Float32Array(128), times = [];
        for (let i = 0; i + 128 <= x.length; i += 128) {
          const at = performance.now();
          node.process([[x.subarray(i, i + 128)]], [[o]]);
          times.push(performance.now() - at);
        }
        out[id] = (times.reduce((a, b) => a + b, 0) / (x.length / 48000 * 1000)) * 100;
      }
      return out;
    });
    say(`CPU ${rate}x, % of one core: ` + Object.entries(out).map(([k, v]) => `${k} ${v.toFixed(1)}`).join(", "));
    check(Object.values(out).every((v) => v < 50), `CPU ${rate}x: every effect under half of the audio time`);
  }
  await page.close();
});

check(errors.length === 0, "no page errors and nothing refused by the CSP" + (errors.length ? ": " + errors.slice(0, 5).join(" | ") : ""));
await browser.close();
console.log(failed ? `${failed} failed` : "all passed");
process.exit(failed ? 1 : 0);
