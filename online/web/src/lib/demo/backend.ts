import { tx } from "../i18n.svelte";
// The demo "server": everything lives in this object, in memory, and is gone on reload.
// All people and numbers are made up. Messages are really sealed, so the normal client code reads them.
import { sampleWrapped } from "../wrapped/sample";
import { ApiError } from "../api";
import { b64url, generateKeyPair, sealJson, openJson, type KeyPair } from "../crypto";
import { sampleReports } from "../reports";

export interface DemoOptions {
  /** language of the sample messages */
  lang?: string;
  me: KeyPair;
  push: (msg: any) => void;
  replies: string[];
  now?: () => number;
  replyDelay?: number;
}

const MIN = 60_000;

export function createDemoBackend(o: DemoOptions) {
  const now = o.now ?? Date.now;
  const say2 = (de: string, en: string) => (!o.lang || o.lang === "de" ? de : o.lang === "en" ? en : tx(de, en));
  const person = (id: string, username: string, displayName: string) => {
    const key = generateKeyPair();
    return { id, username, displayName, key, devices: [{ id: id + "-d", pub: b64url(key.pub), label: "Obsydyn" }] };
  };
  const people = [
    person("mia", "mia_k", "Mia"), person("jonas", "jonas", "Jonas"), person("lena", "lenaplays", "Lena"),
    person("tarek", "tarek", "Tarek"), person("nora", "nora_w", "Nora"),
  ];
  const requester = person("pip", "pip_the_pilot", "Pip");
  const self = { id: "you", username: "player", displayName: "Player", isAdmin: true };
  let requests = [{ id: "req1", username: "robin_w", displayName: "Robin", via: "google.com", domain: "example.com", createdAt: Date.now() - 12 * 60_000 }];
  let invites = [{ id: "inv1", note: "Cousins", createdAt: Date.now() - 86400_000, expiresAt: Date.now() + 5 * 86400_000, maxUses: 3, uses: 1, revoked: false, used: false, needsApproval: true }];
  const devices = [
    { id: "you-d", pub: b64url(o.me.pub), label: "Obsydyn Konsole", created_at: now() - 40 * 86400_000, revoked: 0 },
    { id: "you-p", pub: b64url(generateKeyPair().pub), label: say2("Chrome auf Android", "Chrome on Android"), created_at: now() - 9 * 86400_000, revoked: 0 },
  ];
  let friends = [...people];
  let incoming = [requester];
  let outgoing: ReturnType<typeof person>[] = [];
  let groups = [{ id: "crew", name: say2("Freitagsrunde", "Friday crew"), owner: "you", members: ["you", "mia", "jonas", "lena"] }];
  let parties = [{ id: "party1", host: "jonas", invited: ["you", "jonas", "nora"], joined: ["jonas", "nora"] }];
  let seq = 0;
  let replyIndex = 0;
  let blocks: string[] = [];
  let pic = "";
  let mutes: { conv: string; until: number }[] = [];
  // the player's own PC: it shares its library, sealed like the real one
  const pcKey = generateKeyPair();
  devices.push({ id: "you-pc", pub: b64url(pcKey.pub), label: "Obsydyn PC", created_at: now() - 30 * 86400_000, revoked: 0 });
  let pcRunning: string | null = null;
  const pcSnapshot = () => ({
    t: "pc", v: 1, wrapv: 1, wrapped: sampleWrapped(), at: now(), name: say2("Wohnzimmer-PC", "Living room PC"), allowStart: true, running: pcRunning,
    drives: [{ name: "C:", free: 214e9, total: 1000e9 }, { name: "D:", free: 1310e9, total: 2000e9 }],
    downloads: [{ title: "Baldur's Gate 3", pct: 62, state: "active" }],
    games: [["Rocket League", 4210], ["Hollow Knight", 1980], ["Celeste", 760], ["Minecraft", 9120], ["Stardew Valley", 2400], ["Portal 2", 610]].map(([title, min], i) => ({ id: "demo:" + i, title, min })),
  });
  const trophies = (who2: string) => (who2 === "mia" || who2 === "jonas" ? {
    t: "trophies", v: 1, earned: who2 === "mia" ? 148 : 63, total: who2 === "mia" ? 260 : 190, games: who2 === "mia" ? 11 : 7,
    showcase: [{ name: "Night owl", game: "Celeste" }, { name: "Collector", game: "Minecraft" }],
    latest: [{ name: "Explorer", game: "Hollow Knight", at: now() - 3 * 3600_000 }],
  } : null);

  type Stored = { msgId: string; conv: string; from: string; fromDevice: string; blob: string; at: number };
  let messages: Stored[] = [];
  const who = (id: string) => [...people, requester].find((p) => p.id === id);

  function say(conv: string, from: string, text: string, at: number, extra: Record<string, unknown> = {}): Stored {
    const group = groups.some((g) => g.id === conv);
    const payload = { t: "text", text, ...(group ? { g: conv } : {}), ...extra };
    const sender = from === "you" ? o.me : who(from)!.key;
    const m = { msgId: "demo-" + String(++seq).padStart(16, "0"), conv, from, fromDevice: from === "you" ? "you-d" : from + "-d", blob: sealJson(payload, sender, devices[0].pub), at };
    messages.push(m);
    return m;
  }

  const t0 = now();
  say("mia", "mia", say2("Hast du die neue Insel schon gesehen?", "Have you seen the new island yet?"), t0 - 190 * MIN);
  say("mia", "you", say2("Noch nicht, ich komme heute Abend rein.", "Not yet, I will join tonight."), t0 - 188 * MIN);
  const chest = say("mia", "mia", say2("Ich habe dir eine Kiste am Leuchtturm versteckt.", "I hid a chest for you at the lighthouse."), t0 - 12 * MIN);
  say("mia", "you", say2("Danke", "Thanks"), t0 - 11 * MIN, { st: "thanks", nc: 1 });
  say("mia", "you", say2("Reaktion: Herz", "Reaction: Heart"), t0 - 11 * MIN + 1, { re: [chest.msgId, "heart"] });
  say("jonas", "you", say2("Gutes Spiel gestern!", "Good game yesterday!"), t0 - 1500 * MIN);
  say("jonas", "jonas", say2("Revanche um acht?", "Rematch at eight?"), t0 - 95 * MIN);
  say("lena", "lena", say2("Celeste Kapitel 7 ist geschafft.", "Celeste chapter 7 is done."), t0 - 2900 * MIN);
  say("crew", "lena", say2("Wer ist Freitag dabei?", "Who is in on Friday?"), t0 - 260 * MIN);
  say("crew", "jonas", say2("Ich, ab halb acht.", "Me, from half past seven."), t0 - 250 * MIN);
  say("crew", "you", say2("Bin auch dabei.", "Count me in."), t0 - 240 * MIN);

  // family: one linked child, reports sealed the way the console would do it
  const consoleKey = generateKeyPair();
  let children = [{ id: "kid1", nickname: "Kim", appPub: b64url(consoleKey.pub), createdAt: t0 - 60 * 86400_000, lastUpload: t0 - 25 * MIN, owner: true, parents: [{ id: "you", username: "player", displayName: "Player", owner: true, pending: false }] }];
  const reports = sampleReports(7, new Date(t0)).map((r) => ({ kind: r.kind, key: r.key, blob: sealJson(r.data, consoleKey, devices[0].pub) }));

  // for the layout audit: ?demo can also show a brand new account or very long names and texts
  const variant = globalThis.localStorage?.getItem("obsydyn-demo-variant");
  if (variant === "empty") {
    friends = []; incoming = []; groups = []; parties = []; messages = []; children = []; requests = []; invites = [];
  } else if (variant === "long") {
    const name = "Maximiliane-Alexandra von Hohenstaufen-X";
    self.displayName = name;
    for (const p of [...people, requester]) { p.displayName = (p.displayName + " " + name).slice(0, 40); p.username = (p.username + "_abcdefghijklmnopqrstuvwx").slice(0, 24); }
    for (const g of groups) g.name = "Freitagsrunde mit einem wirklich sehr langen Gruppennamen";
    for (const c of children) c.nickname = name;
    for (const i of invites) i.note = "Cousins, Cousinen und alle aus dem Sportverein vom letzten Sommer";
    for (const r of requests) r.displayName = name;
    say("mia", "mia", "Donaudampfschifffahrtsgesellschaftskapitaensanwaerterpruefungsordnung https://example.com/a/very/long/link/without/any/break/at/all/0123456789012345678901234567890123456789", t0 - MIN);
  }

  const view = (p: ReturnType<typeof person>) => ({ id: p.id, username: p.username, displayName: p.displayName, devices: p.devices });
  const groupView = (g: (typeof groups)[number]) => ({
    id: g.id, name: g.name, owner: g.owner,
    members: g.members.map((id) => (id === "you" ? { ...self, devices: devices.map(({ id, pub, label }) => ({ id, pub, label })) } : view(who(id)!))),
  });
  const partyView = (p: (typeof parties)[number]) => ({
    id: p.id, host: p.host,
    members: p.invited.map((id) => {
      const u = id === "you" ? self : who(id)!;
      const joined = p.joined.includes(id);
      return { id, username: u.username, displayName: u.displayName, joined, deviceId: joined ? id + "-d" : "", pub: joined ? (id === "you" ? devices[0].pub : who(id)!.devices[0].pub) : "" };
    }),
  });

  function reply(conv: string) {
    const g = groups.find((x) => x.id === conv);
    const from = g ? g.members.find((m) => m !== "you")! : conv;
    if (!who(from)) return;
    const text = o.replies[replyIndex++ % o.replies.length];
    setTimeout(() => {
      const m = say(conv, from, text, now());
      o.push({ type: "msg", ...m, toDevice: "you-d" });
    }, o.replyDelay ?? 1600);
  }

  function accept(userId: string) {
    const p = incoming.find((x) => x.id === userId) ?? outgoing.find((x) => x.id === userId);
    if (!p) return;
    incoming = incoming.filter((x) => x.id !== userId);
    outgoing = outgoing.filter((x) => x.id !== userId);
    friends.push(p);
  }

  async function handle(method: string, path: string, body: any = {}): Promise<unknown> {
    const url = new URL(path, "http://demo.invalid");
    const p = url.pathname;
    const seg = p.split("/").slice(2);
    const ok = { ok: true };

    if (p === "/api/me" && method === "GET") return { user: self, deviceId: "you-d", devices: devices.map((d) => ({ ...d })), passkeys: 1, identities: [] };
    // a parent has nothing to switch here (that is the app on the PC); the locked page is a preview from the profile
    if (p === "/api/manage") return { managed: false, locked: false, opensAt: 0, by: "", calls: false, friends: false, groups: false, pc: "", infoSeen: 1, offer: null };
    if (p === "/api/server-info") return { name: "Demo" };
    if (p === "/api/info/seen" || p === "/api/report") return { ok: true, toParent: false };
    if (p === "/api/report/people") return { people: friends.map((f) => ({ id: f.id, username: f.username, displayName: f.displayName })) };
    if (p === "/api/admin/reports") return { reports: [] };
    if (p === "/api/admin/managed") return { managed: [{ id: "kid", username: "kiddo", displayName: "Kiddo", pc: "Family PC" }] };
    if (p.startsWith("/api/admin/managed/") || p.startsWith("/api/admin/reports/")) return ok;
    if (p === "/api/admin") return { requests, invites, users: [{ id: self.id, username: self.username, displayName: self.displayName, isAdmin: true, blocked: false }] };
    if (p.startsWith("/api/admin/requests/")) { requests = requests.filter((r) => !p.endsWith(r.id)); return ok; }
    if (p === "/api/admin/invites" && method === "POST") { invites = [{ ...invites[0], id: "inv" + Date.now() + invites.length, note: String(body.note ?? ""), maxUses: Number(body.uses) || 1, uses: 0, needsApproval: body.approve !== false }, ...invites]; return { id: invites[0].id, code: "demo-demo-demo" }; }
    if (p.startsWith("/api/admin/users/") || p.startsWith("/api/admin/block/")) return ok;
    if (p.startsWith("/api/admin/invites/")) { invites = invites.filter((i) => !p.endsWith(i.id)); return ok; }
    if (p === "/api/push/key") return { key: null };
    if (p === "/api/auth/providers") return { firebase: null, discord: false };
    if (p === "/api/backup") return ok;
    if (p.startsWith("/api/devices/link/")) return { label: "Obsydyn PC", pub: devices[0].pub };
    if (p === "/api/devices/link") return ok;
    if (p === "/api/avatars") return { urls: pic ? { you: pic } : {} };
    if (p === "/api/me/avatar") { pic = method === "PUT" ? "data:image/" + (String(body.data).startsWith("UklG") ? "webp" : "jpeg") + ";base64," + String(body.data).replace(/-/g, "+").replace(/_/g, "/") : ""; return ok; }
    if (p === "/api/me" && method === "PATCH") { self.displayName = String(body.displayName).trim(); return ok; }
    if (p === "/api/me" && method === "DELETE") return ok;
    if (p === "/api/auth/logout") return ok;
    if (seg[0] === "devices" && method === "DELETE") { devices.splice(devices.findIndex((d) => d.id === seg[1]), 1); return ok; }

    if (p === "/api/mutes" && method === "GET") return { mutes };
    if (method === "GET" && p === "/api/plans") return { plans: [] };
    if (method === "GET" && p === "/api/quests") return { circles: [] };
    if (method === "GET" && seg[0] === "showcase") return seg[1] ? { showcase: null } : { on: false, pick: null, list: null };
    if (p === "/api/mutes") {
      mutes = mutes.filter((m) => m.conv !== body.conv);
      if (body.hours !== null) mutes.push({ conv: body.conv, until: body.hours ? now() + body.hours * 3600_000 : 0 });
      return ok;
    }
    if (p === "/api/blocks" && method === "GET") return { blocked: blocks.map((id) => who(id)).filter(Boolean).map((x) => ({ id: x!.id, username: x!.username, displayName: x!.displayName })) };
    if (p === "/api/blocks") { blocks = [...new Set([...blocks, String(body.userId)])]; return ok; }
    if (seg[0] === "blocks" && method === "DELETE") { blocks = blocks.filter((b) => b !== seg[1]); return ok; }
    if (p === "/api/pc" && method === "GET") return { pcs: [{ device: "you-pc", label: "Obsydyn PC", online: true, at: now(), blob: sealJson(pcSnapshot(), pcKey, devices[0].pub) }] };
    if (p === "/api/pc/command") {
      const c = openJson<{ id: string; nonce: string }>(body.blob, pcKey, devices[0].pub);
      const game = pcSnapshot().games.find((g) => g.id === c.id);
      const status = pcRunning ? "game_running" : game ? "started" : "unknown_game";
      if (status === "started") pcRunning = String(game!.title);
      setTimeout(() => {
        o.push({ type: "pc-result", fromDevice: "you-pc", toDevice: "you-d", blob: sealJson({ t: "result", nonce: c.nonce, status }, pcKey, devices[0].pub) });
        o.push({ type: "pc" });
      }, o.replyDelay ?? 700);
      return ok;
    }
    if (seg[0] === "trophies" && method === "GET") {
      const data = trophies(seg[1]);
      return { trophies: data ? [{ device: seg[1] + "-d", at: now(), blob: sealJson(data, who(seg[1])!.key, devices[0].pub) }] : [] };
    }

    if (p === "/api/friends" && method === "GET") {
      const small = (x: ReturnType<typeof person>) => ({ id: x.id, username: x.username, displayName: x.displayName });
      return { friends: friends.map((f) => ({ ...view(f), ...(blocks.includes(f.id) ? { blocked: true } : {}) })), incoming: incoming.map(small), outgoing: outgoing.map(small) };
    }
    if (p === "/api/friends/request") {
      const name = String(body.username).trim().toLowerCase();
      if (name === self.username) throw new ApiError(400, "cannot_add_self");
      if (friends.some((f) => f.username === name)) throw new ApiError(409, "already_friends");
      if (!/^[a-z0-9_]{3,24}$/.test(name)) throw new ApiError(400, "bad_username");
      const found = incoming.find((x) => x.username === name);
      if (found) { accept(found.id); return { ok: true, status: "accepted" }; }
      outgoing.push(person("new" + ++seq, name, name));
      return { ok: true, status: "pending" };
    }
    if (p === "/api/friends/respond") {
      if (body.accept) accept(body.userId); else incoming = incoming.filter((x) => x.id !== body.userId);
      return ok;
    }
    if (seg[0] === "friends" && method === "DELETE") {
      friends = friends.filter((f) => f.id !== seg[1]);
      messages = messages.filter((m) => m.conv !== seg[1]);
      return ok;
    }

    if (p === "/api/inbox") {
      const latest = new Map<string, Stored>();
      for (const m of messages) if (!latest.has(m.conv) || latest.get(m.conv)!.at < m.at) latest.set(m.conv, m);
      return { latest: [...latest.values()] };
    }
    if (p === "/api/messages" && method === "GET") return { messages: messages.filter((m) => m.conv === url.searchParams.get("conv")).sort((a, b) => a.at - b.at) };
    // one message: the demo has one copy of each, so both ways remove it
    if (p === "/api/message" && method === "DELETE") { messages = messages.filter((m) => m.msgId !== url.searchParams.get("id")); return ok; }
    if (p === "/api/p2p") return { delivered: false };
    if (p === "/api/messages" && method === "DELETE") { messages = messages.filter((m) => m.conv !== url.searchParams.get("conv")); return ok; }
    const send = (conv: string) => {
      const mine = body.copies.find((c: any) => c.device === "you-d");
      // what was sent is kept as it is (media, effects); only a plain message gets an answer
      const { del, re } = openJson<{ del?: unknown; re?: unknown }>(mine.blob, o.me, devices[0].pub);
      const m = { msgId: "demo-" + String(++seq).padStart(16, "0"), conv, from: "you", fromDevice: "you-d", blob: mine.blob as string, at: now() };
      messages.push(m);
      if (!del && !re) reply(conv);
      return { msgId: m.msgId, at: m.at };
    };
    if (p === "/api/messages" && method === "POST") return send(body.to);

    if (p === "/api/groups" && method === "GET") return { groups: groups.map(groupView) };
    if (p === "/api/groups" && method === "POST") {
      const id = "g" + ++seq;
      groups.push({ id, name: String(body.name).trim(), owner: "you", members: ["you", ...body.members] });
      return { id };
    }
    if (seg[0] === "groups" && method === "DELETE") { groups = groups.filter((g) => g.id !== seg[1]); messages = messages.filter((m) => m.conv !== seg[1]); return ok; }
    if (seg[0] === "groups" && seg[2] === "messages") return send(seg[1]);

    if (p === "/api/party" && method === "GET") return { parties: parties.map(partyView) };
    if (p === "/api/party" && method === "POST") {
      const id = "p" + ++seq;
      parties = [{ id, host: "you", invited: ["you", ...body.invite], joined: ["you", ...body.invite.slice(0, 4)] }, ...parties];
      return { id };
    }
    if (seg[0] === "party") {
      const room = parties.find((x) => x.id === seg[1]);
      if (!room) throw new ApiError(404, "no_party");
      if (seg[2] === "join") { if (!room.joined.includes("you")) room.joined.push("you"); return ok; }
      if (seg[2] === "leave") { parties = parties.filter((x) => x !== room); return ok; }
      if (seg[2] === "invite") { room.invited.push(...body.invite.filter((x: string) => !room.invited.includes(x))); return ok; }
      return ok;
    }

    if (p === "/api/parent/children" && method === "GET") return { children, invites: [], maxParents: 4 };
    if (p === "/api/parent/reports") return { reports: url.searchParams.get("child") === "kid1" ? reports : [] };
    if (p === "/api/parent/link") {
      const id = "kid" + ++seq;
      children = [...children, { id, nickname: body.nickname, appPub: b64url(generateKeyPair().pub), createdAt: now(), lastUpload: null as any, owner: true, parents: [{ id: self.id, username: self.username, displayName: self.displayName, owner: true, pending: false }] }];
      return { id, appPub: children.at(-1)!.appPub };
    }
    if (seg[0] === "parent" && seg[1] === "children" && seg[3] === "parents") {
      const c = children.find((x) => x.id === seg[2]);
      if (!c) throw new ApiError(404, "no_child");
      const f = people.find((x) => x.id === body?.userId);
      if (method === "POST" && f) c.parents = [...c.parents, { id: f.id, username: f.username, displayName: f.displayName, owner: false, pending: true }];
      else if (seg[4] === self.id) children = children.filter((x) => x !== c);
      else c.parents = c.parents.filter((x) => x.id !== seg[4]);
      return ok;
    }
    if (seg[0] === "parent" && seg[1] === "children" && method === "DELETE") { children = children.filter((c) => c.id !== seg[2]); return ok; }

    throw new ApiError(404, "not_found");
  }

  return { handle, onlineIds: ["mia", "jonas", "nora"] };
}
