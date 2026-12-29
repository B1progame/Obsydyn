// 1:1 calls over WebRTC (DTLS-SRTP, peer to peer). Signalling goes through the server but every
// signalling message is sealed to the peer device's key, so the server cannot swap the DTLS fingerprint.
// Signals can get lost or arrive early, so invite, accept and offer are repeated until answered.
// Several tabs of one browser are one device: only the tab that calls or answers owns the call.
import { watchCall } from "./net";
import { api, ApiError } from "./api";
import { openJson, sealJson } from "./crypto";
import { fakeStream } from "./demo/video";
import { app, friendOf, myKey, nameOf, onPush, refreshFriends, type Friend } from "./state.svelte";
import { party, toggleMute as toggleParty } from "./party.svelte";
import { announce, announceDesk, closeDesk, toast } from "./ui.svelte";
import { banner } from "./banner.svelte";
import { showEnd } from "./endcard.svelte";
import { cameraTrack, displayMedia, hideScreen, inOrder, keepFresh, repeat, restart, serial, showScreen, staleAnswer } from "./rtc";
import { closeMic, openMic, renew, watchStuck } from "./mic.svelte";
import { onNoise, voiceEnd, voiceLive } from "./noise/noise";
import { askAlone } from "./micrules";
import { micDead, onReturn, pauseReason, watchPause, type Pause } from "./phone";
import { isIos } from "./platform";
import { errText, t } from "./i18n.svelte";

export type Phase = "idle" | "out" | "in" | "connecting" | "active";

export const call = $state({
  phase: "idle" as Phase,
  peerId: "",
  video: false,
  muted: false,
  /** my camera is running; off means really off, the light goes out */
  camera: false,
  facing: "user" as "user" | "environment",
  /** the stream the other side's camera travels in: a shared screen is shown before it */
  peerCam: "",
  sharing: false,
  ringing: false,
  /** the other side switched its microphone off */
  peerMuted: false,
  /** the other side speaks with a voice effect on */
  peerVoice: false,
  /** the system took a microphone (a locked phone): mine, and theirs */
  selfPaused: "" as Pause,
  peerPaused: "" as Pause,
  /** iPhone: the microphone is silent and only a tap brings it back */
  micStuck: false,
  /** their iPhone has the page in the background: it may be asleep, so losing it is not yet the end */
  peerAway: false,
  /** the connection dropped and is being brought back */
  unstable: false,
  /** shrunk to the bar above the dock, so the chats stay usable */
  mini: false,
  local: null as MediaStream | null,
  remote: [] as MediaStream[],
  route: "" as "" | "direct" | "relay",
  notice: "",
  seconds: 0,
});

const RING_MS = 40_000;
const CONNECT_MS = 30_000;
const RECOVER_MS = 15_000;
/** how long a call is kept while the other side's phone is known to be locked or in the background */
const AWAY_MS = 120_000;

let callId = "";
let peerDevice = "";
let pc: RTCPeerConnection | null = null;
let polite = false;
let makingOffer = false;
let pendingIce: RTCIceCandidateInit[] = [];
let mic: MediaStream | null = null;
let crossedMic: MediaStream | null = null;
// the camera has a stream of its own: it comes and goes without touching the sound, and older versions show
// and drop it like a shared screen
let cam: MediaStreamTrack | null = null;
let camStream: MediaStream | null = null;
let camSenders: RTCRtpSender[] = [];
let screen: MediaStream | null = null;
let screenSenders: RTCRtpSender[] = [];
let guardTimer: ReturnType<typeof setTimeout> | undefined;
let recoverTimer: ReturnType<typeof setTimeout> | undefined;
let tick: ReturnType<typeof setInterval> | undefined;
let stops: (() => void)[] = [];
let relay = true;
let wasUp = false;
let mutedParty = false;
let offerNo = 0;
let unwatch = () => {};
const queue = serial();

const peer = (): Friend | undefined => friendOf(call.peerId);
const phase = () => call.phase as Phase;

// ---- tabs of this browser ----
const tabs = typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel("obsydyn-call");
const tabId = Math.random().toString(36).slice(2);
/** calls that another tab holds */
const elsewhere = new Map<string, string>();
const owning = () => phase() === "out" || phase() === "connecting" || phase() === "active";
const claim = () => tabs?.postMessage({ t: "own", tab: tabId, callId });
if (tabs) {
  tabs.onmessage = (e) => {
    const m = e.data;
    if (m.t === "who") { if (owning()) claim(); }
    else if (m.t === "free") elsewhere.delete(m.tab);
    else if (m.t === "own") {
      elsewhere.set(m.tab, m.callId);
      if (m.callId === callId && phase() === "in") clear(); // answered over there: stop ringing, no entry
    }
  };
  tabs.postMessage({ t: "who" });
  addEventListener("pagehide", () => tabs.postMessage({ t: "free", tab: tabId }));
}

async function send(payload: Record<string, unknown>, only?: string, over?: { peer: string; callId: string }, keepalive = false) {
  const f = over ? friendOf(over.peer) : peer();
  if (!f) return;
  const targets = only ? f.devices.filter((d) => d.id === only) : f.devices;
  const copies = targets.map((d) => ({ device: d.id, blob: sealJson(payload, myKey(), d.pub) }));
  if (!copies.length) return;
  // the server cannot read the signal; it is told only that this one rings, or gives up unanswered, so the
  // other person's phone can say "is calling" and then "missed call"
  const ring = payload.k === "invite" ? "start" : payload.k === "bye" && !only && phase() === "out" ? "end" : undefined;
  const body = { to: f.id, callId: over?.callId ?? callId, copies, ring }; // as of now: the call may be over when it leaves
  const post = () => api("POST", "/api/signal", body, undefined, keepalive);
  // one after the other, so that an offer cannot overtake the answer before it. Addresses may come in any order, and
  // a page that is leaving cannot wait
  await (payload.k === "ice" || keepalive ? post() : inOrder(f.id, post));
}
const quiet = (p: Promise<unknown>) => p.catch(() => {});

/** the other side shows that my voice is changed, for as long as it is (older versions ignore this) */
let toldVoice = false;
function tellVoice(again = false) {
  const on = voiceLive();
  if (!peerDevice || (on === toldVoice && !(again && on))) return;
  toldVoice = on;
  quiet(send({ k: "voice", on }, peerDevice));
}
onNoise(() => tellVoice());

/** why it did not work, in words that help */
const failure = () => (wasUp ? "call.lost" : relay ? "call.failed" : "call.noRoute");

function guard(ms: number, notice: () => string) {
  clearTimeout(guardTimer);
  guardTimer = setTimeout(() => {
    if (phase() === "idle" || phase() === "active") return;
    const why = notice();
    quiet(send(why === failure() ? { k: "bye", why: "path" } : { k: "bye" }, peerDevice || undefined));
    reset(why);
  }, ms);
}

function connected() {
  clearTimeout(guardTimer);
  clearTimeout(recoverTimer);
  recoverTimer = undefined;
  wasUp = true;
  call.unstable = false;
  call.phase = "active";
  tellVoice(true);
  if (!tick) tick = setInterval(() => call.seconds++, 1000);
}

/** One more try through a new path before giving up. */
function recover(after: number, since = Date.now()) {
  if (recoverTimer) return;
  call.unstable = wasUp;
  const id = callId, armed = Date.now();
  setTimeout(() => { if (callId === id && pc && pc.connectionState !== "connected") restart(pc).then((turn) => { if (turn !== undefined) relay = turn; }); }, after);
  recoverTimer = setTimeout(() => {
    recoverTimer = undefined;
    if (callId !== id) return;
    if (pc?.connectionState === "connected") return connected();
    // a timer that fires far too late means this page itself was asleep: it gets its full time now.
    // And someone whose phone is locked may well come back
    const slept = Date.now() - armed > RECOVER_MS * 2;
    if (slept || ((call.peerPaused || call.peerAway) && Date.now() - since < AWAY_MS)) return recover(0, slept ? Date.now() : since);
    quiet(send({ k: "bye", why: "path" }, peerDevice || undefined));
    reset(failure());
  }, RECOVER_MS);
}

/** Tear everything down without a trace in the call list. */
/** calls that are over here: an invitation still on its way must not make the same call ring again */
const over = new Set<string>();

function clear(notice = "") {
  if (callId) {
    if (over.size > 20) over.clear();
    over.add(callId);
  }
  clearTimeout(guardTimer);
  clearTimeout(recoverTimer);
  clearInterval(tick);
  tick = recoverTimer = undefined;
  stops.forEach((s) => s());
  stops = [];
  voiceEnd();
  toldVoice = false;
  unwatch();
  pc?.close();
  pc = null;
  offerNo = 0;
  for (const s of [screen, ...(app.demo ? [mic, ...call.remote] : [])]) s?.getTracks().forEach((x) => x.stop());
  cam?.stop();
  cam = null; camStream = null; camSenders = [];
  if (!app.demo) closeMic(mic);
  mic = null; screen = null; screenSenders = []; pendingIce = []; peerDevice = ""; callId = ""; makingOffer = false; wasUp = false;
  if (mutedParty && party.id && party.muted) toggleParty();
  mutedParty = false;
  Object.assign(call, { phase: "idle", peerId: "", muted: false, camera: false, facing: "user", peerCam: "", sharing: false, ringing: false, peerMuted: false, peerVoice: false, selfPaused: "", micStuck: false, peerPaused: "", peerAway: false, unstable: false, mini: false, local: null, remote: [], route: "", seconds: 0, notice });
  if (notice) setTimeout(() => { if (call.notice === notice) call.notice = ""; }, notice === "call.noRoute" ? 9000 : 4000);
}

/** the caller gave up while it still rang here */
function noteMissed() {
  if (phase() !== "in") return;
  announceDesk({ kind: "missed", id: "missed:" + callId, tag: "obsydyn-call:" + call.peerId, href: "#/chats/" + call.peerId, body: t("banner.missed"), name: nameOf(call.peerId) });
}

function reset(notice = "") {
  const peerId = call.peerId;
  if (peerId && phase() === "in") {
    banner({ kind: "missed", key: "call:" + peerId, who: peerId, title: nameOf(peerId), line: t("banner.missed"), href: "#/chats/" + peerId });
    if (notice === "call.ended") notice = ""; // the banner says it better
  } else if (notice === "call.ended") {
    showEnd({ kind: "call", id: peerId, name: nameOf(peerId), seconds: call.seconds });
    notice = ""; // the goodbye says it
  }
  if (peerId && phase() !== "idle") app.calls = [{ peer: peerId, at: Date.now(), missed: phase() === "in" }, ...app.calls].slice(0, 10);
  if (!app.demo && app.user) localStorage.setItem("calls:" + app.user.id, JSON.stringify(app.calls)); // missed calls survive a reload
  if (owning()) tabs?.postMessage({ t: "free", tab: tabId });
  clear(notice);
}

/** a party keeps running, but it must not hear the call */
function hushParty() {
  if (party.id && !party.muted) { toggleParty(); mutedParty = true; toast(t("call.partyMuted")); }
}

/** the system muted my microphone, or gave it back: the other side is told */
function setPaused(why: Pause) {
  if (call.selfPaused === why) return;
  call.selfPaused = why;
  if (peerDevice) quiet(send({ k: "paused", why }, peerDevice));
}
function watchPauses() {
  unwatch();
  if (!mic) { unwatch = () => {}; return; }
  const pause = watchPause(mic, (paused) => setPaused(paused ? pauseReason() : "")), stuck = watchStuck(mic, (on) => (call.micStuck = on));
  unwatch = () => { pause(); stuck(); };
}

/** A microphone that is pulled out is replaced by whatever is there now. */
function watchMic(stream: MediaStream) {
  for (const track of stream.getAudioTracks()) track.onended = async () => {
    if (mic !== stream || !askAlone(isIos())) return; // on an iPhone the button does it
    if (await renew(stream, pc ? [pc] : [], !call.muted)) { watchMic(stream); watchPauses(); }
    else toast(t("call.micGone"));
  };
}

/** The camera gets a line of its own, never the one their camera arrives on (which `addTrack` would take): when
 *  both switched on at the same moment, Chrome decoded their picture there and never showed it. */
function sendCamera(p: RTCPeerConnection) {
  camSenders = camSenders.length ? showScreen(p, camSenders, camStream!) : [p.addTransceiver(cam!, { streams: [camStream!] }).sender];
}

/** what I see of myself, and what is sent; `null` is no camera */
function showCamera(track: MediaStreamTrack | null) {
  cam = track;
  call.camera = !!track;
  if (track) {
    camStream ??= new MediaStream();
    for (const old of camStream.getTracks()) camStream.removeTrack(old);
    camStream.addTrack(track);
    // unplugged, or taken away by the system
    track.onended = () => { if (cam === track) camJob(() => setCamera(false)); };
  }
  if (!(app.demo && call.sharing)) call.local = track && new MediaStream([track]);
}

/** the camera that came with the microphone moves into its own stream */
function takeCamera(stream: MediaStream) {
  const [track] = stream.getVideoTracks();
  if (!track) return;
  stream.removeTrack(track);
  showCamera(track);
}

// one after the other: two quick taps must not leave a camera running that nobody sees
const camJob = serial();

async function setCamera(on: boolean) {
  const id = callId;
  if (!id) return;
  // an iPhone opens one camera at a time, so the old one goes first. The microphone stays as it is
  cam?.stop();
  let track: MediaStreamTrack | null = null;
  try { if (on) track = app.demo ? fakeStream(app.user!.displayName, 225).getVideoTracks()[0] : await cameraTrack(call.facing); }
  catch (e) { toast(errText(e instanceof ApiError ? e.code : "generic")); }
  if (callId !== id) return track?.stop();
  showCamera(track);
  if (!pc) return;
  // the same sender carries every later camera: a flip needs no new agreement, off and on do
  if (track) sendCamera(pc);
  else hideScreen(pc, camSenders);
}

export function toggleCamera() {
  return camJob(() => setCamera(!call.camera));
}
/** front or back, on a phone */
export function flipCamera() {
  return camJob(async () => {
    if (!call.camera) return;
    call.facing = call.facing === "user" ? "environment" : "user";
    await setCamera(true);
  });
}

/** my description, with the name of the camera's stream */
const describe = (p: RTCPeerConnection, n: unknown) => send({ k: "sdp", d: p.localDescription!.toJSON(), n, cam: camStream?.id }, peerDevice);

/** the button "turn the microphone back on" */
export async function renewCallMic() {
  const stream = mic;
  if (!stream) return;
  if (!(await renew(stream, pc ? [pc] : [], !call.muted))) return toast(t("call.micGone"));
  if (mic !== stream) return;
  call.micStuck = false;
  watchMic(stream);
  watchPauses();
  setPaused("");
}

async function makePc() {
  const ice = await api("GET", "/api/ice");
  relay = ice.turn !== false;
  const p = watchCall(new RTCPeerConnection({ iceServers: ice.iceServers }));
  pc = p;
  stops.push(keepFresh(p));
  p.onicecandidate = (e) => { if (e.candidate) quiet(send({ k: "ice", c: e.candidate.toJSON() }, peerDevice)); };
  p.ontrack = (e) => {
    const s = e.streams[0];
    if (!s) return;
    // a new list even for a known stream, so the page notices a picture that came back
    call.remote = call.remote.some((x) => x.id === s.id) ? call.remote.map((x) => (x.id === s.id ? s : x)) : [...call.remote, s];
    s.onremovetrack = () => { call.remote = s.getTracks().length ? [...call.remote] : call.remote.filter((x) => x.id !== s.id); };
  };
  p.onconnectionstatechange = () => {
    if (p !== pc) return;
    if (p.connectionState === "connected") {
      connected();
      p.getStats().then((st) => {
        st.forEach((r) => {
          if (r.type === "candidate-pair" && r.state === "succeeded" && r.nominated) {
            call.route = st.get(r.localCandidateId)?.candidateType === "relay" ? "relay" : "direct";
          }
        });
      }).catch(() => {});
    } else if (p.connectionState === "failed") recover(0);
    else if (p.connectionState === "disconnected") recover(3000);
    else if (p.connectionState === "closed" && phase() !== "idle") reset();
  };
  p.onnegotiationneeded = async () => {
    try {
      makingOffer = true;
      offerNo++;
      await p.setLocalDescription();
      await describe(p, offerNo);
    } catch { /* the repeat below sends it again */ } finally { makingOffer = false; }
  };
  for (const x of mic?.getTracks() ?? []) p.addTrack(x, mic!);
  if (cam) sendCamera(p);
  stops.push(repeat(() => { if (p.signalingState === "have-local-offer") quiet(describe(p, offerNo)); }, () => p !== pc, 3000, Infinity));
  return p;
}

export async function startCall(friendId: string, video: boolean) {
  if (phase() !== "idle" || !friendOf(friendId)) return;
  if (elsewhere.size) return toast(t("call.otherTab"));
  callId = crypto.randomUUID().replace(/-/g, "").slice(0, 20);
  Object.assign(call, { phase: "out", peerId: friendId, video, notice: "" });
  const id = callId;
  claim();
  if (app.demo) return demoConnect(id, video);
  hushParty();
  try {
    // a friend may have signed in on a new device since the list was loaded: invite every current one
    // (the microphone is asked for first, straight from the tap: an iPhone asks more often without one)
    const list = quiet(refreshFriends());
    const stream = await openMic(video);
    if (callId === id) await list;
    if (callId !== id) return closeMic(stream);
    mic = stream;
    watchMic(stream);
    watchPauses();
    if (video && !stream.getVideoTracks().length) toast(t("call.noCamera"));
    takeCamera(stream);
    polite = false;
    guard(RING_MS, () => "call.noAnswer");
    await send({ k: "invite", video });
    stops.push(repeat(() => quiet(send({ k: "invite", video })), () => callId !== id || phase() !== "out" || call.ringing));
  } catch (e) {
    if (callId !== id) return;
    reset(e instanceof ApiError && e.code === "media_denied" ? "call.mediaDenied" : e instanceof ApiError && e.code === "media_missing" ? "call.mediaMissing" : "err.generic");
  }
}

export async function acceptCall() {
  if (phase() !== "in") return;
  closeDesk("obsydyn-call:" + call.peerId);
  call.phase = "connecting";
  const id = callId;
  claim();
  hushParty();
  try {
    const stream = await openMic(call.video);
    if (callId !== id) return closeMic(stream);
    mic = stream;
    watchMic(stream);
    watchPauses();
    if (call.video && !stream.getVideoTracks().length) toast(t("call.noCamera"));
    takeCamera(stream);
    polite = true;
    guard(CONNECT_MS, failure);
    await send({ k: "accept" }, peerDevice);
    stops.push(repeat(() => quiet(send({ k: "accept" }, peerDevice)), () => callId !== id || !!pc?.remoteDescription));
  } catch (e) {
    await quiet(send({ k: "decline" }, peerDevice));
    reset(e instanceof ApiError && e.code === "media_denied" ? "call.mediaDenied" : e instanceof ApiError && e.code === "media_missing" ? "call.mediaMissing" : "err.generic");
  }
}

export async function declineCall() {
  claim(); // the other tabs stop ringing too
  closeDesk("obsydyn-call:" + call.peerId);
  await quiet(send({ k: "decline" }, peerDevice));
  call.phase = "connecting"; // declined on purpose, not a missed call
  reset();
}

export async function hangup() {
  if (phase() === "idle") return; // a second tap
  // sent first (it needs to know who), but not waited for: microphone and camera go off at this very tap
  const bye = app.demo ? Promise.resolve() : send({ k: "bye" }, peerDevice || undefined);
  reset("call.ended");
  await quiet(bye);
}

export function toggleMute() {
  call.muted = !call.muted;
  mic?.getAudioTracks().forEach((x) => (x.enabled = !call.muted));
  if (!app.demo && peerDevice) quiet(send({ k: "mute", on: call.muted }, peerDevice));
}

export async function toggleShare() {
  if (call.sharing) return stopShare();
  if (app.demo) { screen = fakeStream("", 205, true); call.local = screen; call.sharing = true; return; }
  if (!pc) return;
  const stream = await displayMedia();
  if (!stream || !pc) return stream?.getTracks().forEach((x) => x.stop());
  screen = stream;
  screenSenders = showScreen(pc, screenSenders, stream);
  stream.getVideoTracks()[0].onended = () => { if (screen === stream) stopShare(); };
  call.sharing = true;
}

function stopShare() {
  if (pc) hideScreen(pc, screenSenders);
  screen?.getTracks().forEach((x) => x.stop());
  screen = null;
  call.sharing = false;
  if (app.demo) showCamera(cam);
}

/** No camera, no connection: the call screen with a generated picture. */
function demoConnect(id: string, video: boolean) {
  const step = (ms: number, job: () => void) => setTimeout(() => { if (callId === id) job(); }, ms);
  step(700, () => (call.ringing = true));
  step(1800, () => (call.phase = "connecting"));
  step(2600, () => {
    if (video) showCamera(fakeStream(app.user!.displayName, 225).getVideoTracks()[0]);
    call.remote = video ? [fakeStream(nameOf(call.peerId), 265)] : [];
    call.route = "direct";
    connected();
  });
}

async function onSignal(m: any) {
  if (m.toDevice !== app.deviceId) return;
  let f = friendOf(m.from);
  let d = f?.devices.find((x) => x.id === m.fromDevice);
  if (!d) { await refreshFriends(); f = friendOf(m.from); d = f?.devices.find((x) => x.id === m.fromDevice); }
  if (!f || !d) return;
  let p: any;
  try { p = openJson(m.blob, myKey(), d.pub); } catch { return; }

  if (p.k === "invite") {
    if (over.has(m.callId)) return;
    const to = { peer: f.id, callId: m.callId };
    if (m.callId === callId) { if (phase() === "in") await quiet(send({ k: "ringing" }, m.fromDevice, to)); return; }
    if (elsewhere.size) return; // the tab with the call answers for this device
    // both rang each other at once: one call comes out of it, the one of the smaller user id
    const crossed = phase() === "out" && call.peerId === f.id && !pc;
    if (crossed) {
      if (app.user!.id < f.id) return;
      stops.forEach((s) => s());
      stops = [];
      clearTimeout(guardTimer);
      // the camera goes at once; the microphone stays open until the answering side has its copy
      cam?.stop();
      cam = null; camStream = null; call.camera = false;
      crossedMic = mic;
      mic = null;
      tabs?.postMessage({ t: "free", tab: tabId });
    } else if (phase() !== "idle") { await quiet(send({ k: "busy" }, m.fromDevice, to)); return; }
    callId = m.callId; peerDevice = m.fromDevice;
    Object.assign(call, { phase: "in", peerId: f.id, video: !!p.video, ringing: false, local: null, notice: "" });
    if (crossed) { await acceptCall(); closeMic(crossedMic); crossedMic = null; return; }
    guard(RING_MS + 5000, () => { noteMissed(); return ""; });
    announce(t(p.video ? "call.incomingVideo" : "call.incoming", { name: f.displayName }),
      { kind: "call", id: "call:" + m.callId, tag: "obsydyn-call:" + f.id, href: "#/chats/" + f.id, body: t("preview.call"), name: f.displayName });
    await quiet(send({ k: "ringing" }, m.fromDevice, to));
    return;
  }
  if (m.callId !== callId || call.peerId !== f.id) return;
  if (p.k === "ringing") { if (phase() === "out") call.ringing = true; return; }
  if (p.k === "accept") {
    if (phase() === "out" && !pc) {
      peerDevice = m.fromDevice;
      call.phase = "connecting";
      guard(CONNECT_MS, failure);
      // the other devices of this friend stop ringing
      for (const other of f.devices.filter((x) => x.id !== m.fromDevice)) await quiet(send({ k: "bye" }, other.id));
      try { await makePc(); } catch { reset("err.generic"); }
    }
    return;
  }
  // before anyone has accepted, "no" may come from any of the friend's devices
  if (phase() === "out" && !peerDevice && (p.k === "decline" || p.k === "busy")) {
    for (const other of f.devices.filter((x) => x.id !== m.fromDevice)) await quiet(send({ k: "bye" }, other.id));
    return reset(p.k === "decline" ? "call.declined" : "call.busy");
  }
  if (m.fromDevice !== peerDevice) return;
  if (p.k === "bye") noteMissed();
  if (p.k === "decline" || p.k === "bye") return reset(p.k === "decline" ? "call.declined" : p.why === "path" ? failure() : "call.ended"); // both give up at about the same time: whoever is second still learns why
  if (p.k === "busy") return reset("call.busy");
  if (p.k === "mute") { call.peerMuted = !!p.on; return; }
  if (p.k === "voice") { call.peerVoice = p.on === true; return; }
  if (p.k === "paused") { call.peerPaused = p.why === "locked" || p.why === "system" ? p.why : ""; return; }
  if (p.k === "away") { call.peerAway = !!p.on; return; }
  if (phase() === "in") return; // nothing to connect before this tab has answered
  if (p.k === "sdp") {
    if (!pc) { try { await makePc(); } catch { return reset("err.generic"); } }
    const desc: RTCSessionDescriptionInit = p.d;
    if (typeof p.cam === "string") call.peerCam = p.cam;
    if (desc.type === "answer" && (pc!.signalingState !== "have-local-offer" || staleAnswer(p.n, offerNo))) return; // repeated or old answer
    if (desc.type === "offer" && pc!.remoteDescription?.sdp === desc.sdp && pc!.localDescription) {
      await describe(pc!, p.n); // our answer got lost
      return;
    }
    const collision = desc.type === "offer" && (makingOffer || pc!.signalingState !== "stable");
    if (collision && !polite) return;
    await pc!.setRemoteDescription(desc);
    for (const c of pendingIce.splice(0)) await quiet(pc!.addIceCandidate(c));
    if (desc.type === "offer") {
      await pc!.setLocalDescription();
      await describe(pc!, p.n);
    }
    return;
  }
  if (p.k === "ice") {
    // one that belongs to a description still on its way waits for it instead of being lost
    try {
      if (!pc?.remoteDescription) throw 0;
      await pc.addIceCandidate(p.c);
    } catch { if (pendingIce.length < 60) pendingIce.push(p.c); }
  }
}

onPush((m) => { if (m.type === "signal") queue(() => onSignal(m)); });
if (typeof addEventListener === "function") {
  addEventListener("online", () => { if (pc) restart(pc); });
  // closing or reloading the page ends the call for the other side at once; a page only put to sleep keeps it
  addEventListener("pagehide", (e) => { if (!e.persisted && owning() && !app.demo) quiet(send({ k: "bye" }, peerDevice || undefined, undefined, true)); });
}
if (typeof document !== "undefined") document.addEventListener("visibilitychange", () => {
  if (isIos() && peerDevice && owning() && !app.demo) quiet(send({ k: "away", on: document.visibilityState === "hidden" }, peerDevice, undefined, true));
});
onReturn(async (away) => {
  if (!pc || app.demo) return;
  if (askAlone(isIos()) && mic && (await micDead(mic)) && mic && pc && (await renew(mic, [pc], !call.muted))) { watchMic(mic); watchPauses(); setPaused(""); }
  if (pc && (away > 10_000 || pc.connectionState !== "connected")) restart(pc);
});
