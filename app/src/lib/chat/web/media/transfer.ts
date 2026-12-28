// Files go from device to device over a WebRTC data channel, never through the server and never through a
// relay. The receiver asks: it makes the connection and the offer, so a sleeping side simply does not answer
// and the file "waits" until both are open again. The offer and answer travel sealed (the caller does that).
//
// Signals:  offer {f, sid, sdp}   answer {sid, sdp}   no {sid}   have {f: [ids]}
// Channel:  -> {"get": fromSegment}   <- binary [u32 chunk number][encrypted chunk] ...   -> {"ok": 1}
import { chunkSlice, segmentBytes, unseal } from "./files";
import { CHUNK, SEG_CHUNKS, TAG, chunkCount, chunkPlain, segmentCount, type MediaItem } from "./types";
import type { FileRec, MediaStore } from "./store";

export type Signal =
  | { k: "offer"; f: string; sid: string; sdp: string }
  | { k: "answer"; sid: string; sdp: string }
  | { k: "no"; sid: string }
  | { k: "have"; f: string[] };

export interface Peer { user: string; device: string }
export type Phase = "waiting" | "connecting" | "loading" | "done" | "paused" | "no_direct" | "broken" | "full";
export interface Progress { phase: Phase; got: number; size: number }

export interface Deps {
  me(): Peer | null;
  store: MediaStore;
  /** seals and passes one signal on; false when that device is not there right now */
  send(to: string, conv: string, signal: Signal): Promise<boolean>;
  /** may this person have files of this chat? (friend or member, nobody blocked) */
  allowed(conv: string, user: string): boolean;
  /** locked by the parents: nothing moves */
  locked?(): boolean;
  /** a call or party is running: go gently */
  busy?(): boolean;
  ice(): RTCIceServer[];
  connect?(config: RTCConfiguration): RTCPeerConnection;
  changed(fileId: string, p: Progress): void;
  /** someone else's device has the whole file now */
  delivered?(fileId: string, peer: Peer): void;
  timeouts?: { answer?: number; open?: number; stall?: number };
}

const HIGH = 1024 * 1024;
const LOW = 256 * 1024;
const MAX_DOWN = 2;
const MAX_UP = 3;
const ID = /^[A-Za-z0-9_-]{16,32}$/;

/** addresses of a relay are dropped: files must never cost relay traffic */
export const directOnly = (servers: RTCIceServer[]): RTCIceServer[] =>
  servers.map((s) => ({ urls: [s.urls].flat().filter((u) => typeof u === "string" && u.startsWith("stun:")) })).filter((s) => s.urls.length);

interface Job {
  item: MediaItem;
  conv: string;
  sources: Peer[];
  phase: Phase;
  got: number;
  run?: { sid: string; pc: RTCPeerConnection; stop(phase: Phase): void; answer(from: string, sdp: string | null): void };
}

/** waits for the addresses to be collected, so that one signal in each direction is enough */
function gathered(pc: RTCPeerConnection, ms = 2500): Promise<void> {
  if (pc.iceGatheringState === "complete") return Promise.resolve();
  return new Promise((done) => {
    const end = () => { clearTimeout(timer); pc.removeEventListener("icegatheringstatechange", check); done(); };
    const check = () => { if (pc.iceGatheringState === "complete") end(); };
    const timer = setTimeout(end, ms);
    pc.addEventListener("icegatheringstatechange", check);
  });
}

export function createTransfers(deps: Deps) {
  const jobs = new Map<string, Job>();
  const uploads = new Map<string, RTCPeerConnection>();
  const T = { answer: 15_000, open: 15_000, stall: 30_000, ...deps.timeouts };
  const connect = () => (deps.connect ?? ((c) => new RTCPeerConnection(c)))({ iceServers: directOnly(deps.ice()) });

  const tell = (j: Job, phase: Phase = j.phase) => { j.phase = phase; deps.changed(j.item.id, { phase, got: j.got, size: j.item.size }); };
  const running = () => [...jobs.values()].filter((j) => j.run).length;
  /** its message was deleted (drop, or everything was stopped) */
  const dropped = (j: Job) => jobs.get(j.item.id) !== j;
  function next() {
    for (const j of jobs.values()) {
      if (running() >= MAX_DOWN) return;
      if (!j.run && j.phase === "connecting") void pull(j);
    }
  }

  // ---- receiving ---------------------------------------------------------------------

  async function pull(j: Job) {
    const me = deps.me();
    if (!me || j.run || deps.locked?.()) return tell(j, "waiting");
    const sid = crypto.randomUUID();
    const pc = connect();
    const channel = pc.createDataChannel("file", { ordered: true });
    channel.binaryType = "arraybuffer";
    let asked: Peer | undefined;
    let answered: ((from: string, sdp: string | null) => void) | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let ended = false;
    const stop = (phase: Phase) => {
      if (ended) return;
      ended = true;
      clearTimeout(timer);
      if (j.run?.sid === sid) j.run = undefined;
      answered?.("", null);
      try { channel.close(); pc.close(); } catch { /* gone */ }
      tell(j, phase);
      next();
    };
    j.run = { sid, pc, stop, answer: (from, sdp) => { if (from === asked?.device) answered?.(from, sdp); } };
    const watch = (ms: number, phase: Phase) => { clearTimeout(timer); timer = setTimeout(() => stop(phase), ms); };

    const size = j.item.size;
    let rec: FileRec = (await deps.store.get(j.item.id)) ?? { id: j.item.id, owner: me.user, conv: j.conv, dir: "in", size, have: 0, done: false, at: Date.now() };
    if (ended) return;
    let index = rec.have * SEG_CHUNKS;
    let segment = new Uint8Array(0), filled = 0;
    let line: Promise<unknown> = Promise.resolve();
    j.got = Math.min(size, index * CHUNK);
    tell(j, "connecting");

    const finish = async () => {
      try {
        await unseal(deps.store, j.item);
      } catch {
        await deps.store.remove(j.item.id);
        j.got = 0;
        return stop("broken");
      }
      if (dropped(j)) return deps.store.remove(j.item.id);
      await deps.store.put({ ...rec, done: true, have: segmentCount(size) });
      try { channel.send(JSON.stringify({ ok: 1 })); } catch { /* it has been checked either way */ }
      j.got = size;
      // a moment for the thank-you to leave before the line is closed
      setTimeout(() => stop("done"), 100);
    };

    channel.onopen = () => {
      watch(T.stall, "waiting");
      tell(j, "loading");
      channel.send(JSON.stringify({ get: rec.have }));
      if (index >= chunkCount(size)) line = line.then(finish);
    };
    channel.onmessage = (e) => {
      if (ended) return;
      const data = e.data;
      // exactly the next chunk, exactly its length: anything else ends the transfer
      if (!(data instanceof ArrayBuffer) || index >= chunkCount(size) || data.byteLength !== 4 + chunkPlain(size, index) + TAG || new DataView(data).getUint32(0) !== index) return stop("broken");
      const seg = Math.floor(index / SEG_CHUNKS);
      if (index % SEG_CHUNKS === 0) { segment = new Uint8Array(segmentBytes(size, seg)); filled = 0; }
      segment.set(new Uint8Array(data, 4), filled);
      filled += data.byteLength - 4;
      j.got = Math.min(size, j.got + data.byteLength - 4 - TAG);
      index++;
      watch(T.stall, "waiting");
      if (index % SEG_CHUNKS === 0 || index === chunkCount(size)) {
        const whole = segment.buffer;
        const last = index === chunkCount(size);
        line = line.then(async () => {
          if (dropped(j)) return; // deleted while this was on its way: nothing may come back
          await deps.store.putSegment(j.item.id, seg, whole);
          if (dropped(j)) return deps.store.remove(j.item.id);
          rec = { ...rec, have: seg + 1 };
          await deps.store.put(rec);
          if (last) { clearTimeout(timer); await finish(); }
        }).catch(() => stop("full")); // no room left on the device
        tell(j);
      }
    };
    channel.onclose = () => { if (!ended && index < chunkCount(size)) stop("waiting"); };

    try {
      await pc.setLocalDescription(await pc.createOffer());
      await gathered(pc);
      let answer: string | null = null;
      for (const source of j.sources) {
        if (ended) return;
        asked = source;
        const reply = new Promise<string | null>((done) => {
          const late = setTimeout(() => done(null), T.answer);
          answered = (_from, sdp) => { clearTimeout(late); done(sdp); };
        });
        const there = await deps.send(source.device, j.conv, { k: "offer", f: j.item.id, sid, sdp: pc.localDescription!.sdp }).catch(() => false);
        if (!there) { answered?.("", null); continue; }
        if ((answer = await reply)) break;
      }
      if (ended) return;
      if (!answer) return stop("waiting");
      await pc.setRemoteDescription({ type: "answer", sdp: answer });
      // both sides are there: if no channel opens now, there is no direct way between these networks
      if (channel.readyState !== "open") watch(T.open, "no_direct");
      pc.addEventListener("connectionstatechange", () => { if (pc.connectionState === "failed") stop(index ? "waiting" : "no_direct"); });
    } catch {
      stop("no_direct");
    }
  }

  // ---- sending -----------------------------------------------------------------------

  /** resolves when the channel has room again */
  const drained = (channel: RTCDataChannel) => new Promise<void>((done) => {
    const end = () => { channel.removeEventListener("bufferedamountlow", end); channel.removeEventListener("close", end); clearTimeout(t); done(); };
    const t = setTimeout(end, 2000);
    channel.addEventListener("bufferedamountlow", end);
    channel.addEventListener("close", end);
  });

  async function serve(from: Peer, conv: string, s: Extract<Signal, { k: "offer" }>) {
    const me = deps.me();
    if (!me || deps.locked?.()) return;
    const no = () => void deps.send(from.device, conv, { k: "no", sid: s.sid }).catch(() => {});
    const rec = await deps.store.get(s.f);
    // a received file is only passed on to one's own devices, never to anybody else
    const may = !!rec && rec.done && rec.owner === me.user && (rec.dir === "out" || from.user === me.user) && (from.user === me.user || deps.allowed(rec.conv, from.user));
    const key = from.device + "|" + s.f;
    if (!may || (uploads.size >= MAX_UP && !uploads.has(key))) return no();
    uploads.get(key)?.close();
    const pc = connect();
    uploads.set(key, pc);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const end = () => { clearTimeout(timer); if (uploads.get(key) === pc) uploads.delete(key); pc.close(); };
    const watch = () => { clearTimeout(timer); timer = setTimeout(end, T.stall); };
    watch();
    pc.ondatachannel = (e) => {
      const channel = e.channel;
      channel.bufferedAmountLowThreshold = LOW;
      let started = false;
      channel.onclose = end;
      channel.onmessage = async (m) => {
        if (typeof m.data !== "string" || m.data.length > 100) return end();
        let c: { get?: unknown; ok?: unknown };
        try { c = JSON.parse(m.data); } catch { return end(); }
        if (c.ok === 1) {
          const now = await deps.store.get(s.f);
          if (now?.pending?.includes(from.device)) await deps.store.put({ ...now, pending: now.pending.filter((d) => d !== from.device) });
          if (from.user !== me.user) deps.delivered?.(s.f, from);
          return end();
        }
        const first = c.get;
        if (started || typeof first !== "number" || !Number.isInteger(first) || first < 0 || first > segmentCount(rec.size)) return end();
        started = true;
        try {
          for (let seg = first; seg < segmentCount(rec.size); seg++) {
            const stored = await deps.store.getSegment(s.f, seg);
            // deleted meanwhile, or the chat is closed to this person now
            if (!stored || !(await deps.store.get(s.f)) || (from.user !== me.user && !deps.allowed(rec.conv, from.user)) || deps.locked?.()) return end();
            const last = Math.min(chunkCount(rec.size), (seg + 1) * SEG_CHUNKS);
            for (let i = seg * SEG_CHUNKS; i < last; i++) {
              while (channel.bufferedAmount > (deps.busy?.() ? LOW : HIGH) && channel.readyState === "open") await drained(channel);
              if (channel.readyState !== "open") return end();
              const piece = chunkSlice(stored, rec.size, i);
              const frame = new Uint8Array(4 + piece.length);
              new DataView(frame.buffer).setUint32(0, i);
              frame.set(piece, 4);
              channel.send(frame);
              watch();
              // during a call: about 1 MB a second at most, so voice and picture keep their room
              if (deps.busy?.()) await new Promise((r) => setTimeout(r, 30));
            }
          }
          // all sent: the other side now checks the whole file before it says so, which takes longer than a
          // pause between two pieces. Closing too early lost that receipt and left the file "waiting".
          clearTimeout(timer);
          timer = setTimeout(end, T.stall * 10);
        } catch { end(); }
      };
    };
    try {
      await pc.setRemoteDescription({ type: "offer", sdp: s.sdp });
      await pc.setLocalDescription(await pc.createAnswer());
      await gathered(pc);
      if (!(await deps.send(from.device, conv, { k: "answer", sid: s.sid, sdp: pc.localDescription!.sdp }))) end();
    } catch { end(); }
  }

  return {
    /** wants a file; `sources` in the order they are tried (the sending device first) */
    async want(item: MediaItem, conv: string, sources: Peer[], by: "auto" | "user" = "auto"): Promise<void> {
      let j = jobs.get(item.id);
      if (!j) {
        jobs.set(item.id, (j = { item, conv, sources, phase: "waiting", got: 0 }));
        const rec = await deps.store.get(item.id);
        if (rec?.done) { j.got = item.size; return tell(j, "done"); }
        if (rec) j.got = Math.min(item.size, rec.have * SEG_CHUNKS * CHUNK);
      }
      j.sources = sources;
      // paused stays paused, a broken one stays broken: only the person starts those again
      if (j.run || j.phase === "done" || (by === "auto" && (j.phase === "paused" || j.phase === "broken"))) return tell(j);
      tell(j, "connecting");
      next();
    },
    pause(id: string) {
      const j = jobs.get(id);
      if (!j || j.phase === "done") return;
      if (j.run) j.run.stop("paused");
      else tell(j, "paused");
    },
    /** stops and forgets what had already arrived */
    async cancel(id: string) {
      const j = jobs.get(id);
      j?.run?.stop("paused");
      const rec = await deps.store.get(id);
      if (rec && !rec.done) await deps.store.remove(id);
      if (j) { j.got = 0; tell(j, "paused"); }
    },
    /** the message was deleted: stop, stop serving, and remove the file */
    async drop(id: string) {
      const j = jobs.get(id);
      jobs.delete(id);
      j?.run?.stop("paused");
      for (const [k, pc] of uploads) if (k.endsWith("|" + id)) { uploads.delete(k); pc.close(); }
      await deps.store.remove(id);
    },
    /** a signal that has been opened and whose sender the server and the seal vouch for */
    async signal(from: Peer, conv: string, s: unknown): Promise<void> {
      if (!s || typeof s !== "object" || deps.locked?.()) return;
      const o = s as Record<string, unknown>;
      const me = deps.me();
      if (!me || (from.user !== me.user && !deps.allowed(conv, from.user))) return;
      const sdp = typeof o.sdp === "string" && o.sdp.length < 24_000 ? o.sdp : "";
      const sid = typeof o.sid === "string" && o.sid.length <= 64 ? o.sid : "";
      if (o.k === "offer" && sid && sdp && typeof o.f === "string" && ID.test(o.f)) return serve(from, conv, { k: "offer", f: o.f, sid, sdp });
      if ((o.k === "answer" && sid && sdp) || (o.k === "no" && sid)) {
        for (const j of jobs.values()) if (j.run?.sid === sid) j.run.answer(from.device, o.k === "no" ? null : sdp);
      } else if (o.k === "have" && Array.isArray(o.f)) {
        for (const id of o.f.slice(0, 50)) {
          const j = typeof id === "string" ? jobs.get(id) : undefined;
          if (j && (j.phase === "waiting" || j.phase === "no_direct")) { tell(j, "connecting"); next(); }
        }
      }
    },
    /** tries again everything that waits (the page is back, somebody came online) */
    retry(user?: string) {
      for (const j of jobs.values()) if (!j.run && (j.phase === "waiting" || j.phase === "no_direct") && (!user || j.sources.some((p) => p.user === user))) j.phase = "connecting";
      next();
    },
    /** tells the devices that still lack one of my files that I am here */
    async announce(): Promise<void> {
      const me = deps.me();
      if (!me || deps.locked?.()) return;
      const per = new Map<string, { conv: string; ids: string[] }>();
      for (const r of await deps.store.all()) {
        if (r.owner !== me.user || r.dir !== "out") continue;
        for (const d of r.pending ?? []) {
          const k = d + "|" + r.conv;
          if (!per.has(k)) per.set(k, { conv: r.conv, ids: [] });
          per.get(k)!.ids.push(r.id);
        }
      }
      for (const [k, v] of per) void deps.send(k.split("|")[0], v.conv, { k: "have", f: v.ids.slice(0, 50) }).catch(() => {});
    },
    state: (id: string): Progress | undefined => { const j = jobs.get(id); return j && { phase: j.phase, got: j.got, size: j.item.size }; },
    /** open connections, for tests and for "close when idle" */
    open: () => running() + uploads.size,
    stop() {
      for (const j of jobs.values()) j.run?.stop("paused");
      jobs.clear();
      for (const pc of uploads.values()) pc.close();
      uploads.clear();
    },
  };
}
export type Transfers = ReturnType<typeof createTransfers>;
