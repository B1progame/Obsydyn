// Strong noise removal in real browsers: what the other side receives with it off, on, switched mid-call, muted, in a
// party of three, with a broken wasm file, over five minutes; and what it costs. Fresh local server, BASE as in call-check.
// The fake microphones play synthetic speech with fan noise and key clicks. ONLY=cost,call,broken,party,memory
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

function microphone(seconds) {
  let seed = 5;
  const r = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) | 0) >>> 0) / 4294967296;
  const x = new Float32Array(seconds * RATE);
  let phase = 0, low = 0, key = -1e9, next = 2000;
  for (let i = 0; i < x.length; i++) {
    const t = i / RATE, inSyl = (t * 4) % 1, f0 = 115 + 25 * Math.sin(t * 2.1) + 12 * Math.sin(t * 7.3);
    phase += (2 * Math.PI * f0) / RATE;
    let v = 0;
    if (t % 3 < 2.2) {
      const [a, b] = [[730, 1090], [270, 2290], [300, 870], [530, 1840], [570, 840]][Math.floor(t * 4) % 5];
      for (let h = 1; h * f0 < 3500; h++) v += (1 / (1 + ((h * f0 - a) / 90) ** 2) + 0.5 / (1 + ((h * f0 - b) / 110) ** 2) + 0.01) * Math.sin(h * phase);
      v *= Math.sin(Math.PI * Math.min(1, inSyl / 0.85)) ** 2 * 0.18;
    }
    low += 0.12 * (r() * 2 - 1 - low);
    if (i === next) { key = i; next += Math.round(RATE * (0.11 + r() * 0.22)); }
    x[i] = v + low * 0.1 + (i - key < 600 ? (r() * 2 - 1) * 0.2 * Math.exp(-(i - key) / 90) : 0);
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
  navigator.mediaDevices.getUserMedia = (c) => { window.__asked++; return gum(c); };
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

await part("cost", cost);

if (["call", "broken", "party", "memory"].some(wants)) {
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
  const minimise = (p) => press(p.page, "dialog.call .ctl", "Verkleinern");
  const restore = async (p) => { await p.page.evaluate(() => (location.hash = "#/home")); await press(p.page, "button", "Zurück zum Anruf|Anruf öffnen"); };

  await part("call", async () => {
    await connect(alice, bob);
    check(await hears(bob.page), "off (default): bob hears alice");
    check(await sends(alice.page) === "plain", "off: the plain microphone is sent");
    check(await contexts(alice.page) === 0, "off: no 48 kHz context is made");
    const asked = await alice.page.evaluate(() => window.__asked);
    const before = await energy(bob.page, 6000);
    await minimise(alice);
    await toggle(alice);
    check(await until(async () => (await sends(alice.page)) === "clean"), "switched on during the call: the cleaned copy is sent");
    check(await hears(bob.page), "on: bob hears alice");
    const after = await energy(bob.page, 6000);
    say(`energy received per second: off ${before.energy.toExponential(2)}, on ${after.energy.toExponential(2)}`);
    await toggle(alice);
    check(await until(async () => (await sends(alice.page)) === "plain"), "switched off again: plain microphone");
    check(await hears(bob.page), "off again: bob hears alice");
    check(await until(async () => (await contexts(alice.page)) === 0, 8000), "off again: the context is closed");
    await toggle(alice);
    check(await until(async () => (await sends(alice.page)) === "clean") && await hears(bob.page), "and on again");
    check(await alice.page.evaluate(() => window.__asked) === asked, "switching never asks for the microphone again");
    // mute, with bob's own sound out of the statistics (they are bob's inbound only)
    await restore(alice);
    await press(alice.page, "dialog.call .ctl", "Stumm");
    await sleep(1500);
    const quiet = await energy(bob.page, 4000);
    check(quiet.energy < 1e-6, `muted: nothing to hear (${quiet.energy.toExponential(1)})`);
    await press(alice.page, "dialog.call .ctl", "Stumm|Ton an|Mikrofon");
    check(await hears(bob.page), "unmuted: bob hears alice again");
    await hangup(alice); await hangup(bob);
    check(await until(async () => (await contexts(alice.page)) === 0, 8000), "call over: the context is closed");
    await connect(alice, bob);
    check(await until(async () => (await sends(alice.page)) === "clean") && await hears(bob.page), "the next call starts cleaned: the choice is kept");
    await alice.page.reload({ waitUntil: "networkidle0" });
    await sleep(500);
    await hangup(bob);
    check(await alice.page.evaluate((id) => localStorage.getItem("noise:" + id), alice.id) === "1", "saved per account on this device");
    await hangup(alice);
  });

  await part("broken", async () => {
    for (const what of ["rnnoise.wasm", "worklet.js"]) {
      await bob.page.setRequestInterception(true);
      const block = (r) => (r.url().includes("/noise/" + what) ? r.respond({ status: 404, body: "no" }) : r.continue());
      bob.page.on("request", block);
      await bob.page.reload({ waitUntil: "networkidle0" });
      await bob.page.evaluate((id) => localStorage.setItem("noise:" + id, "1"), bob.id);
      await connect(alice, bob);
      check(await hears(alice.page), `${what} missing: alice still hears bob`);
      check(await sends(bob.page) === "plain", `${what} missing: the plain microphone is sent`);
      await minimise(bob);
      await bob.page.evaluate(() => (location.hash = "#/settings/calls"));
      check(await until(async () => bob.page.evaluate(() => /normale Mikrofon/.test(document.body.innerText)), 8000), `${what} missing: the switch says so`);
      await hangup(alice); await hangup(bob); // alice's dialog is open, bob's is made small
      bob.page.off("request", block);
      await bob.page.setRequestInterception(false);
    }
    await bob.page.evaluate((id) => localStorage.removeItem("noise:" + id), bob.id);
    await bob.page.reload({ waitUntil: "networkidle0" });
  });

  await part("party", async () => {
    for (const p of all) {
      await p.page.evaluate((id) => localStorage.setItem("noise:" + id, "1"), p.id);
      await p.page.reload({ waitUntil: "networkidle0" });
      await p.page.evaluate(() => (location.hash = "#/party"));
    }
    await press(alice.page, ".seat.free button");
    await press(alice.page, "dialog .picker button", "Bobby");
    await press(alice.page, "dialog .picker button", "Carol");
    await press(alice.page, "dialog .btn", "An den Tisch setzen");
    await press(alice.page, "main .btn", "^Party starten");
    await press(bob.page, "main .btn", "^Beitreten");
    await press(carol.page, "main .btn", "^Beitreten");
    for (const p of all) {
      check(await hears(p.page, 2), `party of three: ${p.name} hears both others`);
      check(await until(async () => (await sends(p.page)) === "clean,clean"), `party: ${p.name} sends the cleaned copy to both, once each (${await sends(p.page)})`);
      check(await contexts(p.page) === 1, `party: ${p.name} runs one graph`);
    }
    await toggle(bob);
    check(await until(async () => (await sends(bob.page)) === "plain,plain"), "party: bob switches it off alone");
    check(await hears(alice.page, 2) && await hears(bob.page, 2), "party: everybody still heard");
    for (const p of all) {
      await p.page.evaluate(() => (location.hash = "#/party"));
      await press(p.page, "main .ctl.end", "Party verlassen");
    }
    for (const p of all) check(await until(async () => (await contexts(p.page)) === 0, 8000), `party left: ${p.name}'s context is closed`);
    for (const p of all) await p.page.evaluate((id) => localStorage.removeItem("noise:" + id), p.id);
  });

  await part("memory", async () => {
    for (const p of all) await p.page.reload({ waitUntil: "networkidle0" });
    await alice.page.evaluate((id) => localStorage.setItem("noise:" + id, "1"), alice.id);
    await connect(alice, bob);
    check(await until(async () => (await sends(alice.page)) === "clean"), "memory: cleaned call runs");
    const root = await browser.target().createCDPSession();
    const sample = async () => {
      await alice.cdp.send("HeapProfiler.collectGarbage");
      const { usedSize } = await alice.cdp.send("Runtime.getHeapUsage");
      const ids = (await root.send("SystemInfo.getProcessInfo")).processInfo.map((p) => p.id).join();
      const mb = Number(execFileSync("powershell", ["-NoProfile", "-Command", `[math]::Round((Get-Process -Id ${ids} -ErrorAction SilentlyContinue | Measure-Object PrivateMemorySize64 -Sum).Sum/1MB,1)`]).toString().trim().replace(",", "."));
      return { heap: usedSize / 1048576, all: mb };
    };
    await sleep(30000);
    const seen = [await sample()];
    for (let i = 0; i < 10; i++) { await sleep(30000); seen.push(await sample()); }
    say("page heap MB over 5 min: " + seen.map((s) => s.heap.toFixed(1)).join(" "));
    say("all browser processes, private MB: " + seen.map((s) => s.all.toFixed(0)).join(" "));
    const mean = (list, k) => list.reduce((s, x) => s + x[k], 0) / list.length;
    check(mean(seen.slice(-3), "heap") - mean(seen.slice(0, 3), "heap") < 3, "memory: page heap flat");
    check(mean(seen.slice(-3), "all") - mean(seen.slice(0, 3), "all") < 40, "memory: processes flat");
    check(await sends(alice.page) === "clean" && await hears(bob.page), "after five minutes: still cleaned, still heard");
    await hangup(alice); await hangup(bob);
  });
}

check(errors.length === 0, "no page errors and nothing refused by the CSP" + (errors.length ? ": " + errors.slice(0, 5).join(" | ") : ""));
await browser.close();
console.log(failed ? `${failed} failed` : "all passed");
process.exit(failed ? 1 : 0);
