// Media, delete and effects against hostile input, and whole transfers between two in-memory devices.
import { describe, expect, it } from "vitest";
import { b64url } from "../crypto";
import { parseFx, runs, shift, toggle, trimmed } from "../effects/model";
import { seal, segmentBytes, unseal } from "./files";
import { scrubLocation } from "./mp4";
import { admit, applyDelete, readExtras, wire, type RichMsg } from "./payload";
import { cleanGif, sniff } from "./sniff";
import { createMediaStore, memoryBackend, type MediaStore } from "./store";
import { createTransfers, directOnly, type Peer, type Progress, type Signal } from "./transfer";
import { CHUNK, MAX_PAYLOAD, SEGMENT, bytesOf, parseItem, parseMedia, previewSide, type MediaItem } from "./types";

const bytes = (...n: (number | string)[]) => new Uint8Array(n.flatMap((x) => (typeof x === "string" ? [...x].map((c) => c.charCodeAt(0)) : [x])));
const rnd = (n: number) => { const a = new Uint8Array(n); for (let i = 0; i < n; i += 65536) crypto.getRandomValues(a.subarray(i, i + 65536)); return a; };
const key43 = () => b64url(rnd(32));
const good = () => ({ i: "A".repeat(22), k: "photo", m: "image/webp", s: 1000, w: 100, h: 80, key: key43(), x: key43() });
const concat = (...a: Uint8Array[]) => new Uint8Array(a.flatMap((x) => [...x]));

describe("metadata from somebody else", () => {
  it("accepts a clean item and drops every trick", () => {
    expect(parseItem(good())).toBeTruthy();
    for (const bad of [
      { m: "image/svg+xml" }, { m: "text/html" }, { k: "html" }, { i: "../../etc/passwd....." }, { i: "a" }, { s: -1 }, { s: 1.5 }, { s: 1e12 }, { s: "100" },
      { w: 0 }, { w: 100000 }, { w: 8000, h: 8000 }, { key: "short" }, { x: "<img>" }, { m: "video/mp4" }, { k: "__proto__" },
    ]) expect(parseItem({ ...good(), ...bad }), JSON.stringify(bad)).toBeNull();
    const extra = parseItem({ ...good(), name: "../x.html", url: "https://evil", p: [2, 2, "<script>"] })!;
    expect(Object.keys(extra)).not.toContain("name");
    expect(extra.preview).toBeUndefined();
  });
  it("takes an album only as a whole, at most ten, ids different", () => {
    const other = { ...good(), i: "B".repeat(22) };
    expect(parseMedia([good(), other])).toHaveLength(2);
    expect(parseMedia([good(), good()])).toBeNull();
    expect(parseMedia([good(), { ...other, m: "text/html" }])).toBeNull();
    expect(parseMedia(Array.from({ length: 11 }, (_, n) => ({ ...good(), i: String(n).padStart(22, "x") })))).toBeNull();
    expect(parseMedia("x")).toBeNull();
  });
  it("keeps a full album with previews inside the server's message limit", () => {
    for (const n of [1, 2, 5, 10]) {
      const side = previewSide(n, 500);
      const items = Array.from({ length: n }, (_, i): MediaItem => ({
        id: String(i).padStart(22, "a"), kind: "video", mime: "video/quicktime", size: 200_000_000, w: 4000, h: 3000, dur: 9999, key: key43(), hash: key43(),
        ...(side ? { preview: { w: side, h: side, d: b64url(rnd(side * side * 3)) } } : {}),
      }));
      const out = wire("x".repeat(500), { media: items }, { g: "g".repeat(16) });
      expect(bytesOf(JSON.stringify(out))).toBeLessThanOrEqual(MAX_PAYLOAD);
      // box + padding + base64 stays under the copy limit of 16 KiB
      expect(Math.ceil((bytesOf(JSON.stringify(out)) + 4 + 64 + 73) * 4 / 3)).toBeLessThan(16 * 1024);
      if (n < 3) expect(side).toBeGreaterThanOrEqual(10);
    }
  });
});

describe("what a file really is", () => {
  const png = concat(bytes(0x89, "PNG", 13, 10, 26, 10, 0, 0, 0, 13, "IHDR"), bytes(0, 1, 134, 160, 0, 1, 134, 160), bytes(8, 2, 0, 0, 0));
  const jpeg = (w: number, h: number) => bytes(0xff, 0xd8, 0xff, 0xc0, 0, 17, 8, h >> 8, h & 255, w >> 8, w & 255, 3, 1, 0, 0, 0, 0, 0);
  const gif = (w: number, h: number, extra: Uint8Array = new Uint8Array(0), frame = [w, h]) => concat(
    bytes("GIF89a", w & 255, w >> 8, h & 255, h >> 8, 0, 0, 0), extra,
    bytes(0x2c, 0, 0, 0, 0, frame[0] & 255, frame[0] >> 8, frame[1] & 255, frame[1] >> 8, 0, 2, 1, 0x44, 0, 0x3b));
  it("never lets a document or a vector picture through", () => {
    for (const s of ["<svg xmlns='http://www.w3.org/2000/svg'>", "<!DOCTYPE html><script>", "%PDF-1.7 ........", "PK\u0003\u0004............", "MZ.............."]) expect(sniff(bytes(s))).toBeNull();
    expect(sniff(png)).toBeNull();
    expect(sniff(bytes(0, 0, 0, 24, "ftyp", "heic", "0000"))).toBeNull();
    expect(sniff(bytes(0, 0, 0, 24, "ftyp", "isom", "0000"))?.mime).toBe("video/mp4");
  });
  it("refuses pictures that unpack to something gigantic", () => {
    expect(sniff(jpeg(1000, 800))).toMatchObject({ w: 1000, h: 800 });
    expect(sniff(jpeg(60000, 60000))).toBeNull();
    expect(sniff(gif(20, 20))).toMatchObject({ kind: "gif", frames: 1 });
    expect(sniff(gif(60000, 60000))).toBeNull();
    expect(sniff(gif(20, 20, undefined, [60000, 60000]))).toBeNull();
    expect(sniff(gif(20, 20).subarray(0, 25))).toBeNull();
  });
  it("takes comments and XMP out of a GIF and keeps the loop", () => {
    const comment = bytes(0x21, 0xfe, 6, "Berlin", 0);
    const loop = bytes(0x21, 0xff, 11, "NETSCAPE2.0", 3, 1, 0, 0, 0);
    const xmp = bytes(0x21, 0xff, 11, "XMP DataXMP", 3, "gps", 0);
    const out = cleanGif(gif(10, 10, concat(comment, loop, xmp)))!;
    const text = String.fromCharCode(...out);
    expect(text).not.toMatch(/Berlin|gps/);
    expect(text).toContain("NETSCAPE2.0");
    expect(sniff(out)).toBeTruthy();
  });
});

describe("where a video was made", () => {
  const box = (type: string, ...body: Uint8Array[]) => { const b = concat(...body); const n = b.length + 8; return concat(bytes(n >>> 24, (n >> 16) & 255, (n >> 8) & 255, n & 255, type), b); };
  it("is blanked without moving anything", async () => {
    const file = concat(box("ftyp", bytes("isom0000")), box("moov",
      box("udta", box("\u00a9xyz", bytes("+52.5+013.4/"))),
      box("trak", box("meta", bytes("com.apple.quicktime.location.ISO6709 +48.1+011.5/")))), box("mdat", bytes("VIDEODATA")));
    const out = new Uint8Array(await (await scrubLocation(new Blob([file as BlobPart]))).arrayBuffer());
    const text = String.fromCharCode(...out);
    expect(out.length).toBe(file.length);
    expect(text).not.toMatch(/52\.5|48\.1|location|xyz|udta/);
    expect(text).toContain("VIDEODATA");
    expect(text).toContain("free");
  });
  it("refuses a file whose boxes lie about their size", async () => {
    await expect(scrubLocation(new Blob([box("moov", bytes(255, 255, 255, 0, "udta")) as BlobPart]))).rejects.toThrow("bad_video");
  });
});

describe("the encrypted file", () => {
  const item = async (store: MediaStore, data: Uint8Array) => ({ ...(await seal(store, new Blob([data as BlobPart]))), mime: "video/mp4" });
  it("comes back exactly, over several segments", async () => {
    const store = createMediaStore(memoryBackend());
    const data = rnd(SEGMENT * 2 + 1234);
    const i = await item(store, data);
    expect((await store.getSegment(i.id, 2))!.byteLength).toBe(segmentBytes(data.length, 2));
    expect(new Uint8Array(await (await unseal(store, i)).arrayBuffer())).toEqual(data);
  });
  it("notices a changed byte, swapped chunks, a cut file and a wrong hash", async () => {
    const store = createMediaStore(memoryBackend());
    const i = await item(store, rnd(CHUNK * 3));
    const seg = new Uint8Array((await store.getSegment(i.id, 0))!);
    const flipped = seg.slice(); flipped[10] ^= 1;
    await store.putSegment(i.id, 0, flipped.buffer);
    await expect(unseal(store, i)).rejects.toThrow();
    const n = CHUNK + 16, swapped = seg.slice();
    swapped.set(seg.subarray(n, 2 * n), 0); swapped.set(seg.subarray(0, n), n);
    await store.putSegment(i.id, 0, swapped.buffer);
    await expect(unseal(store, i)).rejects.toThrow();
    await store.putSegment(i.id, 0, seg.slice(0, seg.length - n).buffer);
    await expect(unseal(store, i)).rejects.toThrow("incomplete");
    await store.putSegment(i.id, 0, seg.slice().buffer);
    await expect(unseal(store, { ...i, hash: key43() })).rejects.toThrow("wrong_hash");
  });
  it("forgets old files and other accounts", async () => {
    const store = createMediaStore(memoryBackend());
    const r = (id: string, owner: string, at: number) => ({ id, owner, conv: "c", dir: "in" as const, size: 1, have: 1, done: true, at });
    await store.put(r("old_one_old_one_1", "me", 0));
    await store.put(r("new_one_new_one_1", "me", Date.now()));
    await store.put(r("foreign_foreign_1", "else", Date.now()));
    await store.tidy("me", 30);
    expect((await store.all()).map((x) => x.id)).toEqual(["new_one_new_one_1"]);
  });
});

describe("delete for everyone", () => {
  const msg = (id: string, from: string, text = "hi"): RichMsg => ({ id, from, mine: from === "me", text, at: 10 });
  it("takes back only the author's own message", () => {
    const list = [msg("msg_aaaaaaaa", "ann")];
    applyDelete(list, { from: "eve", mine: false, at: 20 }, { id: "msg_aaaaaaaa", at: 10 });
    expect(list[0]).toMatchObject({ text: "hi" });
    expect(list[0].gone).toBeUndefined();
    applyDelete(list, { from: "ann", mine: false, at: 20 }, { id: "msg_aaaaaaaa", at: 10 });
    expect(list[0]).toMatchObject({ text: "", gone: true });
    // the server still has the old copy: it stays gone
    expect(admit(list, msg("msg_aaaaaaaa", "ann"))).toBe(false);
  });
  it("a claim on a message not yet here cannot swallow somebody else's", () => {
    const list: RichMsg[] = [];
    applyDelete(list, { from: "eve", mine: false, at: 20 }, { id: "msg_bbbbbbbb", at: 1 });
    expect(admit(list, msg("msg_bbbbbbbb", "ann"))).toBe(true);
    expect(list).toHaveLength(0);
  });
  it("an older app sees only text, a broken extra leaves the text", () => {
    const out = wire("Nachricht gelöscht", { del: { id: "msg_cccccccc", at: 5 } }, { to: "u" });
    expect(out).toMatchObject({ t: "text", text: "Nachricht gelöscht", del: ["msg_cccccccc", 5] });
    expect(readExtras({ text: "x", media: [{ k: "html" }], st: "__proto__", fx: { r: [[0, 99, "shake"]], b: "nuke" }, del: ["../x", "1"] }, 1)).toEqual({});
  });
});

describe("text effects", () => {
  it("checks ranges from outside", () => {
    expect(parseFx({ r: [[0, 2, "shake"], [-1, 2, "nod"], [1, 1, "b"], [0, 9, "b"], [0, 2, "script"]], b: "slam", s: "x" }, 5)).toEqual({ r: [[0, 2, "shake"]], b: "slam" });
    expect(parseFx({ r: "x" }, 5)).toBeUndefined();
  });
  it("toggles, combines styles with one movement, follows edits", () => {
    let r = toggle([], 0, 5, "shake");
    r = toggle(r, 0, 5, "b");
    r = toggle(r, 0, 5, "nod");
    expect(r.map((x) => x[2]).sort()).toEqual(["b", "nod"]);
    expect(toggle(r, 0, 5, "b").map((x) => x[2])).toEqual(["nod"]);
    expect(shift([[4, 9, "b"]], "abc hello", "XX abc hello")).toEqual([[7, 12, "b"]]);
    expect(shift([[0, 3, "b"]], "abc hello", "hello")).toEqual([]);
    expect(trimmed("  hi  ", [[0, 6, "b"]])).toEqual({ text: "hi", ranges: [[0, 2, "b"]] });
    expect(runs("abcd", [[1, 3, "b"]]).map((x) => x.text)).toEqual(["a", "bc", "d"]);
  });
});

// ---- whole transfers between two devices ---------------------------------------------

function world() {
  const offers = new Map<string, FakePeer>();
  let seq = 0;
  const configs: RTCConfiguration[] = [];
  class FakeChannel {
    other!: FakeChannel;
    readyState: RTCDataChannelState = "connecting";
    bufferedAmount = 0;
    binaryType = "arraybuffer";
    onopen?: () => void; onclose?: () => void; onmessage?: (e: { data: unknown }) => void;
    tamper?: (d: any) => any;
    send(data: any) {
      const copy = typeof data === "string" ? data : (data as Uint8Array).slice().buffer;
      const out = this.tamper ? this.tamper(copy) : copy;
      if (out !== null) setTimeout(() => { if (this.other.readyState === "open") this.other.onmessage?.({ data: out }); });
    }
    close() {
      if (this.readyState === "closed") return;
      this.readyState = "closed";
      setTimeout(() => { this.onclose?.(); this.other?.close(); });
    }
    addEventListener() {} removeEventListener() {}
  }
  let tamper: ((d: any) => any) | undefined;
  class FakePeer {
    iceGatheringState = "complete"; connectionState = "new";
    localDescription: { sdp: string } | null = null;
    channel = new FakeChannel();
    remote?: FakePeer;
    ondatachannel?: (e: { channel: FakeChannel }) => void;
    constructor(c: RTCConfiguration) { configs.push(c); }
    createDataChannel() { return this.channel; }
    async createOffer() { const sdp = "offer" + ++seq; offers.set(sdp, this); return { type: "offer", sdp }; }
    async createAnswer() { const sdp = "answer" + ++seq; offers.set(sdp, this); return { type: "answer", sdp }; }
    async setLocalDescription(d: { sdp: string }) { this.localDescription = d; }
    async setRemoteDescription(d: { sdp: string }) {
      this.remote = offers.get(d.sdp);
      if (!d.sdp.startsWith("answer") || !this.remote) return;
      const a = this.channel, b = this.remote.channel, answerer = this.remote;
      a.other = b; b.other = a; b.tamper = tamper;
      setTimeout(() => { a.readyState = b.readyState = "open"; answerer.ondatachannel?.({ channel: b }); a.onopen?.(); });
    }
    addEventListener() {} removeEventListener() {}
    close() { this.channel.close(); }
  }
  const nodes = new Map<string, ReturnType<typeof node>>();
  const offline = new Set<string>();
  const blocked = new Set<string>();
  function node(user: string, device: string) {
    const store = createMediaStore(memoryBackend());
    const seen: Progress[] = [];
    const delivered: string[] = [];
    let locked = false;
    const t = createTransfers({
      me: () => ({ user, device }), store,
      allowed: (_conv, u) => !blocked.has(u),
      locked: () => locked,
      ice: () => [{ urls: ["stun:x", "turn:relay", "turns:relay"] }],
      connect: (c) => new FakePeer(c) as unknown as RTCPeerConnection,
      async send(to, conv, s: Signal) {
        const other = nodes.get(to);
        if (!other || offline.has(to)) return false;
        setTimeout(() => void other.t.signal({ user, device }, conv, s));
        return true;
      },
      changed: (_id, p) => seen.push(p),
      delivered: (id, p) => delivered.push(id + " " + p.device),
      timeouts: { answer: 150, open: 150, stall: 300 },
    });
    const me = { t, store, seen, delivered, peer: { user, device } as Peer, lock: () => (locked = true) };
    nodes.set(device, me);
    return me;
  }
  async function give(from: ReturnType<typeof node>, data: Uint8Array, pending: string[]) {
    const s = await seal(from.store, new Blob([data as BlobPart]));
    await from.store.put({ id: s.id, owner: from.peer.user, conv: "c", dir: "out", size: data.length, have: 99, done: true, at: Date.now(), pending });
    return { ...s, kind: "video", mime: "video/mp4", w: 1, h: 1 } as MediaItem;
  }
  return { node, give, offline, blocked, configs, setTamper: (f?: (d: any) => any) => (tamper = f) };
}
const until = async (ok: () => boolean, ms = 8000) => { const end = Date.now() + ms; while (!ok()) { if (Date.now() > end) throw new Error("timeout"); await new Promise((r) => setTimeout(r, 10)); } };
const data = (n = SEGMENT * 2 + 5000) => rnd(n);

describe("from device to device", () => {
  it("sends the file, checks it, tells the sender and closes the line; never a relay", async () => {
    const w = world();
    const ann = w.node("ann", "d_ann"), bob = w.node("bob", "d_bob");
    const bytes = data();
    const item = await w.give(ann, bytes, ["d_bob"]);
    await bob.t.want(item, "c", [ann.peer]);
    await until(() => bob.t.state(item.id)?.phase === "done" && ann.delivered.length === 1);
    expect(new Uint8Array(await (await unseal(bob.store, item)).arrayBuffer())).toEqual(bytes);
    expect((await ann.store.get(item.id))!.pending).toEqual([]);
    await until(() => ann.t.open() === 0 && bob.t.open() === 0);
    expect(JSON.stringify(w.configs)).not.toContain("turn");
    expect(directOnly([{ urls: "turn:a" }])).toEqual([]);
  });
  it("waits while the sender is away and continues when it says so", async () => {
    const w = world();
    const ann = w.node("ann", "d_ann"), bob = w.node("bob", "d_bob");
    const item = await w.give(ann, data(3000), ["d_bob"]);
    w.offline.add("d_ann");
    await bob.t.want(item, "c", [ann.peer]);
    await until(() => bob.t.state(item.id)?.phase === "waiting");
    w.offline.delete("d_ann");
    await ann.t.announce();
    await until(() => bob.t.state(item.id)?.phase === "done");
  });
  it("continues after an interruption from where it was", async () => {
    const w = world();
    const ann = w.node("ann", "d_ann"), bob = w.node("bob", "d_bob");
    const item = await w.give(ann, data(SEGMENT * 3), ["d_bob"]);
    let n = 0;
    w.setTamper((d) => (typeof d !== "string" && ++n > 40 ? null : d));
    await bob.t.want(item, "c", [ann.peer]);
    await until(() => bob.t.state(item.id)?.phase === "waiting");
    expect((await bob.store.get(item.id))!.have).toBe(1);
    const numbers: number[] = [];
    w.setTamper((d) => { if (typeof d !== "string") numbers.push(new DataView(d).getUint32(0)); return d; });
    bob.t.retry();
    await until(() => bob.t.state(item.id)?.phase === "done");
    expect(numbers[0]).toBe(32);
  });
  it.each([
    ["an oversized chunk", (d: any) => (typeof d === "string" ? d : new ArrayBuffer(70_000))],
    ["a wrong number", (d: any) => { if (typeof d !== "string") new DataView(d).setUint32(0, 7); return d; }],
    ["text instead of data", (d: any) => (typeof d === "string" ? d : "<html>")],
    ["changed contents", (d: any) => { if (typeof d !== "string") new Uint8Array(d)[9] ^= 1; return d; }],
  ])("stops at %s and keeps nothing", async (_name, f) => {
    const w = world();
    const ann = w.node("ann", "d_ann"), bob = w.node("bob", "d_bob");
    const item = await w.give(ann, data(CHUNK * 3), ["d_bob"]);
    w.setTamper(f);
    await bob.t.want(item, "c", [ann.peer]);
    await until(() => bob.t.state(item.id)?.phase === "broken");
    expect((await bob.store.get(item.id))?.done).toBeFalsy();
  });
  it("gives nothing to the blocked, to strangers, when locked or after deletion", async () => {
    const w = world();
    const ann = w.node("ann", "d_ann"), bob = w.node("bob", "d_bob");
    const item = await w.give(ann, data(3000), ["d_bob"]);
    w.blocked.add("bob");
    await bob.t.want(item, "c", [ann.peer]);
    await until(() => bob.t.state(item.id)?.phase === "waiting");
    w.blocked.clear();
    await ann.t.drop(item.id);
    bob.t.retry();
    await until(() => bob.t.state(item.id)?.phase === "waiting" && bob.t.open() === 0);
    const locked = await w.give(ann, data(3000), ["d_bob"]);
    ann.lock();
    await bob.t.want(locked, "c", [ann.peer]);
    await until(() => bob.t.state(locked.id)?.phase === "waiting");
  });
  it("can be paused, and is not restarted by itself", async () => {
    const w = world();
    const ann = w.node("ann", "d_ann"), bob = w.node("bob", "d_bob");
    const item = await w.give(ann, data(3000), []);
    w.offline.add("d_ann");
    await bob.t.want(item, "c", [ann.peer]);
    bob.t.pause(item.id);
    w.offline.clear();
    await bob.t.want(item, "c", [ann.peer]);
    expect(bob.t.state(item.id)?.phase).toBe("paused");
    await bob.t.want(item, "c", [ann.peer], "user");
    await until(() => bob.t.state(item.id)?.phase === "done");
  });
});

describe("stickers and effects from a newer app", () => {
  it("leaves an unknown sticker or effect away and keeps what it knows", () => {
    expect(readExtras({ st: "from-the-future", nc: 1 }, 5)).toEqual({});
    expect(readExtras({ st: "morning", nc: 1 }, 5)).toEqual({ sticker: "morning", nc: true });
    expect(parseFx({ b: "new", s: "new", r: [[0, 2, "new"]] }, 5)).toBeUndefined();
    expect(parseFx({ b: "frost", s: "aurora", r: [[0, 2, "new"], [0, 2, "glow"]] }, 5)).toEqual({ r: [[0, 2, "glow"]], b: "frost", s: "aurora" });
  });
});
