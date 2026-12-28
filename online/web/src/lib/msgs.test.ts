import { describe, expect, it } from "vitest";
import { createOutbox, markDelivered, merge, sortMsgs, type Msg, type Sent } from "./msgs";
import { createStore, type Shelf } from "./msgstore";

const msg = (cid: string, text = cid): Msg => ({ id: cid, cid, from: "me", mine: true, text, at: Date.now(), status: "sending" });

/** a server that stores by client id, and a line that can be cut before or after storing */
function world() {
  const stored: { cid: string; msgId: string; at: number }[] = [];
  const w = { stored, down: false, losesAnswer: false, refuse: "" };
  let n = 0;
  const post = async (_conv: string, m: Msg): Promise<Sent> => {
    await Promise.resolve();
    if (w.down) throw new TypeError("Failed to fetch");
    if (w.refuse) throw Object.assign(new Error(w.refuse), { status: 403, code: w.refuse });
    let s = stored.find((x) => x.cid === m.cid);
    if (!s) stored.push((s = { cid: m.cid!, msgId: "s" + ++n, at: 1000 + n }));
    if (w.losesAnswer) { w.losesAnswer = false; throw new TypeError("Failed to fetch"); }
    return { msgId: s.msgId, at: s.at };
  };
  return { w, box: createOutbox({ post, changed: () => {} }) };
}

describe("messages on their way", () => {
  it("keeps the order, and nothing overtakes while the connection is gone", async () => {
    const { w, box } = world();
    const list = [msg("a"), msg("b")];
    w.down = true;
    await box.push("c", list);
    expect(list.map((m) => [m.status, m.offline])).toEqual([["failed", true], ["failed", true]]);
    w.down = false;
    // a third one written after the line came back: the waiting ones go first
    const third = msg("c");
    void box.retry("c", list, true);
    list.push(third);
    await box.push("c", [third]);
    expect(w.stored.map((s) => s.cid)).toEqual(["a", "b", "c"]);
    expect(list.map((m) => m.status)).toEqual(["sent", "sent", "sent"]);
  });

  it("a retry after a lost answer stores nothing twice", async () => {
    const { w, box } = world();
    const list = [msg("a")];
    w.losesAnswer = true;
    await box.push("c", list);
    expect(list[0].status).toBe("failed");
    await box.retry("c", list);
    await box.retry("c", list);
    expect(w.stored).toHaveLength(1);
    expect(list[0]).toMatchObject({ id: "s1", status: "sent" });
  });

  it("a refusal (blocked) fails and does not go again by itself", async () => {
    const { w, box } = world();
    const list = [msg("a")];
    w.refuse = "blocked_by_you";
    await box.push("c", list);
    expect(list[0]).toMatchObject({ status: "failed", offline: false });
    w.refuse = "";
    await box.retry("c", list, true);
    expect(w.stored).toHaveLength(0);
    await box.retry("c", list);
    expect(w.stored).toHaveLength(1);
  });

  it("signing out stops the line", async () => {
    const { w, box } = world();
    const list = [msg("a"), msg("b")];
    const done = box.push("c", list);
    box.clear();
    await done;
    expect(w.stored.length).toBeLessThan(2);
  });
});

describe("the list of a chat", () => {
  it("takes the own message's echo for the waiting one and never doubles", () => {
    const list: Msg[] = [{ id: "s0", from: "x", mine: false, text: "hi", at: 10 }, msg("a")];
    const echo: Msg = { id: "s1", cid: "a", from: "me", mine: true, text: "a", at: 20, status: "sent" };
    merge(list, echo);
    merge(list, echo);
    merge(list, { id: "s0", from: "x", mine: false, text: "hi", at: 10 });
    expect(list.map((m) => m.id)).toEqual(["s0", "s1"]);
    expect(list[1].status).toBe("sent");
    markDelivered(list, ["s1"]);
    merge(list, echo);
    expect(list[1].status).toBe("delivered");
  });

  it("sorts by the server's time and keeps what waits at the end", () => {
    const list: Msg[] = [msg("w1"), { id: "b", from: "x", mine: false, text: "", at: 20 }, msg("w2"), { id: "a", from: "x", mine: false, text: "", at: 10 }];
    sortMsgs(list);
    expect(list.map((m) => m.id)).toEqual(["a", "b", "w1", "w2"]);
  });
});

function memory(): Shelf & { all: Map<string, unknown> } {
  const all = new Map<string, unknown>();
  return { all, get: async (k) => all.get(k), put: async (k, v) => void all.set(k, v), del: async (k) => void all.delete(k), keys: async () => [...all.keys()], clear: async () => all.clear() };
}

describe("the messages kept on the device", () => {
  it("are sealed, per account, and gone after sign-out", async () => {
    const shelf = memory();
    const store = createStore(shelf);
    await store.save("ann", "c:bob", { msgs: ["secret words"] });
    expect(await store.load("ann", "c:bob")).toEqual({ msgs: ["secret words"] });
    const key = [...shelf.all.values()].find((v) => v instanceof CryptoKey) as CryptoKey;
    expect(key.extractable).toBe(false);
    const record = shelf.all.get("ann|c:bob") as { ct: ArrayBuffer };
    expect(new TextDecoder().decode(record.ct)).not.toContain("secret");
    // another account neither sees it nor leaves it lying
    expect(await store.load("eve", "c:bob")).toBeUndefined();
    expect(await store.names("eve")).toEqual([]);
    expect(shelf.all.has("ann|c:bob")).toBe(false);
    await store.save("ann", "c:bob", 1);
    const late = store.save("ann", "list", 2);
    const wiped = store.wipe();
    await Promise.all([late, wiped]);
    expect(shelf.all.size).toBe(0);
  });

  it("a record moved under another name does not open", async () => {
    const shelf = memory();
    const store = createStore(shelf);
    await store.save("ann", "c:bob", "x");
    shelf.all.set("ann|c:eve", shelf.all.get("ann|c:bob"));
    expect(await store.load("ann", "c:eve")).toBeUndefined();
  });
});
