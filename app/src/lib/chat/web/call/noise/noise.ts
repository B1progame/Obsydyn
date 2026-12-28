// The one graph between the microphone and what is sent: microphone -> strong noise removal (RNNoise), if on ->
// voice effect, if one is chosen -> connection. With both off there is no graph at all. The microphone track stays what it was
// (mute, device change and the system still act on it); only the senders carry the cleaned copy while this is on.
// Whatever goes wrong, they carry the plain microphone again (a part that fails is left out, the other goes on).
// iPhone and iPad: an AudioContext in the send path falls silent in the background. There the cleaned copy is only
// used while the page is visible, the context runs and the worklet has just heard something; the moment one of
// that ends, the plain microphone is put back at once (toPlain). The other side must never hear nothing.
import { note } from "../miclog";
import { isIos } from "../platform";

export interface NoiseFiles { worklet: string; wasm: ArrayBuffer }

/** where the two files come from: the one thing another host (the PC app) replaces */
let load = async (): Promise<NoiseFiles> => {
  const res = await fetch("/noise/rnnoise.wasm");
  if (!res.ok) throw new Error(`wasm ${res.status}`);
  return { worklet: "/noise/worklet.js", wasm: await res.arrayBuffer() };
};
export function setNoiseLoader(fn: () => Promise<NoiseFiles>) { load = fn; }

let account = () => "";
export function setNoiseAccount(fn: () => string | undefined) { account = () => fn() ?? ""; }

export const noiseSupported = () => typeof AudioWorkletNode !== "undefined" && typeof AudioContext !== "undefined";
/** how old the last sign of life may be on an iPhone, and the last sound that reached the worklet */
const SILENT_MS = 300, DEAF_MS = 1000;
const key = () => `noise:${account()}`;
export function noiseWanted(): boolean {
  try { return localStorage.getItem(key()) === "1"; } catch { return false; }
}

export type Effect = "" | "deep" | "high" | "giant" | "robot" | "alien" | "radio" | "cave" | "whisper";
export const EFFECTS: Exclude<Effect, "">[] = ["deep", "high", "giant", "robot", "alien", "radio", "cave", "whisper"];
type Part = "noise" | "voice";
interface Want { noise: boolean; effect: Effect }
interface Stage { node: AudioWorkletNode; beat: number }
interface Chain {
  source: AudioNode; dest: MediaStreamAudioDestinationNode; out: MediaStreamTrack;
  noise?: Stage; voice?: Stage; effect: Effect;
  /** a switched off copy of the microphone: what an iPhone sends in the background if the person chose silence */
  mute?: MediaStreamTrack;
  alive: number; heard: number;
}

const peers = new Set<RTCPeerConnection>();
const chains = new Map<MediaStreamTrack, Chain>();
/** cleaned track -> microphone track; kept after a graph is gone, a sender may still hold the copy */
const raws = new WeakMap<MediaStreamTrack, MediaStreamTrack>();
let context: AudioContext | null = null;
let failed = false;
let effect: Effect = "";
let voiceFailed = false;
let allowed = () => true;
let voiceFile = "/voice/worklet.js";
let timer: ReturnType<typeof setInterval> | undefined;
let seen = { wall: 0, audio: 0, slow: 0 };
/** the page is going away or an interruption runs: nothing processed until it is over */
let away = false;
/** microphones a sound test holds a graph for */
const testing = new Set<MediaStreamTrack>();

/** the microphone track behind what a sender carries */
export const rawTrack = <T extends MediaStreamTrack | null>(track: T): T => (track && (raws.get(track) as T)) || track;

export type NoiseState = "off" | "on" | "active" | "failed";
export const noiseState = (): NoiseState => (!noiseWanted() ? "off" : failed ? "failed" : [...chains.values()].some((c) => c.noise) ? "active" : "on");

// ---- the voice effect ----
/** another host (the PC app) says where the effects' file is */
export function setVoiceFile(url: string) { voiceFile = url; }
/** a place for a parents' switch: false takes every effect off */
export function setVoiceAllowed(fn: () => boolean) { allowed = fn; }
export const voiceSupported = () => noiseSupported() && allowed();
export const voiceEffect = (): Effect => effect;
export const voiceBroken = () => voiceFailed;
const flag = (name: string) => { try { return localStorage.getItem(`${name}:${account()}`); } catch { return null; } };
const keepFlag = (name: string, value: string) => {
  try {
    if (value) localStorage.setItem(`${name}:${account()}`, value);
    else localStorage.removeItem(`${name}:${account()}`);
  } catch { /* private window */ }
};
/** only if the person says so does an effect stay for the next call */
export const voiceRemember = () => flag("voice.remember") === "1";
export function setVoiceRemember(on: boolean) {
  keepFlag("voice.remember", on ? "1" : "");
  keepFlag("voice", on ? effect : "");
  tell();
}
/** iPhone, app in the background: the plain voice (default), or nothing at all */
export const voiceQuiet = () => flag("voice.quiet") === "1";
export function setVoiceQuiet(on: boolean): Promise<void> {
  keepFlag("voice.quiet", on ? "1" : "");
  tell();
  return noiseRefresh();
}
export function setVoice(next: Effect): Promise<void> {
  effect = next && EFFECTS.includes(next) && voiceSupported() ? next : "";
  voiceFailed = false;
  if (voiceRemember()) keepFlag("voice", effect);
  noiseWake();
  tell();
  return noiseRefresh().then(tell);
}
/** a call or party is over: without "remember" the next one starts with the person's own voice */
export function voiceEnd() {
  if (peers.size || voiceRemember() || !effect) return;
  effect = "";
  tell();
}
/** is a changed voice what the others get just now? */
export const voiceLive = () =>
  [...peers].some((pc) => pc.signalingState !== "closed" && pc.getSenders().some((s) => {
    const c = s.track && chains.get(rawTrack(s.track));
    return !!c && !!c.voice && s.track === c.out;
  }));

const current = (): Want => ({
  noise: noiseWanted() && !failed,
  effect: !voiceFailed && allowed() ? effect : "",
});
const wanted = () => { const w = current(); return w.noise || !!w.effect; };
const listeners = new Set<() => void>();
export function onNoise(fn: () => void): () => void {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}
const tell = () => listeners.forEach((fn) => fn());

export function setNoise(on: boolean): Promise<void> {
  try {
    if (on) localStorage.setItem(key(), "1");
    else localStorage.removeItem(key());
  } catch { /* private window: for this page only there is nothing to keep */ }
  failed = false;
  noiseWake(); // the switch is a tap: the one moment an iPhone lets sound processing start
  return noiseRefresh().then(tell);
}

function fail(why: string, part?: Part) {
  const noise = part !== "voice" && !failed && noiseWanted(), voice = part !== "noise" && !voiceFailed && !!effect;
  if (part !== "voice") failed = true;
  if (part !== "noise") voiceFailed = true;
  if (!noise && !voice) return;
  if (noise) note(`noise removal off: ${why}`);
  if (voice) note(`voice effect off: ${why}`);
  tell();
  void noiseRefresh();
}

const within = <T>(ms: number, job: Promise<T>): Promise<T> =>
  new Promise((ok, no) => {
    const id = setTimeout(() => no(new Error("too slow")), ms);
    job.then(ok, no).finally(() => clearTimeout(id));
  });

let files: NoiseFiles | null = null;
let module: Promise<void> | null = null;
let voiceModule: Promise<void> | null = null;

function open(): AudioContext {
  if (!context) {
    context = new AudioContext({ sampleRate: 48000, latencyHint: "interactive" });
    module = voiceModule = null;
    context.onstatechange = () => {
      if (isIos() && context?.state !== "running") toPlain();
      void noiseRefresh();
    };
    seen = { wall: 0, audio: 0, slow: 0 };
  }
  return context;
}

/** iPhone: called from a tap, before anything is awaited */
export function noiseWake() {
  if (!isIos() || !noiseSupported() || !peers.size || !wanted()) return;
  try {
    const ctx = open();
    if (ctx.state !== "running") void ctx.resume().catch(() => {});
  } catch { /* refused: the plain microphone goes on */ }
}

/** may the processed copy be what is sent just now? Everywhere but on iPhone and iPad: always */
function usable(c: Chain): boolean {
  if (!isIos()) return true;
  const now = Date.now();
  return !away && document.visibilityState === "visible" && context?.state === "running" && now - c.alive < SILENT_MS && now - c.heard < DEAF_MS;
}
/** what is sent when the processed copy may not be: the microphone, or silence if that was chosen for the background */
const fallback = (raw: MediaStreamTrack, c: Chain): MediaStreamTrack =>
  isIos() && c.voice && c.mute && (away || document.visibilityState !== "visible") && voiceQuiet() ? c.mute : raw;

/** Every sender back to the microphone itself, now: nothing is awaited before the tracks are replaced. */
function toPlain() {
  let changed = false;
  for (const pc of peers) {
    if (pc.signalingState === "closed") continue;
    for (const sender of pc.getSenders()) {
      const raw = sender.track && raws.get(sender.track);
      if (!raw || raw.readyState !== "live") continue;
      const c = chains.get(raw);
      const next = c ? fallback(raw, c) : raw;
      if (sender.track === next) continue;
      if (next !== raw) next.enabled = false;
      changed = true;
      void sender.replaceTrack(next).then(tell, () => {});
    }
  }
  if (changed) tell();
}

/** does some sender carry something else than it should just now? */
const misplaced = (raw: MediaStreamTrack, c: Chain) =>
  [...peers].some((pc) => pc.getSenders().some((s) => s.track && rawTrack(s.track) === raw && s.track !== (usable(c) ? c.out : fallback(raw, c))));

/** one worklet, ready to be put into a graph */
async function stage(ctx: AudioContext, part: Part, raw: MediaStreamTrack, want: Want): Promise<Stage> {
  let options: Record<string, unknown>;
  if (part === "noise") {
    if (ctx.sampleRate !== 48000) throw new Error(`sample rate ${ctx.sampleRate}`);
    files ??= await within(20000, load());
    module ??= ctx.audioWorklet.addModule(files.worklet);
    await within(10000, module);
    options = { wasm: files.wasm, alive: isIos() };
  } else {
    voiceModule ??= ctx.audioWorklet.addModule(voiceFile);
    await within(10000, voiceModule);
    options = { effect: want.effect, alive: isIos() };
  }
  const node = new AudioWorkletNode(ctx, part, { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1], channelCount: 1, channelCountMode: "explicit", processorOptions: options });
  await within(5000, new Promise<void>((ok, no) => {
    node.onprocessorerror = () => no(new Error("processor error"));
    node.port.onmessage = ({ data }) => (data.type === "ready" ? ok() : no(new Error(data.message || data.type)));
  }));
  const made: Stage = { node, beat: Date.now() };
  const broken = (why: string) => { if (isIos()) toPlain(); fail(why, part); };
  node.onprocessorerror = () => broken("processor error");
  node.port.onmessage = ({ data }) => {
    if (data.type === "beat") made.beat = Date.now();
    else if (data.type === "alive") {
      // only the last one in the line says that sound gets through all of it
      const c = chains.get(raw);
      if (!c || (c.voice ?? c.noise) !== made) return;
      c.alive = Date.now();
      if (data.heard) c.heard = c.alive;
      if (misplaced(raw, c)) void noiseRefresh();
    } else broken(data.type);
  };
  return made;
}

function stop(s: Stage) {
  s.node.port.onmessage = null;
  s.node.port.postMessage("stop");
  s.node.disconnect();
}

/** microphone -> noise removal -> effect -> the track that is sent; in one go, so nothing is heard of it */
function wire(c: Chain) {
  c.source.disconnect();
  c.noise?.node.disconnect();
  c.voice?.node.disconnect();
  let from: AudioNode = c.source;
  for (const s of [c.noise, c.voice]) if (s) { from.connect(s.node); from = s.node; }
  from.connect(c.dest);
}

/** the graph for one microphone as wanted; null while the context is held by the system (tried again later) or
 *  when nothing of it works. The track it ends in stays the same while parts come and go. */
async function chain(raw: MediaStreamTrack, want: Want): Promise<Chain | null> {
  const ctx = open();
  if (ctx.state !== "running") await within(1500, ctx.resume()).catch(() => {});
  if (ctx.state !== "running") {
    // without a tap a browser may hold it: the next one starts it
    if (typeof addEventListener === "function") addEventListener("pointerdown", () => { void noiseRefresh(); }, { once: true, capture: true });
    return null;
  }
  let c = chains.get(raw);
  const has = { noise: c?.noise, voice: c?.voice };
  for (const part of ["noise", "voice"] as const) {
    if (!(part === "noise" ? want.noise : want.effect)) has[part] = undefined;
    else if (!has[part]) {
      try { has[part] = await stage(ctx, part, raw, want); } catch (e) { fail((e as Error)?.message || "error", part); }
    }
  }
  if (!has.noise && !has.voice) return null;
  if (!c) {
    const source = ctx.createMediaStreamSource(new MediaStream([raw]));
    const dest = ctx.createMediaStreamDestination();
    dest.channelCount = 1;
    c = { source, dest, out: dest.stream.getAudioTracks()[0], effect: "", alive: 0, heard: 0 };
    raws.set(c.out, raw);
    chains.set(raw, c);
  }
  if (has.noise !== c.noise || has.voice !== c.voice) {
    const old = [c.noise !== has.noise && c.noise, c.voice !== has.voice && c.voice];
    if (has.noise && !c.noise) note("noise removal on");
    if (has.voice && !c.voice) { note("voice effect on"); c.effect = want.effect; }
    c.noise = has.noise;
    c.voice = has.voice;
    wire(c);
    for (const s of old) if (s) stop(s);
  }
  if (c.voice && c.effect !== want.effect) {
    c.effect = want.effect;
    c.voice.node.port.postMessage({ effect: want.effect });
  }
  if (c.voice && isIos() && !c.mute && typeof raw.clone === "function") {
    c.mute = raw.clone();
    c.mute.enabled = false;
    raws.set(c.mute, raw);
  }
  return c;
}

function release(raw: MediaStreamTrack, c: Chain) {
  chains.delete(raw);
  c.source.disconnect();
  if (c.noise) stop(c.noise);
  if (c.voice) stop(c.voice);
  c.out.stop();
  c.mute?.stop();
}

/** makes every sender carry what it should carry just now */
async function apply() {
  const before = noiseState();
  for (const pc of peers) if (pc.signalingState === "closed") peers.delete(pc);
  const used = new Set<MediaStreamTrack>();
  for (const pc of peers) {
    for (const sender of pc.getSenders()) {
      const now = sender.track;
      if (now?.kind !== "audio") continue;
      const raw = rawTrack(now);
      let made: Chain | null = null;
      if (wanted() && raw.readyState === "live") {
        try { made = await chain(raw, current()); } catch (e) { fail((e as Error)?.message || "error"); }
        // changed while it was loading
        const want = current();
        if (made && (!!made.noise !== want.noise || !!made.voice !== !!want.effect || (made.voice && made.effect !== want.effect))) {
          made = wanted() ? await chain(raw, want).catch(() => null) : null;
        }
      }
      if (made) used.add(raw);
      const next = !made ? raw : usable(made) ? made.out : fallback(raw, made);
      if (made && next === made.mute) next.enabled = false;
      // the call may have put another track there while this waited
      if (sender.track === now && next !== now) {
        await sender.replaceTrack(next).catch(() => {});
        // the page was hidden while that was on its way
        if (made && next === made.out && !usable(made)) await sender.replaceTrack(fallback(raw, made)).catch(() => {});
      }
    }
  }
  for (const [raw, c] of chains) if (!used.has(raw) && !testing.has(raw)) release(raw, c);
  if (context && !chains.size && !testing.size && (!peers.size || !wanted())) {
    const ctx = context;
    context = null;
    ctx.onstatechange = null;
    // The processor must have read "stop" before the context goes: closed at once, Chromium keeps both for good.
    await new Promise((ok) => setTimeout(ok, 150));
    await ctx.close().catch(() => {});
  }
  watch();
  if (noiseState() !== before || voiceLive() !== said) { said = voiceLive(); tell(); }
}

let said = false;
let tail: Promise<unknown> = Promise.resolve();
/** one change after the other */
export function noiseRefresh(): Promise<void> {
  const next = tail.then(apply).catch((e) => fail((e as Error)?.message || "error"));
  tail = next;
  return next;
}

/** while a graph runs: does sound still go through it, and in time? */
function watch() {
  const needed = peers.size > 0 && (chains.size > 0 || wanted());
  if (!needed) { clearInterval(timer); timer = undefined; return; }
  timer ??= setInterval(() => {
    const wall = Date.now();
    if (context?.state === "running" && chains.size) {
      const audio = context.currentTime;
      // twice in a row: one long gap is a computer that slept
      if (seen.wall && wall - seen.wall < 8000) seen.slow = (audio - seen.audio) * 1000 < (wall - seen.wall) * 0.8 || [...chains.values()].some((c) => [c.noise, c.voice].some((s) => s && wall - s.beat > 6000)) ? seen.slow + 1 : 0;
      seen = { wall, audio, slow: seen.slow };
      // on an iPhone the plain microphone is there within a moment anyway (guard below), and it may come back
      if (seen.slow >= 3 && !isIos()) return fail("stalled");
    } else seen = { wall: 0, audio: 0, slow: 0 };
    void noiseRefresh(); // an ended microphone, a closed connection
  }, 2000);
}

/** every connection of a call or a party passes here; returns what to call when it is done with */
export function noisePeer(pc: RTCPeerConnection): () => void {
  if (!noiseSupported()) return () => {};
  if (!peers.size) {
    failed = voiceFailed = false; // a new call or party tries again
    if (!effect && voiceRemember() && allowed()) effect = EFFECTS.find((e) => e === flag("voice")) ?? "";
  }
  peers.add(pc);
  if (isIos()) guard();
  const add = pc.addTrack;
  pc.addTrack = (track: MediaStreamTrack, ...streams: MediaStream[]) => {
    // the sender that carries the cleaned copy has this microphone already: a second one would send it twice
    const have = pc.getSenders().find((s) => s.track && s.track !== track && raws.get(s.track) === track);
    if (have) return have;
    const sender = add.call(pc, track, ...streams);
    if (track.kind === "audio" && wanted()) void noiseRefresh();
    return sender;
  };
  return () => {
    peers.delete(pc);
    if (!peers.size) unguard();
    void noiseRefresh();
  };
}

let unguard = () => {};
let guarded = false;
/** iPhone and iPad, while a call or party runs: everything that can end the sound processing puts the plain
 *  microphone back at once, and a watchdog does the same when the worklet simply goes quiet. */
function guard() {
  if (guarded || typeof document === "undefined") return;
  guarded = true;
  const session = (navigator as { audioSession?: EventTarget & { state?: string } }).audioSession;
  const leave = () => { away = true; toPlain(); };
  const back = () => {
    if (document.visibilityState !== "visible") return;
    away = false;
    noiseWake();
    void noiseRefresh();
  };
  const seeing = () => (document.visibilityState === "visible" ? back() : leave());
  const interrupted = () => (session?.state === "interrupted" ? leave() : back());
  const tap = () => { away = false; noiseWake(); };
  const on: [EventTarget | undefined, string, () => void][] = [
    [document, "visibilitychange", seeing], [document, "freeze", leave], [globalThis as unknown as EventTarget, "pagehide", leave],
    [globalThis as unknown as EventTarget, "pageshow", back], [session, "statechange", interrupted],
    [document, "pointerdown", tap], [document, "touchend", tap],
  ];
  for (const [at, name, run] of on) at?.addEventListener?.(name, run, true);
  let last = Date.now();
  const dog = setInterval(() => {
    const now = Date.now(), late = now - last > 250;
    last = now;
    // a timer that comes late means this page was busy: the signs of life are still waiting to be read
    if (late || ![...chains].some(([raw, c]) => !usable(c) && misplaced(raw, c))) return;
    toPlain();
  }, 100);
  unguard = () => {
    clearInterval(dog);
    for (const [at, name, run] of on) at?.removeEventListener?.(name, run, true);
    unguard = () => {};
    guarded = false;
    away = false;
  };
}

export interface Sample { before: Blob; after: Blob }
/** A sound test: records the microphone as it is and as it would be sent, side by side. Start it from a tap. */
export async function noiseSample(get: () => Promise<MediaStream>, done_: (s: MediaStream) => void, want: Want = { noise: true, effect: "" }, seconds = 5): Promise<Sample> {
  const ctx = open();
  if (ctx.state !== "running") void ctx.resume().catch(() => {});
  const stream = await get();
  const raw = stream.getAudioTracks()[0];
  testing.add(raw);
  try {
    const made = await chain(raw, want);
    if (!made) throw new Error("no sound processing just now");
    const record = (track: MediaStreamTrack) => {
      const rec = new MediaRecorder(new MediaStream([track])), parts: Blob[] = [];
      rec.ondataavailable = (e) => parts.push(e.data);
      const done = new Promise<Blob>((ok) => (rec.onstop = () => ok(new Blob(parts, { type: rec.mimeType }))));
      rec.start();
      return { rec, done };
    };
    const both = [record(raw), record(made.out)];
    await new Promise((ok) => setTimeout(ok, seconds * 1000));
    both.forEach((r) => r.rec.stop());
    const [before, after] = await Promise.all(both.map((r) => r.done));
    return { before, after };
  } finally {
    testing.delete(raw);
    await noiseRefresh();
    done_(stream);
  }
}
