// Small pieces shared by calls and parties.
import { api, ApiError } from "./api";
import { audioSession } from "./phone";
import { relayGuard, relayServers } from "./relay";
import { note } from "./miclog";
import { noisePeer, noiseRefresh, rawTrack } from "./noise/noise";

/** Run handlers one after the other: two signals must never set up the same connection twice. */
export function serial() {
  let tail: Promise<unknown> = Promise.resolve();
  return <T>(job: () => Promise<T>): Promise<T | undefined> => {
    const next = tail.then(job).catch((e) => { console.warn("signal", e instanceof Error ? e.message : e); return undefined; });
    tail = next;
    return next;
  };
}

/** Descriptions for one person leave one after the other: an offer that overtakes the answer before it is turned
 *  away, and the picture then waits for the next repeat. One that hangs holds the others up for 3 s at most. */
const lines = new Map<string, Promise<unknown>>();
export function inOrder<T>(to: string, post: () => Promise<T>): Promise<T> {
  const before = lines.get(to);
  const mine = before ? Promise.race([before, new Promise((r) => setTimeout(r, 3000))]).then(post) : post();
  const done = mine.then(() => {}, () => {}).then(() => { if (lines.get(to) === done) lines.delete(to); });
  lines.set(to, done);
  return mine;
}

/** Repeat a send until `done`, so one lost frame does not lose the call. */
export function repeat(send: () => unknown, done: () => boolean, every = 3000, tries = 12): () => void {
  let n = 0;
  const id = setInterval(() => {
    if (done() || ++n > tries) return clearInterval(id);
    send();
  }, every);
  return () => clearInterval(id);
}

/** how every request went, for the microphone log */
async function asked<T>(what: string, run: () => Promise<T>): Promise<T> {
  note(`${what} asked ${navigator.userActivation && !navigator.userActivation.isActive ? "without" : "with"} a tap`);
  const at = Date.now();
  try {
    const result = await run();
    note(`${what} granted after ${Date.now() - at} ms`);
    return result;
  } catch (e) {
    note(`${what} refused after ${Date.now() - at} ms (${(e as Error)?.name ?? "error"})`);
    throw e;
  }
}

/** Microphone, and the camera if asked for. Without a usable camera the call goes on with sound only. */
export async function userMedia(video: boolean): Promise<MediaStream> {
  const audio = { echoCancellation: true, noiseSuppression: true };
  audioSession(true); // before the microphone opens, so a phone treats this as a call
  try {
    return await asked(video ? "microphone and camera" : "microphone", () => navigator.mediaDevices.getUserMedia({ audio, video: video ? { width: 1280, height: 720 } : false }));
  } catch (first) {
    if (video) try { return await asked("microphone", () => navigator.mediaDevices.getUserMedia({ audio })); } catch { /* the microphone is the problem */ }
    throw new ApiError(0, (first as Error)?.name === "NotFoundError" ? "media_missing" : "media_denied");
  }
}

/** Only the camera, for someone who is already talking. The microphone is not touched: asking for it again would
 *  show the question again and, on an iPhone, silence the one that runs. */
export async function cameraTrack(facing: "user" | "environment"): Promise<MediaStreamTrack> {
  try {
    return (await asked("camera", () => navigator.mediaDevices.getUserMedia({ video: { width: 1280, height: 720, facingMode: facing } }))).getVideoTracks()[0];
  } catch (e) { throw new ApiError(0, (e as Error)?.name === "NotFoundError" ? "camera_missing" : "camera_denied"); }
}

/** The browser still lets the user choose; these hints steer towards a single window. */
export async function displayMedia(): Promise<MediaStream | null> {
  try {
    return await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 30, displaySurface: "window" }, audio: false, monitorTypeSurfaces: "exclude" } as any);
  } catch { return null; }
}
export const canShare = () => typeof navigator !== "undefined" && !!navigator.mediaDevices?.getDisplayMedia;

/** The same sender carries every later share, so the session description does not grow with each one. */
export function showScreen(pc: RTCPeerConnection, senders: RTCRtpSender[], stream: MediaStream): RTCRtpSender[] {
  const track = stream.getVideoTracks()[0];
  const spare = senders[0];
  const transceiver = spare && pc.getTransceivers().find((x) => x.sender === spare);
  if (!transceiver) return [pc.addTrack(track, stream)];
  spare.replaceTrack(track).catch(() => {});
  spare.setStreams?.(stream);
  transceiver.direction = "sendrecv";
  return senders;
}
export function hideScreen(pc: RTCPeerConnection, senders: RTCRtpSender[]) {
  for (const s of senders) {
    const transceiver = pc.getTransceivers().find((x) => x.sender === s);
    s.replaceTrack(null).catch(() => {});
    if (transceiver) try { transceiver.direction = "recvonly"; } catch { /* closed */ }
  }
}

/** An answer only counts for the offer it was made for: a late copy of an earlier one is not for this offer. */
export const staleAnswer = (echo: unknown, offer: number) => typeof echo === "number" && echo !== offer;

/** A new path, with relay addresses asked for just now: the old ones may have run out, or a relay may only
 *  have been set up meanwhile. Returns whether there is a relay (undefined: could not ask). */
export async function restart(pc: RTCPeerConnection): Promise<boolean | undefined> {
  let turn: boolean | undefined;
  try {
    const ice = await relayServers(pc);
    pc.setConfiguration({ iceServers: ice.iceServers });
    turn = ice.turn;
  } catch { /* no network just now: the new path is tried with what is there */ }
  if (pc.signalingState !== "closed") pc.restartIce();
  return turn;
}

/** A microphone that stayed silent or ended (a phone that was locked) is asked for again and put in place. */
export async function renewMic(stream: MediaStream, pcs: RTCPeerConnection[], enabled: boolean, get = async () => (await userMedia(false)).getAudioTracks()[0]): Promise<boolean> {
  const old = stream.getAudioTracks()[0];
  if (!old) return false;
  let next: MediaStreamTrack;
  try { next = await get(); } catch { return false; }
  next.enabled = enabled;
  for (const pc of pcs) await pc.getSenders().find((s) => rawTrack(s.track) === old)?.replaceTrack(next).catch(() => {});
  old.stop();
  stream.removeTrack(old);
  stream.addTrack(next);
  void noiseRefresh();
  return true;
}

/** Relay only when the direct way fails, renewed while the call runs, reported when it ends (relay.ts). */
/** Also where strong noise removal learns of the connection (noise/noise.ts). */
export const keepFresh = (pc: RTCPeerConnection): (() => void) => {
  const guard = relayGuard(pc), noise = noisePeer(pc);
  return () => { guard(); noise(); };
};
