import { describe, expect, it, vi } from "vitest";
import { createDemoBackend } from "./backend";
import { blockNetwork, DemoBlocked } from "./guard";
import { generateKeyPair, openJson, sealJson, b64url } from "../crypto";

const me = generateKeyPair();
const make = (push = (_: any) => {}) => createDemoBackend({ me, push, replies: ["ok"], replyDelay: 1 });

async function keysOf(api: ReturnType<typeof make>["handle"]) {
  const friends = ((await api("GET", "/api/friends")) as any).friends;
  const groups = ((await api("GET", "/api/groups")) as any).groups;
  const self = ((await api("GET", "/api/me")) as any).devices;
  return { friends, groups, self };
}

describe("demo backend", () => {
  it("serves really sealed messages that the normal client code can open", async () => {
    const { handle } = make();
    const { friends } = await keysOf(handle);
    const msgs = ((await handle("GET", "/api/messages?conv=mia")) as any).messages;
    expect(msgs.length).toBeGreaterThan(1);
    const mia = friends.find((f: any) => f.id === "mia");
    const theirs = msgs.find((m: any) => m.from === "mia");
    expect(openJson<any>(theirs.blob, me, mia.devices[0].pub).text).toContain("Insel");
    expect(theirs.blob).not.toContain("Insel");
  });

  it("answers a sent message through the push channel, group messages bound to the group", async () => {
    const pushed: any[] = [];
    const { handle } = make((m) => pushed.push(m));
    const { groups, self } = await keysOf(handle);
    const blob = sealJson({ t: "text", text: "Hallo", g: "crew" }, me, self[0].pub);
    await handle("POST", "/api/groups/crew/messages", { copies: [{ device: "you-d", blob }] });
    await new Promise((r) => setTimeout(r, 20));
    expect(pushed).toHaveLength(1);
    const sender = groups[0].members.find((m: any) => m.id === pushed[0].from);
    expect(openJson<any>(pushed[0].blob, me, sender.devices[0].pub)).toMatchObject({ text: "ok", g: "crew" });
  });

  it("keeps changes in memory only: a new instance starts over", async () => {
    const a = make();
    await a.handle("DELETE", "/api/friends/mia");
    await a.handle("PATCH", "/api/me", { displayName: "Else" });
    expect((await keysOf(a.handle)).friends.map((f: any) => f.id)).not.toContain("mia");
    const b = make();
    expect((await keysOf(b.handle)).friends.map((f: any) => f.id)).toContain("mia");
    expect(((await b.handle("GET", "/api/me")) as any).user.displayName).toBe("Player");
  });

  it("never touches the network", async () => {
    const spy = vi.spyOn(globalThis, "fetch");
    const { handle } = make();
    for (const p of ["/api/me", "/api/friends", "/api/inbox", "/api/party", "/api/parent/children", "/api/parent/reports?child=kid1"]) await handle("GET", p);
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });
});

describe("demo network lock", () => {
  it("refuses fetch, sockets, XHR, peer connections and beacons, and cannot be undone", async () => {
    const g: any = { fetch: () => "real", WebSocket: class {}, XMLHttpRequest: class {}, RTCPeerConnection: class {}, navigator: { sendBeacon: () => true } };
    blockNetwork(g);
    await expect(g.fetch("/api/messages")).rejects.toThrow(DemoBlocked);
    for (const name of ["WebSocket", "XMLHttpRequest", "RTCPeerConnection", "EventSource"]) expect(() => new g[name]("x")).toThrow(DemoBlocked);
    expect(g.navigator.sendBeacon("/x", "y")).toBe(false);
    expect(() => { "use strict"; g.fetch = () => "again"; }).toThrow();
  });
});

describe("group sealing", () => {
  it("each member can open only their own copy", () => {
    const sender = generateKeyPair(), a = generateKeyPair(), b = generateKeyPair();
    const forA = sealJson({ text: "hi", g: "crew" }, sender, b64url(a.pub));
    const forB = sealJson({ text: "hi", g: "crew" }, sender, b64url(b.pub));
    expect(openJson<any>(forA, a, b64url(sender.pub))).toEqual({ text: "hi", g: "crew" });
    expect(openJson<any>(forB, b, b64url(sender.pub)).text).toBe("hi");
    expect(() => openJson(forA, b, b64url(sender.pub))).toThrow();
  });
});
