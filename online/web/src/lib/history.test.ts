import { describe, expect, it } from "vitest";
import { importInto, pieces, portable, filesOf, KEPT } from "./history";
import { generateKeyPair, openJson, sealJson, b64url } from "./crypto";
import type { Msg } from "./msgs";

const msg = (id: string, at: number, more: Partial<Msg> = {}): Msg => ({ id, from: "bob", mine: false, text: "text " + id, at, ...more });

describe("what is sent to another device", () => {
  it("leaves out unreadable, unsent and run out lines, and keeps the marks", () => {
    const list = [msg("a", 1), msg("b", 100, { bad: true }), msg("c", 100, { status: "failed", mine: true }), msg("d", 100, { rx: { me: "up" }, fresh: true }), msg("e", 101, { gone: true, text: "" })];
    const out = portable(list, 50);
    expect(out.map((m) => m.id)).toEqual(["d", "e"]);
    expect(out[0].rx).toEqual({ me: "up" });
    expect(out[0].fresh).toBeUndefined();
  });
  it("cuts into pieces below the limit and keeps every message in order", () => {
    const chats = ["x", "y", "z"].map((conv) => ({ conv, msgs: Array.from({ length: 100 }, (_, i) => msg(conv + i, i, { text: "ü".repeat(200) })) }));
    const parts = pieces(chats);
    expect(parts.length).toBeGreaterThan(3);
    for (const p of parts) expect(new TextEncoder().encode(JSON.stringify(p)).length).toBeLessThan(30_000);
    expect(parts.flat().flatMap((c) => c.msgs.map((m) => m.id))).toEqual(chats.flatMap((c) => c.msgs.map((m) => m.id)));
    // sealed it fits the server's limit of 48 KB
    const a = generateKeyPair(), b = generateKeyPair();
    for (const p of parts) {
      const blob = sealJson({ v: 1, ask: "0123456789abcdef", chats: p }, a, b64url(b.pub));
      expect(blob.length).toBeLessThan(48 * 1024);
      expect(openJson<any>(blob, b, b64url(a.pub)).chats).toEqual(p);
    }
  });
  it("has nothing to cut when there is nothing", () => expect(pieces([])).toEqual([]));
});

describe("putting it in on the other side", () => {
  it("adds once, however often the same piece comes, and in the order of time", () => {
    const list = [msg("c", 30)];
    const from = [msg("a", 10), msg("b", 20), msg("c", 30)];
    expect(importInto(list, from, "me")).toBe(2);
    expect(importInto(list, from, "me")).toBe(0);
    expect(list.map((m) => m.id)).toEqual(["a", "b", "c"]);
    expect(list[0].old).toBe(true);
    expect(list[2].old).toBeUndefined();
  });
  it("never brings back what was taken back, and takes back what was", () => {
    const list = [msg("a", 10, { gone: true, text: "" }), msg("b", 20)];
    importInto(list, [msg("a", 10), msg("b", 20, { gone: true, text: "" })], "me");
    expect(list.map((m) => [m.gone, m.text])).toEqual([[true, ""], [true, ""]]);
  });
  it("does not let another person's line take a message back", () => {
    const list = [msg("a", 10)];
    importInto(list, [msg("a", 10, { from: "carol", gone: true, text: "" })], "me");
    expect(list[0].text).toBe("text a");
  });
  it("adds reactions, keeps its own, and knows which lines are mine", () => {
    const list = [msg("a", 10, { rx: { me: "heart" } })];
    importInto(list, [msg("a", 10, { rx: { me: "up", bob: "up" } }), msg("b", 11, { from: "me", mine: false })], "me");
    expect(list[0].rx).toEqual({ me: "heart", bob: "up" });
    expect(list[1].mine).toBe(true);
  });
  it("keeps the newest of a full chat and ignores rubbish", () => {
    const list = Array.from({ length: KEPT }, (_, i) => msg("n" + i, 1000 + i));
    importInto(list, [msg("old", 1), null, { id: 5 }, "x"], "me");
    expect(list).toHaveLength(KEPT);
    expect(list[0].id).toBe("n0");
    expect(importInto(list, "nonsense", "me")).toBe(0);
  });
  it("names the files of brought over messages only", () => {
    const media = [{ id: "f1", size: 5 }] as any;
    expect(filesOf([{ conv: "bob", msgs: [msg("a", 1, { old: true, media }), msg("b", 2, { media })] }]).map((f) => f.msg.id)).toEqual(["a"]);
  });
});
