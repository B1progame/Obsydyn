import { Env } from "./env";
import { deviceGone } from "./party";
import { holdsBack } from "./manage";
import { runReminders, setReminder } from "./reminders";
import { reminderDue } from "./plans";
import { wake } from "./webpush";

/** how long a call invite or an ICE candidate waits for the other side's socket */
export const QUEUE_TTL = 5 * 60_000; // long enough that a page opened late still learns it missed a call
const QUEUE_MAX = 80;
/** a page pings every 5 s. A socket silent for longer may belong to a phone that has put the page to sleep:
 *  it still counts as connected, but what is sent into it is lost, so signals are kept as well */
export const FRESH_MS = 15_000;
const STALE_QUEUE_TTL = 60_000;
/** how long a party seat waits for a device whose connection dropped (a locked or switched-away phone) */
export const PARTY_GRACE_MS = 30_000;

type Attached = { deviceId?: string; at?: number; kicked?: boolean };

/**
 * One Hub Durable Object per user. It holds that user's WebSockets (hibernating, so idle sockets cost nothing),
 * forwards pushes it receives from the Worker, and keeps presence between friends.
 * Call signalling for a device whose socket is not there yet waits here for a few seconds.
 * It never sees plaintext: message and signalling payloads are opaque ciphertext blobs.
 */
export class Hub implements DurableObject {
  private seq = 0;
  private typedAt = 0;

  constructor(private ctx: DurableObjectState, private env: Env) {
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
  }

  private stub(id: string) {
    return this.env.HUB.get(this.env.HUB.idFromName(id));
  }

  async fetch(req: Request): Promise<Response> {
    const url = new URL(req.url);
    if (url.pathname === "/ws") return this.openSocket(req);
    if (req.method !== "POST") return new Response("not found", { status: 404 });
    const body = (await req.json().catch(() => ({}))) as any;
    switch (url.pathname) {
      case "/push": {
        if ((body.type === "signal" || body.type === "party-signal") && typeof body.toDevice === "string") {
          const sockets = this.ctx.getWebSockets(body.toDevice);
          if (!sockets.length) {
            await this.enqueue(body);
            return Response.json({ ok: true, queued: true });
          }
          if (!sockets.some((ws) => this.fresh(ws))) await this.enqueue(body, STALE_QUEUE_TTL);
        }
        this.broadcast(body);
        return Response.json({ ok: true, queued: false });
      }
      case "/kick": {
        const device = typeof body.device === "string" ? body.device : "";
        for (const ws of device ? this.ctx.getWebSockets(device) : this.ctx.getWebSockets()) {
          // thrown out, not dropped: no grace period for its party seat
          try { ws.serializeAttachment({ ...(ws.deserializeAttachment() as Attached | null), kicked: true }); } catch { /* closing */ }
          try { ws.close(1008, "bye"); } catch { /* already closing */ }
        }
        if (!device) await this.announce(false);
        return Response.json({ ok: true });
      }
      case "/remind": {
        await this.ctx.storage.put("remuser", String(body.user));
        await setReminder(this.ctx.storage, String(body.id), Number(body.at));
        return Response.json({ ok: true });
      }
      case "/devices":
        return Response.json({ devices: this.ctx.getWebSockets().map((w) => (w.deserializeAttachment() as { deviceId?: string } | null)?.deviceId ?? "").filter(Boolean) });
      case "/direct": {
        // to one device that is connected right now, or not at all: nothing waits here
        const sockets = this.ctx.getWebSockets(String(body.device));
        let delivered = false;
        for (const ws of sockets) {
          try { ws.send(JSON.stringify(body.msg)); delivered = true; } catch { /* closing */ }
        }
        return Response.json({ delivered });
      }
      case "/friends": {
        await this.ctx.storage.put("friends", Array.isArray(body.friends) ? body.friends.slice(0, 60) : []);
        if (this.ctx.getWebSockets().length) {
          this.broadcast({ type: "friends" });
          // a new friendship must show who is online at once, not only after the next reconnect
          this.broadcast({ type: "hello", online: await this.announce(true) });
        }
        return Response.json({ ok: true });
      }
      case "/presence": {
        this.broadcast({ type: "presence", user: String(body.from), online: body.online === true });
        return Response.json({ online: this.ctx.getWebSockets().length > 0 });
      }
    }
    return new Response("not found", { status: 404 });
  }

  private broadcast(msg: unknown) {
    const text = JSON.stringify(msg);
    for (const ws of this.ctx.getWebSockets()) {
      try { ws.send(text); } catch { /* socket is closing */ }
    }
  }

  private fresh(ws: WebSocket): boolean {
    const at = this.ctx.getWebSocketAutoResponseTimestamp?.(ws)?.getTime() ?? (ws.deserializeAttachment?.() as Attached | null)?.at ?? Date.now();
    return Date.now() - at < FRESH_MS;
  }

  private async enqueue(msg: unknown, ttl = QUEUE_TTL) {
    const key = `q:${String(Date.now()).padStart(15, "0")}:${String(this.seq++).padStart(6, "0")}`;
    await this.ctx.storage.put(key, { msg, exp: Date.now() + ttl });
    const all = await this.ctx.storage.list({ prefix: "q:" });
    if (all.size > QUEUE_MAX) await this.ctx.storage.delete([...all.keys()].slice(0, all.size - QUEUE_MAX));
  }

  /** Deliver what waited for this device, in order; drop what expired. */
  private async flush(ws: WebSocket, deviceId: string) {
    const all = await this.ctx.storage.list<{ msg: any; exp: number }>({ prefix: "q:" });
    const done: string[] = [];
    for (const [key, v] of all) {
      if (v.exp < Date.now()) done.push(key);
      else if (v.msg.toDevice === deviceId) {
        try { ws.send(JSON.stringify(v.msg)); done.push(key); } catch { /* try again on the next socket */ }
      }
    }
    if (done.length) await this.ctx.storage.delete(done);
  }

  private async openSocket(req: Request): Promise<Response> {
    if (req.headers.get("upgrade") !== "websocket") return new Response("expected websocket", { status: 426 });
    const userId = req.headers.get("x-user-id") ?? "";
    const deviceId = req.headers.get("x-device-id") ?? "";
    const friends = (req.headers.get("x-friends") ?? "").split(",").filter(Boolean).slice(0, 60);
    await this.ctx.storage.put({ friends, userId });
    const pair = new WebSocketPair();
    const first = this.ctx.getWebSockets().length === 0;
    this.ctx.acceptWebSocket(pair[1], deviceId ? [deviceId] : []);
    pair[1].serializeAttachment({ deviceId, at: Date.now() });
    if (deviceId) await this.ctx.storage.delete("gone:" + deviceId); // back in time: the seat is still theirs
    const online = first ? await this.announce(true) : ((await this.ctx.storage.get<string[]>("online")) ?? []);
    pair[1].send(JSON.stringify({ type: "hello", online }));
    if (deviceId) await this.flush(pair[1], deviceId);
    this.tellOwnDevices(pair[1]);
    return new Response(null, { status: 101, webSocket: pair[0] });
  }

  /** Tell all friends we came online / went offline; learn who of them is online right now. */
  private async announce(online: boolean): Promise<string[]> {
    const friends = (await this.ctx.storage.get<string[]>("friends")) ?? [];
    const userId = (await this.ctx.storage.get<string>("userId")) ?? "";
    const up: string[] = [];
    await Promise.all(friends.map(async (f) => {
      try {
        const r = await this.stub(f).fetch("https://hub/presence", { method: "POST", body: JSON.stringify({ from: userId, online }) });
        const j = (await r.json()) as { online: boolean };
        if (j.online) up.push(f);
      } catch { /* friend hub unreachable: treat as offline */ }
    }));
    await this.ctx.storage.put("online", up);
    return up;
  }

  /** Besides the ping (answered automatically), a page only says "typing": passed on to one friend's hub,
   *  never stored. The friend list kept here has no one in it who blocked or was blocked. */
  async webSocketMessage(_ws: WebSocket, data: string | ArrayBuffer): Promise<void> {
    if (typeof data !== "string" || data.length > 200) return;
    let m: { type?: unknown; to?: unknown };
    try { m = JSON.parse(data); } catch { return; }
    if (m?.type !== "typing" || typeof m.to !== "string") return;
    const now = Date.now();
    if (now - this.typedAt < 1000) return;
    this.typedAt = now;
    const userId = await this.ctx.storage.get<string>("userId");
    const friends = (await this.ctx.storage.get<string[]>("friends")) ?? [];
    if (!userId || !friends.includes(m.to)) return;
    // a locked account hears nothing, this included
    if (await holdsBack(this.env, m.to, { type: "typing", from: userId })) return;
    await this.stub(m.to).fetch("https://hub/push", { method: "POST", body: JSON.stringify({ type: "typing", from: userId }) });
  }

  async webSocketClose(ws: WebSocket, code: number): Promise<void> {
    try { ws.close(code === 1005 || code === 1006 ? 1000 : code, "bye"); } catch { /* already closed */ }
    await this.afterClose(ws);
  }

  async webSocketError(ws: WebSocket): Promise<void> {
    await this.afterClose(ws);
  }

  private async afterClose(ws: WebSocket) {
    const left = this.ctx.getWebSockets().filter((w) => w !== ws);
    const deviceId = (ws.deserializeAttachment() as { deviceId?: string } | null)?.deviceId;
    const userId = (await this.ctx.storage.get<string>("userId")) ?? "";
    if (deviceId && userId && !left.some((w) => (w.deserializeAttachment() as Attached | null)?.deviceId === deviceId)) {
      if ((ws.deserializeAttachment() as Attached | null)?.kicked) await this.leaveRooms(userId, deviceId);
      else {
        await this.ctx.storage.put("gone:" + deviceId, Date.now() + PARTY_GRACE_MS);
        const next = await this.ctx.storage.getAlarm();
        // a reminder far ahead may hold the alarm: the grace period must not wait for it
        if (!next || next > Date.now() + PARTY_GRACE_MS) await this.ctx.storage.setAlarm(Date.now() + PARTY_GRACE_MS);
      }
    }
    this.tellOwnDevices(ws);
    if (left.length === 0) await this.announce(false);
  }

  private async leaveRooms(userId: string, deviceId: string) {
    try {
      for (const p of await deviceGone(this.env, userId, deviceId)) {
        if (p.user === userId) this.broadcast(p.msg);
        else await this.stub(p.user).fetch("https://hub/push", { method: "POST", body: JSON.stringify(p.msg) });
      }
    } catch { /* the room list expires on its own */ }
  }

  /** Party seats whose grace has run out are given up, and due reminders go off. */
  async alarm(): Promise<void> {
    const userId = (await this.ctx.storage.get<string>("userId")) ?? "";
    let next = 0;
    for (const [key, until] of await this.ctx.storage.list<number>({ prefix: "gone:" })) {
      const deviceId = key.slice(5);
      if (until > Date.now() && !this.ctx.getWebSockets(deviceId).length) { next = next ? Math.min(next, until) : until; continue; }
      await this.ctx.storage.delete(key);
      if (userId && !this.ctx.getWebSockets(deviceId).length) await this.leaveRooms(userId, deviceId);
    }
    const reminder = await runReminders(this.ctx.storage, async (id) => {
      const user = (await this.ctx.storage.get<string>("remuser")) ?? "";
      const due = await reminderDue(this.env, user, id);
      if (!due) return;
      this.broadcast({ type: "plan-remind", id });
      await wake(this.env, user, "plan", undefined, due.peer);
    });
    if (reminder) next = next ? Math.min(next, reminder) : reminder;
    if (next) await this.ctx.storage.setAlarm(next);
  }

  /** "My PC" on the person's other devices: one of them just came or went. */
  private tellOwnDevices(changed: WebSocket) {
    for (const w of this.ctx.getWebSockets()) {
      if (w === changed) continue;
      try { w.send(JSON.stringify({ type: "pc" })); } catch { /* closing */ }
    }
  }
}
