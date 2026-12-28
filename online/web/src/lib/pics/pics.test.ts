import { describe, expect, it } from "vitest";
import { xchacha20poly1305 } from "@noble/ciphers/chacha";
import { b64url } from "../crypto";
import { MAX_PAYLOAD, bytesOf } from "../media/types";
import { messagePic, parseGame, wire } from "../media/payload";
import { openPack, type Index } from "./pack";
import { memoryKept } from "./store";
import { collect, type Wire } from "./sync";

const enc = new TextEncoder();
function pack(list: [string, string, number[]][], n: number) {
  const head = enc.encode(JSON.stringify(list.map(([id, title, b]) => [id, title, b.length])));
  const plain = new Uint8Array(4 + head.length + list.reduce((a, x) => a + x[2].length, 0));
  new DataView(plain.buffer).setUint32(0, head.length, true);
  plain.set(head, 4);
  let at = 4 + head.length;
  for (const x of list) { plain.set(x[2], at); at += x[2].length; }
  const key = new Uint8Array(32).fill(n), nonce = new Uint8Array(24).fill(n);
  const sealed = xchacha20poly1305(key, nonce, enc.encode("obsydyn-online/v1/pics")).encrypt(plain);
  return { ref: { id: String(n).repeat(64).slice(0, 64), k: b64url(key) }, bytes: new Uint8Array([...nonce, ...sealed]) };
}

const one = pack([["native:a", "Celeste", [1, 2, 3]]], 1), two = pack([["steam:620", "Portal 2", [4]]], 2);
function server(list: (typeof one)[]) {
  const asked: string[] = [];
  const wire: Wire = {
    sets: async () => (asked.push("sets"), [{ device: "pc", blob: JSON.stringify({ t: "pics", v: 1, packs: list.map((p) => p.ref) }) }]),
    pack: async (_d, id) => (asked.push(id), list.find((p) => p.ref.id === id)!.bytes),
    pubOf: (d) => (d === "pc" ? "pub" : undefined),
    openList: (blob) => JSON.parse(blob) as Index,
  };
  return { wire, asked };
}

describe("game pictures", () => {
  it("opens a pack with its key only", () => {
    expect(openPack(one.bytes, one.ref.k)).toEqual([{ id: "native:a", title: "Celeste", jpeg: new Uint8Array([1, 2, 3]) }]);
    expect(() => openPack(one.bytes, two.ref.k)).toThrow();
    expect(() => openPack(one.bytes.slice(0, 20), one.ref.k)).toThrow();
  });

  it("fetches a pack once, keeps it sealed, shows it without a connection and drops what is gone", async () => {
    const kept = memoryKept();
    const first = server([one, two]);
    expect((await collect("u", kept, first.wire, true)).size).toBe(2);
    const again = server([one, two]);
    await collect("u", kept, again.wire, true);
    expect(again.asked).toEqual(["sets"]);
    const offline = server([]);
    expect((await collect("u", kept, offline.wire, false)).size).toBe(2);
    expect(offline.asked).toEqual([]);
    expect(new TextDecoder().decode(kept.data.get("pack:" + one.ref.id) as Uint8Array)).not.toContain("Celeste");
    expect((await collect("u", kept, server([two]).wire, true)).size).toBe(1);
    expect([...kept.data.keys()].sort()).toEqual(["pack:" + two.ref.id, "sets:u"]);
    expect((await collect("u", kept, server([]).wire, true)).size).toBe(0);
    expect((await collect("other", kept, offline.wire, false)).size).toBe(0);
  });

  it("puts a small picture into a message only when it is one and there is room", () => {
    const p = "/9j/" + "A".repeat(4000);
    expect(messagePic(p)).toBe(p);
    for (const bad of ["AAAA", "/9j/<", "/9j/" + "A".repeat(9000), 5]) expect(messagePic(bad)).toBeUndefined();
    expect(parseGame({ n: "A", p: "x" })).toEqual({ n: "A", k: "", i: "" });
    expect(wire("t", { pg: { n: "A", k: "", i: "", p } }, {}).pg?.p).toBe(p);
    const full = wire("x".repeat(8000), { pg: { n: "A", k: "", i: "", p } }, {});
    expect(full.pg).toEqual({ n: "A", k: "", i: "" });
    expect(bytesOf(JSON.stringify(full))).toBeLessThanOrEqual(MAX_PAYLOAD);
  });
});
