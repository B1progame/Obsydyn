// The client side of the relay limit (worker/src/relay.ts): a relay is only asked for when the direct way does
// not work, its traffic is held down, renewed while the call runs and reported when it ends.
import { api } from "./api";

export const CAMERA_BPS = 1_000_000;
export const SCREEN_BPS = 1_500_000;
/** how long the direct way may try, once both descriptions are there */
const DIRECT_S = 5;
/** ask for the next credential this long before the current one runs out */
const RENEW_MS = 10 * 60_000;

type Lease = { id: string; from: number; until: number };
type State = {
  leases: Lease[];
  /** relayed bytes of this connection so far, summed over every path it has had */
  bytes: number;
  seen: Map<string, number>;
  servers?: RTCIceServer[];
  asking?: Promise<Answer>;
  limited: Set<RTCRtpSender>;
  done: boolean;
};
type Answer = { iceServers: RTCIceServer[]; turn: boolean };

const states = new WeakMap<RTCPeerConnection, State>();
const open = new Set<State>();
const stateOf = (pc: RTCPeerConnection): State => {
  let s = states.get(pc);
  if (!s) states.set(pc, (s = { leases: [], bytes: 0, seen: new Map(), limited: new Set(), done: false }));
  return s;
};

/** Relay addresses for this connection; the ones it already has are used again while they last. */
export function relayServers(pc: RTCPeerConnection): Promise<Answer> {
  const s = stateOf(pc);
  const last = s.leases[s.leases.length - 1];
  if (s.servers && last && last.until - Date.now() > RENEW_MS) return Promise.resolve({ iceServers: s.servers, turn: true });
  return (s.asking ??= api("GET", "/api/ice?relay=1").then((r: Answer & { lease?: string; ttl?: number }) => {
    if (r.turn && r.lease) {
      s.servers = r.iceServers;
      s.leases.push({ id: r.lease, from: s.bytes, until: Date.now() + (r.ttl ?? 3600) * 1000 });
      open.add(s);
      if (s.done) report(s); // the call ended while we were asking
    }
    return { iceServers: r.iceServers, turn: r.turn !== false };
  }).finally(() => { s.asking = undefined; }));
}

/** What one look at the statistics says: relayed bytes per own relay path, and whether the path in use is relayed. */
export function readStats(stats: Iterable<any>): { paths: [string, number][]; relayed: boolean | undefined } {
  const all = new Map<string, any>();
  for (const r of stats) all.set(r.id, r);
  const paths: [string, number][] = [];
  let relayed: boolean | undefined;
  for (const r of all.values()) {
    if (r.type !== "candidate-pair") continue;
    const mine = all.get(r.localCandidateId)?.candidateType === "relay";
    if (mine) paths.push([r.id, (r.bytesSent ?? 0) + (r.bytesReceived ?? 0)]);
    if (r.nominated && r.state === "succeeded") relayed = mine || all.get(r.remoteCandidateId)?.candidateType === "relay";
  }
  return { paths, relayed };
}

export function addBytes(s: { bytes: number; seen: Map<string, number> }, paths: [string, number][]) {
  for (const [id, n] of paths) {
    s.bytes += Math.max(0, n - (s.seen.get(id) ?? 0));
    s.seen.set(id, n);
  }
}

/** bytes that fell to each lease: from its start to the start of the next one */
export const perLease = (leases: { id: string; from: number }[], total: number) =>
  leases.map((l, i) => ({ id: l.id, bytes: Math.max(0, (leases[i + 1]?.from ?? total) - l.from) }));

function report(s: State) {
  open.delete(s);
  const leases = perLease(s.leases.splice(0), s.bytes);
  // not reported (offline, page gone): the server simply keeps the full charge
  if (leases.length) api("POST", "/api/ice/used", { leases }, undefined, true).catch(() => {});
}
if (typeof addEventListener === "function") addEventListener("pagehide", () => { for (const s of [...open]) report(s); });

/** A shared screen may use a little more than a camera; on a direct path there is no limit. */
export async function limitRate(pc: RTCPeerConnection, relayed: boolean, limited: Set<RTCRtpSender>) {
  for (const sender of pc.getSenders()) {
    const track = sender.track;
    if (track?.kind !== "video" || (!relayed && !limited.has(sender))) continue;
    const screen = !!(track.getSettings() as { displaySurface?: string }).displaySurface;
    const want = relayed ? (screen ? SCREEN_BPS : CAMERA_BPS) : undefined;
    const p = sender.getParameters();
    const enc = p.encodings?.[0];
    if (!enc || enc.maxBitrate === want) continue; // not negotiated yet: the next look does it
    if (want) enc.maxBitrate = want;
    else delete enc.maxBitrate;
    try {
      await sender.setParameters(p);
      if (want) limited.add(sender); else limited.delete(sender);
    } catch { /* the next look tries again */ }
  }
}

async function newPath(pc: RTCPeerConnection) {
  try {
    const r = await relayServers(pc);
    if (!r.turn || pc.signalingState === "closed") return;
    pc.setConfiguration({ iceServers: r.iceServers });
    pc.restartIce();
  } catch { /* no network just now */ }
}

/** Watches one connection until it is closed or the returned function is called. */
export function relayGuard(pc: RTCPeerConnection): () => void {
  const s = stateOf(pc);
  let waited = 0, tick = 0, relayed = false;
  const stop = () => {
    if (s.done) return;
    s.done = true;
    clearInterval(id);
    report(s);
  };
  const id = setInterval(async () => {
    if (pc.connectionState === "closed" || pc.signalingState === "closed") return stop();
    tick++;
    if (pc.connectionState !== "connected") {
      // the direct way gets a moment; ringing does not count
      if (pc.remoteDescription && ++waited === DIRECT_S) await newPath(pc);
    }
    if (tick % 3) return;
    try {
      const stats: any[] = [];
      (await pc.getStats()).forEach((r: any) => stats.push(r));
      const look = readStats(stats);
      addBytes(s, look.paths);
      if (look.relayed !== undefined) relayed = look.relayed;
      await limitRate(pc, relayed, s.limited);
    } catch { return; }
    const last = s.leases[s.leases.length - 1];
    if (relayed && last && last.until - Date.now() <= RENEW_MS) await newPath(pc);
  }, 1000);
  return stop;
}
