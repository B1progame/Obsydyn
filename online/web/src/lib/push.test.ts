import { afterEach, describe, expect, it, vi } from "vitest";

const KEY = "BAEC"; // any base64url bytes stand in for the server's public key
const script = (await import("../../public/sw.js?raw")).default;
const api = vi.fn(async (_m: string, path: string) => (path === "/api/push/key" ? { key: KEY } : { ok: true }));
vi.mock("./api", () => ({ api: (m: string, p: string) => api(m, p), ApiError: class {} }));

const store = new Map<string, string>();
vi.stubGlobal("localStorage", { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) });
vi.stubGlobal("window", { PushManager: class {} });

/** a browser that, like Safari and Chrome, refuses to subscribe until the service worker is active */
function browser(had: Uint8Array | null = null) {
  let active = false;
  const made: unknown[] = [];
  let dropped = 0;
  const current = had && { endpoint: "https://web.push.apple.com/old", options: { applicationServerKey: had.buffer }, unsubscribe: async () => { dropped++; } };
  const registration = {
    pushManager: {
      getSubscription: async () => current,
      subscribe: async (o: unknown) => {
        if (!active) throw new Error("Subscribing for push requires an active service worker");
        made.push(o);
        return { endpoint: "https://web.push.apple.com/new" };
      },
    },
  };
  vi.stubGlobal("navigator", { serviceWorker: { register: async () => registration, get ready() { active = true; return Promise.resolve(registration); } } });
  return { made, dropped: () => dropped };
}

describe("push subscription", () => {
  afterEach(() => { api.mockClear(); store.clear(); });

  it("waits for the service worker to be active before subscribing (first time on an iPhone)", async () => {
    const b = browser();
    const { syncPush, push } = await import("./ui.svelte");
    expect(await syncPush(true)).toBe(true);
    expect([b.made.length, push.failed, store.get("push")]).toEqual([1, false, "1"]);
    expect(api).toHaveBeenCalledWith("POST", "/api/push/subscribe");
  });

  it("replaces a subscription that was made for another server key", async () => {
    const b = browser(new Uint8Array([9, 9, 9]));
    const { syncPush } = await import("./ui.svelte");
    await syncPush(true);
    expect([b.dropped(), b.made.length]).toEqual([1, 1]);
  });
});

/** the service worker run by hand */
function worker(info: Record<string, unknown>, shownBefore: string[] = []) {
  const on: Record<string, (e: any) => void> = {};
  const shown: { title: string; body: string; tag: string; data: string }[] = [], closed: string[] = [], posted: unknown[] = [], opened: string[] = [];
  let pages: any[] = [];
  const self = {
    navigator: { userAgent: "Mozilla/5.0 (iPhone) AppleWebKit/605.1.15 Version/26.0 Safari/604.1", language: "de" },
    addEventListener: (k: string, f: (e: any) => void) => (on[k] = f),
    registration: {
      showNotification: async (title: string, o: any) => shown.push({ title, ...o }),
      getNotifications: async () => shownBefore.map((tag) => ({ tag, close: () => closed.push(tag) })),
    },
    clients: { matchAll: async () => pages, openWindow: async (u: string) => opened.push(u) },
  };
  new Function("self", "fetch", script)(self, async () => ({ json: async () => info }));
  const run = async (type: string, event: Record<string, unknown> = {}) => {
    let job: Promise<unknown> | undefined;
    on[type]({ ...event, waitUntil: (p: Promise<unknown>) => (job = p) });
    await job;
  };
  return { run, shown, closed, posted, opened, open: () => (pages = [{ postMessage: (m: unknown) => posted.push(m), focus: async () => {}, visibilityState: "hidden" }]) };
}

describe("service worker", () => {
  it("says who is calling, and the missed call takes its place", async () => {
    const ring = worker({ kind: "call", who: "user_anna", name: "Anna" });
    await ring.run("push");
    expect(ring.shown[0]).toMatchObject({ title: "Anna", body: "Ruft dich an", requireInteraction: true, tag: "obsydyn-call:user_anna", data: "/#/chats/user_anna" });
    const missed = worker({ kind: "missed", who: "user_anna", name: "Anna" }, [ring.shown[0].tag, "obsydyn-msg:user_anna"]);
    await missed.run("push");
    expect(missed.closed).toEqual(["obsydyn-call:user_anna"]);
    expect(missed.shown[0]).toMatchObject({ title: "Anna", body: "Verpasster Anruf", requireInteraction: false, tag: ring.shown[0].tag });
  });

  it("groups a chat's messages with a count and never shows text", async () => {
    const w = worker({ kind: "msg", conv: "user_anna", who: "user_anna", name: "Anna", count: 3, unread: 3 });
    await w.run("push");
    expect(w.shown[0]).toMatchObject({ title: "Anna", body: "3 neue Nachrichten", tag: "obsydyn-msg:user_anna" });
  });

  it("a tap tells the open app where to go instead of loading it again", async () => {
    const w = worker({});
    w.open();
    await w.run("notificationclick", { notification: { close: () => {}, data: "/#/chats/user_anna" } });
    expect([w.posted, w.opened]).toEqual([[{ type: "open", url: "/#/chats/user_anna" }], []]);
  });
});
