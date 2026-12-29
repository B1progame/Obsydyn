// Party rooms for up to five: every pair has its own WebRTC connection (mesh). Signals are sealed
// to the other member's device and travel through the Durable Object.
import { watchCall } from "./net";
import { api, ApiError } from "./api";
import { openJson, sealJson } from "./crypto";
import { fakeStream } from "./demo/video";
import { app, myKey, nameOf, onPush } from "./state.svelte";
import { announce, toast } from "./ui.svelte";
import { banner } from "./banner.svelte";
import { showEnd } from "./endcard.svelte";
import { cameraTrack, displayMedia, hideScreen, inOrder, keepFresh, repeat, restart, serial, showScreen, staleAnswer } from "./rtc";
import { closeMic, openMic, renew, watchStuck } from "./mic.svelte";
import { onNoise, voiceEnd, voiceLive } from "./noise/noise";
import { askAlone } from "./micrules";
import { isIos } from "./platform";
import { micDead, onReturn, pauseReason, watchPause, type Pause } from "./phone";
import { t, errText } from "./i18n.svelte";

export interface Member { id: string; username: string; displayName: string; joined: boolean; deviceId: string; pub: string }
export interface Room { id: string; host: string; members: Member[] }

export const party = $state({
  rooms: [] as Room[],
  /** the room I am in */
  id: "",
  muted: false,
  /** my camera is running; off means really off, the light goes out */
  camera: false,
  facing: "user" as "user" | "environment",
  /** the others who have their camera off: by user id */
  dark: {} as Record<string, boolean>,
  sharing: false,
  busy: false,
  local: null as MediaStream | null,
  streams: {} as Record<string, MediaStream[]>,
  state: {} as Record<string, string>,
  /** nobody reachable and no relay: says why */
  noRoute: false,
  /** the system took someone's microphone (a locked phone): by user id, and my own */
  paused: {} as Record<string, Pause>,
  selfPaused: "" as Pause,
  /** who speaks with a voice effect on: by user id */
  voiced: {} as Record<string, boolean>,
  /** iPhone: my microphone is silent and only a tap brings it back */
  micStuck: false,
});

export const room = () => party.rooms.find((r) => r.id === party.id);

interface Peer {
  pc: RTCPeerConnection;
  device: string;
  making: boolean;
  /** something came back from them since we connected */
  heard: boolean;
  ice: RTCIceCandidateInit[];
  /** this connection's random name, and the one on the other side: a new one there means they started over */
  me: string;
  them: string;
  old: Set<string>;
  /** my offers are numbered; an answer repeats the number of the offer it answers */
  offer: number;
  reply?: number;
  screen: RTCRtpSender[];
  cam?: RTCRtpSender;
  stop: () => void;
}
const peers = new Map<string, Peer>();
let mic: MediaStream | null = null;
let screen: MediaStream | null = null;
let unwatch = () => {};
/** several tabs are one device: only the one that joined last holds the seat */
const tabs = typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel("obsydyn-party");
const queue = serial();
const quiet = (p: Promise<unknown>) => p.catch(() => {});

/** answers can overtake each other: each question has a number, and an older answer never replaces a newer one */
let asked = 0, applied = 0;
/** the first question that can know about the seat I took; until its answer is here, the list says nothing about me */
let seatFrom = 0;
export async function loadParties() {
  const n = ++asked, { parties } = await api("GET", "/api/party");
  if (n < applied) return;
  applied = n;
  party.rooms = parties;
}

const memberOf = (userId: string) => room()?.members.find((m) => m.id === userId && m.joined);

async function send(userId: string, payload: Record<string, unknown>) {
  const m = memberOf(userId);
  if (!m || !party.id) return;
  const path = `/api/party/${party.id}/signal`, blob = sealJson({ ...payload, p: party.id, me: peers.get(userId)?.me }, myKey(), m.pub);
  const post = () => api("POST", path, { to: userId, blob });
  await (payload.k === "ice" ? post() : inOrder(userId, post));
}

function drop(userId: string) {
  const p = peers.get(userId);
  if (!p) return;
  p.stop();
  p.pc.close();
  peers.delete(userId);
  delete party.streams[userId];
  delete party.state[userId];
  delete party.paused[userId];
  delete party.voiced[userId];
  delete party.dark[userId];
}

async function connect(m: Member, initiate: boolean): Promise<Peer> {
  const have = peers.get(m.id);
  if (have && have.device === m.deviceId) return have;
  const old = have?.old ?? new Set<string>();
  drop(m.id);
  const ice = await api("GET", "/api/ice");
  const pc = watchCall(new RTCPeerConnection({ iceServers: ice.iceServers }));
  const p: Peer = { pc, device: m.deviceId, making: false, heard: false, ice: [], me: Math.random().toString(36).slice(2, 10), them: "", old, offer: 0, screen: [], stop: () => {} };
  peers.set(m.id, p);
  party.state[m.id] = "connecting";
  pc.onicecandidate = (e) => { if (e.candidate) quiet(send(m.id, { k: "ice", c: e.candidate.toJSON() })); };
  pc.ontrack = (e) => {
    const s = e.streams[0];
    if (!s) return;
    const list = party.streams[m.id] ?? [];
    // a new list even for a known stream: a camera that is switched on later joins the stream of the voice
    party.streams[m.id] = list.some((x) => x.id === s.id) ? [...list] : [...list, s];
    s.onremovetrack = () => { if (!s.getTracks().length) party.streams[m.id] = (party.streams[m.id] ?? []).filter((x) => x.id !== s.id); };
  };
  pc.onconnectionstatechange = () => {
    party.state[m.id] = pc.connectionState === "connected" ? "connected" : "connecting";
    if (pc.connectionState === "connected") party.noRoute = false;
    if (pc.connectionState === "connected" && voiceLive()) quiet(send(m.id, { k: "voice", on: true }));
    if (pc.connectionState === "failed") restart(pc);
    else if (pc.connectionState === "disconnected") setTimeout(() => { if (pc.connectionState === "disconnected") restart(pc); }, 3000);
  };
  pc.onnegotiationneeded = async () => {
    // the side that was already there answers the first offer; later changes (screen share) come from anyone
    if (!initiate && !pc.remoteDescription) return;
    try {
      p.making = true;
      p.offer++;
      await pc.setLocalDescription();
      await send(m.id, { k: "sdp", d: pc.localDescription!.toJSON(), n: p.offer, cam: party.camera });
    } catch { /* repeated below */ } finally { p.making = false; }
  };
  const fresh = keepFresh(pc);
  // still not through after a while: say so instead of "connecting" for ever
  const late = setTimeout(async () => {
    if (pc.connectionState === "connected" || pc.connectionState === "closed") return;
    // nothing ever came back: their page is closed or asleep, which is not a matter of the network
    party.state[m.id] = p.heard ? "noroute" : "silent";
    const turn = await restart(pc);
    if (p.heard && (turn ?? ice.turn !== false) === false && (pc.connectionState as string) !== "connected") party.noRoute = true;
  }, 20_000);
  const again = repeat(() => { if (pc.signalingState === "have-local-offer") quiet(send(m.id, { k: "sdp", d: pc.localDescription!.toJSON(), n: p.offer, cam: party.camera })); }, () => pc.connectionState === "closed", 4000, Infinity);
  p.stop = () => { again(); fresh(); clearTimeout(late); };
  if (initiate) addTracks(p);
  return p;
}

function addTracks(p: Peer) {
  const have = new Set(p.pc.getSenders().map((s) => s.track?.id));
  for (const x of mic?.getTracks() ?? []) {
    if (have.has(x.id)) continue;
    const sender = p.pc.addTrack(x, mic!);
    if (x.kind === "video") p.cam = sender;
  }
  if (screen && !screen.getTracks().some((x) => have.has(x.id))) p.screen = showScreen(p.pc, p.screen, screen);
}

async function onSignal(msg: any) {
  if (msg.partyId !== party.id || msg.toDevice !== app.deviceId) return;
  let m = memberOf(msg.from);
  if (!m || m.deviceId !== msg.fromDevice) { await loadParties(); m = memberOf(msg.from); }
  if (!m || m.deviceId !== msg.fromDevice) return;
  let s: any;
  try { s = openJson(msg.blob, myKey(), m.pub); } catch { return; }
  if (s.p !== party.id) return;
  let p = await connect(m, false);
  if (typeof s.me === "string") {
    if (p.old.has(s.me)) return; // left over from a connection they have replaced
    if (p.them && p.them !== s.me) {
      // they reloaded or built a new one: ours belongs to the old one and would never connect
      p.old.add(p.them);
      const old = p.old;
      drop(m.id);
      p = await connect(m, false);
      p.old = old;
    }
    p.them = s.me;
  }
  p.heard = true;
  if (party.state[m.id] === "silent") party.state[m.id] = "connecting";
  if (s.k === "ice") {
    // one that belongs to a description still on its way waits for it instead of being lost
    try {
      if (!p.pc.remoteDescription) throw 0;
      await p.pc.addIceCandidate(s.c);
    } catch { if (p.ice.length < 60) p.ice.push(s.c); }
    return;
  }
  if (s.k === "paused") { party.paused[m.id] = s.why === "locked" || s.why === "system" ? s.why : ""; return; }
  if (s.k === "cam") { party.dark[m.id] = s.on !== true; return; }
  if (s.k === "voice") { party.voiced[m.id] = s.on === true; return; }
  if (s.k !== "sdp") return;
  if (typeof s.cam === "boolean") party.dark[m.id] = !s.cam;
  const desc: RTCSessionDescriptionInit = s.d;
  if (desc.type === "answer" && (p.pc.signalingState !== "have-local-offer" || staleAnswer(s.n, p.offer))) return;
  if (desc.type === "offer" && p.pc.remoteDescription?.sdp === desc.sdp && p.pc.localDescription) {
    await send(msg.from, { k: "sdp", d: p.pc.localDescription.toJSON(), n: s.n, cam: party.camera });
    return;
  }
  const polite = app.user!.id < msg.from;
  if (desc.type === "offer" && (p.making || p.pc.signalingState !== "stable") && !polite) return;
  await p.pc.setRemoteDescription(desc);
  for (const c of p.ice.splice(0)) await quiet(p.pc.addIceCandidate(c));
  if (desc.type === "offer") {
    addTracks(p);
    await p.pc.setLocalDescription();
    await send(msg.from, { k: "sdp", d: p.pc.localDescription!.toJSON(), n: s.n, cam: party.camera });
  }
}

/** my seat is held by another of my devices (the party went on in Safari) */
const movedAway = () => {
  const mine = room()?.members.find((m) => m.id === app.user?.id);
  return !app.demo && !!mine?.joined && !!mine.deviceId && mine.deviceId !== app.deviceId;
};
/** let go here without telling the server: "leave" would take the other device's seat too */
function handedOver() {
  cleanup();
  toast(t("safari.moved"));
}
/** "Continue in Safari" was tapped: the seat stays until Safari has taken it */
let moving = false;
export const movingOut = () => { moving = true; };

/** Forget people who left; if the room is gone, tear everything down. */
function prune() {
  if (!party.id || applied < seatFrom) return;
  const r = room();
  if (!r || !r.members.some((m) => m.id === app.user?.id && m.joined)) { goodbye(); return cleanup(); }
  if (movedAway()) return handedOver();
  for (const id of [...peers.keys()]) if (!memberOf(id)) drop(id);
}

function cleanup() {
  for (const id of [...peers.keys()]) drop(id);
  for (const s of [screen, ...(app.demo ? [mic, ...Object.values(party.streams).flat()] : [])]) s?.getTracks().forEach((x) => x.stop());
  if (!app.demo) closeMic(mic);
  moving = false;
  mic = null; screen = null;
  unwatch();
  Object.assign(party, { id: "", muted: false, camera: false, facing: "user", dark: {}, sharing: false, local: null, streams: {}, state: {}, noRoute: false, paused: {}, voiced: {}, selfPaused: "", micStuck: false });
  voiceEnd();
  toldVoice = false;
}

/** the others show that my voice is changed, for as long as it is (older versions ignore this) */
let toldVoice = false;
onNoise(() => {
  const on = voiceLive();
  if (on === toldVoice || !party.id) return;
  toldVoice = on;
  for (const id of peers.keys()) quiet(send(id, { k: "voice", on }));
});

/** the system muted my microphone, or gave it back: the others are told */
function setPaused(why: Pause) {
  if (party.selfPaused === why) return;
  party.selfPaused = why;
  for (const id of peers.keys()) quiet(send(id, { k: "paused", why }));
}
function watchMic() {
  unwatch();
  if (!mic || app.demo) { unwatch = () => {}; return; }
  const pause = watchPause(mic, (paused) => setPaused(paused ? pauseReason() : "")), stuck = watchStuck(mic, (on) => (party.micStuck = on));
  unwatch = () => { pause(); stuck(); };
}

async function enter(video: boolean, open: () => Promise<string>) {
  if (party.busy) return;
  party.busy = true;
  /** from here on a failure gives the seat up; before, the room one is in stays */
  let taken = false;
  try {
    // an iPhone opens one camera at a time
    for (const x of mic?.getVideoTracks() ?? []) x.stop();
    // the microphone first: straight from the tap, and copied from the room that is being left
    const next = app.demo ? (video ? fakeStream(app.user!.displayName, 225) : null) : await openMic(video);
    if (party.id) await leaveRoom();
    taken = true;
    mic = next;
    showLocal();
    if (video && !party.camera) toast(t("call.noCamera"));
    watchMic();
    const id = await open();
    seatFrom = asked + 1;
    party.id = id;
    since = Date.now();
    tabs?.postMessage(party.id);
    await loadParties();
    // signals that arrive meanwhile wait their turn, or a second connection to the same person would start
    let failed: unknown;
    await queue(async () => {
      try {
        for (const m of room()?.members ?? []) {
          if (!m.joined || m.id === app.user?.id) continue;
          if (app.demo) { party.streams[m.id] = [fakeStream(nameOf(m.id) === "?" ? m.displayName : nameOf(m.id), hue(m.id))]; party.state[m.id] = "connected"; }
          else await connect(m, true);
        }
      } catch (e) { failed = e; }
    });
    if (failed) throw failed;
  } catch (e) {
    if (taken) await leaveRoom(); // the seat may already be taken: give it up, or the others see a ghost
    toast(errText(e instanceof ApiError ? e.code : "generic"));
  } finally { party.busy = false; }
}

const hue = (id: string) => [...id].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 360, 7);

export const createParty = (invite: string[], video: boolean) => enter(video, async () => (await api("POST", "/api/party", { invite })).id);
export const joinParty = (id: string, video: boolean) => enter(video, async () => { await api("POST", `/api/party/${id}/join`, {}); return id; });

async function leaveRoom() {
  const id = party.id;
  cleanup();
  if (id) await quiet(api("POST", `/api/party/${id}/leave`, {}));
}
/** since when the seat is held; the goodbye shows how long it was */
let since = 0;
const goodbye = () => { if (party.id) showEnd({ kind: "party", name: t("nav.party"), seconds: since ? Math.round((Date.now() - since) / 1000) : 0 }); };
// only a real goodbye: switching rooms and failed joins go through leaveRoom alone
export async function leaveParty() { goodbye(); await leaveRoom(); await quiet(loadParties()); }
export async function declineParty(id: string) { await quiet(api("POST", `/api/party/${id}/leave`, {})); await quiet(loadParties()); }
export async function inviteMore(invite: string[]) {
  await api("POST", `/api/party/${party.id}/invite`, { invite });
  await loadParties();
}

/** the button "turn the microphone back on" */
export async function renewPartyMic() {
  const stream = mic;
  if (!stream) return;
  if (!(await renew(stream, [...peers.values()].map((p) => p.pc), !party.muted))) return toast(t("call.micGone"));
  if (mic !== stream) return;
  party.micStuck = false;
  showLocal();
  watchMic();
  setPaused("");
}

export function toggleMute() {
  party.muted = !party.muted;
  mic?.getAudioTracks().forEach((x) => (x.enabled = !party.muted));
}
export function toggleCamera() {
  return camJob(() => setCamera(!party.camera));
}
/** front or back, on a phone */
export function flipCamera() {
  return camJob(async () => {
    party.facing = party.facing === "user" ? "environment" : "user";
    await setCamera(true);
  });
}
// one after the other: two quick taps must not leave a camera running that nobody sees
const camJob = serial();

/** what I see of myself; a new object, so the page notices a camera that came or went */
function showLocal() {
  if (!(app.demo && party.sharing)) party.local = mic && new MediaStream(mic.getTracks());
  party.camera = !!mic?.getVideoTracks().length;
}

async function setCamera(on: boolean) {
  const id = party.id;
  if (!id) return;
  // an iPhone opens one camera at a time, so the old one goes first
  for (const x of mic?.getVideoTracks() ?? []) { x.stop(); mic!.removeTrack(x); }
  let track: MediaStreamTrack | null = null;
  try { if (on) track = app.demo ? fakeStream(app.user!.displayName, 225).getVideoTracks()[0] : await cameraTrack(party.facing); }
  catch (e) { toast(errText(e instanceof ApiError ? e.code : "generic")); }
  if (party.id !== id) return track?.stop();
  if (track) {
    (mic ??= new MediaStream()).addTrack(track);
    // unplugged, or taken away by the system
    track.onended = () => { if (mic?.getVideoTracks().includes(track!)) camJob(() => setCamera(false)); };
  }
  showLocal();
  for (const [user, p] of peers) {
    // the same sender carries every later camera; only the first one needs a new agreement
    if (p.cam) await quiet(p.cam.replaceTrack(track));
    else if (track) p.cam = p.pc.addTrack(track, mic!);
    quiet(send(user, { k: "cam", on: !!track }));
  }
}
export async function toggleShare() {
  if (party.sharing) return stopShare();
  const stream = app.demo ? fakeStream("", 205, true) : await displayMedia();
  if (!stream) return;
  if (!party.id) return stream.getTracks().forEach((x) => x.stop());
  screen = stream;
  if (app.demo) party.local = stream;
  for (const p of peers.values()) p.screen = showScreen(p.pc, p.screen, stream);
  stream.getVideoTracks()[0].onended = () => { if (screen === stream) stopShare(); };
  party.sharing = true;
}
function stopShare() {
  for (const p of peers.values()) hideScreen(p.pc, p.screen);
  screen?.getTracks().forEach((x) => x.stop());
  screen = null;
  party.sharing = false;
  if (app.demo) showLocal();
}

onPush((m) => {
  if (m.type === "party-signal") queue(() => onSignal(m));
  else if (m.type === "party") queue(async () => {
    await loadParties();
    prune();
    if (m.invite && m.invite !== party.id) {
      const text = t("toast.party", { name: nameOf(m.from) });
      banner({ kind: "party", key: "party:" + m.invite, who: m.from, title: nameOf(m.from), line: t("banner.party"), href: "#/party" });
      announce(text, { kind: "party", id: "party:" + m.invite, tag: "obsydyn-party:" + m.from, href: "#/party", body: t("banner.party"), name: nameOf(m.from) });
    }
  });
  else if (m.type === "hello") queue(rejoin);
});

/** after a reconnect the server may have dropped us from the room: take the seat again, and build anew
 *  every connection that did not live through it */
async function rejoin() {
  await loadParties();
  const id = party.id;
  if (!id || app.demo) return;
  if (movedAway()) return handedOver(); // taking the seat back would throw the other device out
  const had = !!room()?.members.some((x) => x.id === app.user?.id && x.joined && x.deviceId === app.deviceId);
  try { await api("POST", `/api/party/${id}/join`, {}); } catch (e) {
    // no network yet: try again with the next reconnect. A refusal means the room is gone or full
    if (e instanceof ApiError && e.status >= 400 && e.status < 500) cleanup();
    return;
  }
  seatFrom = asked + 1;
  await loadParties();
  for (const m of room()?.members ?? []) {
    if (!m.joined || m.id === app.user?.id) continue;
    if (had && peers.get(m.id)?.pc.connectionState === "connected") continue;
    drop(m.id);
    await connect(m, true);
  }
}

if (tabs) tabs.onmessage = (e) => { if (party.id && e.data === party.id) cleanup(); };
if (typeof addEventListener === "function") {
  // really closed or reloaded (not merely put to sleep): free the seat at once
  addEventListener("pagehide", (e) => {
    if (party.id && !app.demo && !e.persisted && !moving) quiet(api("POST", `/api/party/${party.id}/leave`, {}, undefined, true));
  });
  addEventListener("online", () => { for (const p of peers.values()) restart(p.pc); });
}
onReturn(async (away) => {
  if (!party.id || app.demo) return;
  await quiet(loadParties());
  prune();
  if (!party.id) return;
  if (askAlone(isIos()) && mic && (await micDead(mic)) && mic && (await renew(mic, [...peers.values()].map((p) => p.pc), !party.muted))) { watchMic(); setPaused(""); }
  for (const p of peers.values()) if (away > 10_000 || p.pc.connectionState !== "connected") restart(p.pc);
});
