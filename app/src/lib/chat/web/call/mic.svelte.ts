// The one microphone. Calls and parties take it from here: while one is open it is copied instead of asked
// for again, and on an iPhone it is never asked for without a tap (every request can bring the question back).
import { cameraTrack, renewMic, userMedia } from "./rtc";
import { iosApp, isIos, isStandalone } from "./platform";
import { audioSession } from "./phone";
import { holdAddress } from "./route.svelte";
import { note, noteStart } from "./miclog";
import { health, keepIt, reusable } from "./micrules";
import { setNoiseAccount } from "./noise/noise";
import { app } from "./state.svelte";

setNoiseAccount(() => app.user?.id);

const held = new Set<MediaStreamTrack>();
let kept: MediaStreamTrack | null = null;
let asking: Promise<unknown> | null = null;

// in the iPhone app the address stays as it is while the microphone is open (route.svelte.ts)
const changed = () => holdAddress(iosApp() && (held.size > 0 || !!kept));

function hold(track: MediaStreamTrack) {
  held.add(track);
  track.addEventListener?.("mute", () => note("track muted by the system"));
  track.addEventListener?.("unmute", () => note("track unmuted"));
  track.addEventListener?.("ended", () => note("track ended"));
}

export const keep = $state({ on: typeof localStorage !== "undefined" && localStorage.getItem("mic.keep") === "1" });
export function setKeep(on: boolean) {
  keep.on = on;
  if (on) localStorage.setItem("mic.keep", "1");
  else { localStorage.removeItem("mic.keep"); dropKept(); }
}
export function dropKept() {
  if (!kept) return;
  kept.stop();
  kept = null;
  note("kept microphone closed");
  changed();
}

/** Microphone, and the camera if asked for. Straight from a tap whenever it has to ask. */
export async function openMic(video: boolean): Promise<MediaStream> {
  while (asking) await asking.catch(() => {});
  const have = reusable([kept, ...held]);
  if (have) {
    const track = have === kept ? have : have.clone();
    if (kept && have !== kept) kept.stop();
    kept = null;
    track.enabled = true;
    note("open microphone used again, not asked");
    hold(track);
    changed();
    const stream = new MediaStream([track]);
    if (video) try { stream.addTrack(await cameraTrack("user")); } catch { /* voice only, as when there is no camera */ }
    return stream;
  }
  const request = userMedia(video);
  asking = request;
  try {
    const stream = await request;
    stream.getAudioTracks().forEach(hold);
    changed();
    return stream;
  } finally { asking = null; }
}

/** A call or a party is done with its stream. */
export function closeMic(stream: MediaStream | null) {
  for (const track of stream?.getTracks() ?? []) {
    if (track.kind !== "audio") { track.stop(); continue; }
    held.delete(track);
    if (keepIt({ wanted: keep.on, iosApp: iosApp(), visible: document.visibilityState === "visible", othersHeld: held.size, alreadyKept: !!kept, live: track.readyState === "live" })) {
      track.enabled = false; // open, and connected to nothing
      kept = track;
      note("microphone kept ready (off)");
    } else track.stop();
  }
  changed();
}

/** A new track in place of a silent or ended one. Another open one is copied before the system is asked. */
async function freshTrack(old: MediaStreamTrack): Promise<MediaStreamTrack> {
  const other = reusable([...held].filter((x) => x !== old && !x.muted));
  if (other) return other.clone();
  return (await userMedia(false)).getAudioTracks()[0];
}

const renewing = new WeakMap<MediaStream, Promise<boolean>>();
/** One renewal at a time: two taps are still one question. */
export function renew(stream: MediaStream, pcs: RTCPeerConnection[], enabled: boolean): Promise<boolean> {
  let job = renewing.get(stream);
  if (!job) {
    job = (async () => {
      const old = stream.getAudioTracks()[0];
      if (!old) return false;
      const ok = await renewMic(stream, pcs, enabled, () => freshTrack(old));
      if (ok) { held.delete(old); stream.getAudioTracks().forEach(hold); changed(); }
      return ok;
    })().finally(() => renewing.delete(stream));
    renewing.set(stream, job);
  }
  return job;
}

/** how long the system gets to give the microphone back by itself */
export const WAIT_MS = 4000;

/** iPhone: says when only a tap brings the microphone back, and takes it back once it delivers again. */
export function watchStuck(stream: MediaStream, stuck: (on: boolean) => void): () => void {
  if (!isIos()) return () => {};
  const track = stream.getAudioTracks()[0];
  if (!track) return () => {};
  let timer: ReturnType<typeof setTimeout> | undefined;
  const check = () => {
    clearTimeout(timer);
    if (health(track) === "fine") return stuck(false);
    if (document.visibilityState !== "visible") return;
    // harmless, and sometimes enough: say again what kind of sound this is, and play the others again
    audioSession(false);
    audioSession(true);
    document.querySelectorAll("audio").forEach((a) => a.play?.().catch(() => {}));
    timer = setTimeout(() => { if (health(track) !== "fine") { note("still silent: waiting for a tap"); stuck(true); } }, WAIT_MS);
  };
  const events = ["mute", "unmute", "ended"];
  for (const e of events) track.addEventListener(e, check);
  document.addEventListener("visibilitychange", check);
  check();
  return () => {
    clearTimeout(timer);
    for (const e of events) track.removeEventListener(e, check);
    document.removeEventListener("visibilitychange", check);
  };
}

if (typeof document !== "undefined" && typeof navigator !== "undefined") {
  noteStart(navigator.userAgent, typeof matchMedia === "function" && isStandalone());
  document.addEventListener("visibilitychange", () => {
    note(document.visibilityState === "hidden" ? "page hidden" : "page visible");
    // in the background the orange dot would stay for nothing
    if (document.visibilityState === "hidden") dropKept();
  });
  addEventListener("pagehide", dropKept);
}
