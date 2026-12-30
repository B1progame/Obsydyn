import { Hub } from "./hub";
import { Env, HttpError, Session } from "./env";
import * as auth from "./auth";
import * as social from "./social";
import * as parent from "./parent";
import * as coparents from "./coparents";
import * as admin from "./admin";
import * as groups from "./groups";
import * as delivery from "./delivery";
import * as webpush from "./webpush";
import * as party from "./party";
import * as devices from "./devices";
import * as oauth from "./oauth";
import * as applink from "./applink";
import * as blocks from "./blocks";
import * as mypc from "./mypc";
import * as pics from "./pics";
import * as avatars from "./avatars";
import * as manage from "./manage";
import * as report from "./report";
import * as relay from "./relay";
import * as plans from "./plans";
import * as quests from "./quests";
import * as showcase from "./showcase";
import * as p2p from "./p2p";
import * as retract from "./retract";
import * as history from "./history";
import release from "../../version.json";
import { WebAuthnApi, realWebAuthn } from "./webauthn";
import { json, memLimit } from "./util";

export { Hub };

export function securityHeaders(h: Headers, req: Request) {
  const host = new URL(req.url).host;
  const dev = /^(localhost|127\.0\.0\.1)/.test(host);
  h.set("content-security-policy", [
    "default-src 'self'",
    "script-src 'self' https://apis.google.com 'wasm-unsafe-eval'", // the last one: WebAssembly (noise removal), no eval of text
    "frame-src https://*.firebaseapp.com",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "media-src 'self' blob:",
    `connect-src 'self' ${dev ? "ws://" : "wss://"}${host} https://identitytoolkit.googleapis.com https://securetoken.googleapis.com`,
    "font-src 'self'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; "));
  h.set("x-content-type-options", "nosniff");
  h.set("referrer-policy", "no-referrer");
  h.set("cross-origin-opener-policy", "same-origin-allow-popups");
  h.set("permissions-policy", "camera=(self), microphone=(self), display-capture=(self), geolocation=(), payment=()");
  h.set("strict-transport-security", "max-age=31536000; includeSubDomains");
  h.set("x-frame-options", "DENY");
  h.set("x-robots-tag", "noindex, nofollow, noarchive"); // a private site: not for search engines
}

function finish(res: Response, req: Request): Response {
  const r = new Response(res.body, res);
  securityHeaders(r.headers, req);
  return r;
}

/** hands something to a person's open pages */
const toHub = (env: Env, user: string, msg: unknown) =>
  env.HUB.get(env.HUB.idFromName(user)).fetch("https://hub/push", { method: "POST", body: JSON.stringify(msg) });

async function pushTo(env: Env, user: string, msg: unknown) {
  // locked by the parents: it waits (a message stays stored) or rings out unanswered
  if (await manage.holdsBack(env, user, msg)) return;
  await toHub(env, user, msg);
  await wakeFor(env, user, msg);
}

/** Open pages get a sent message at once and side by side; waking closed ones (a call to a push service)
 *  goes on after the answer, so the writer does not wait for it. The message is stored before this. */
const quietly = (url: URL, push: { user: string; msg: unknown }[]) =>
  url.searchParams.has("quiet") ? push.map((p) => ({ user: p.user, msg: { ...(p.msg as object), quiet: true } })) : push;

async function deliver(env: Env, push: { user: string; msg: unknown }[], later?: ExecutionContext) {
  // a hub that does not answer loses nothing: the message is in the database and the next sync brings it
  const held = await Promise.all(push.map((p) => manage.holdsBack(env, p.user, p.msg)));
  push = push.filter((_, i) => !held[i]);
  await Promise.allSettled(push.map((p) => toHub(env, p.user, p.msg)));
  const wake = (async () => {
    for (const p of push) await wakeFor(env, p.user, p.msg);
    if (env.RETENTION_DAYS && Math.random() < 0.002) await social.purgeOld(env);
  })().catch((e) => console.error("wake", e instanceof Error ? e.message : String(e)));
  if (later) later.waitUntil(wake);
  else await wake;
}

async function wakeFor(env: Env, user: string, msg: unknown) {
  // messages and party invitations also wake a closed page (never for one's own copies, never for a muted
  // chat). Calls wake it from /api/signal, which knows whether a signal rings, ends, or is just plumbing.
  const m = msg as { type?: string; from?: string; conv?: string; invite?: string; quiet?: boolean };
  if (m.quiet) return; // a reaction or a taking back: there for an open page, no reason to wake a phone
  if (m.type === "msg" && m.from !== user && !(m.conv && (await blocks.isMuted(env, user, m.conv)))) await webpush.wake(env, user, "msg", undefined, m.conv);
  if (m.type === "party" && m.invite && m.from !== user) await webpush.wake(env, user, "party", undefined, m.from);
  if (m.type === "plans" && m.invite && m.from !== user) await webpush.wake(env, user, "plan", undefined, m.invite);
}

/** closes a person's live connections (or one device's): the session is gone, the open socket must go too */
async function kick(env: Env, user: string, device?: string) {
  await env.HUB.get(env.HUB.idFromName(user)).fetch("https://hub/kick", { method: "POST", body: JSON.stringify({ device }) });
}

/** what a device that lost its place had put here, or had been sent, goes at once */
async function forgetDevices(env: Env, user: string, devices: string[]) {
  for (const d of devices) {
    await env.DB.prepare("DELETE FROM sealed WHERE owner = ?1 AND (src_device = ?2 OR dst_device = ?2)").bind(user, d).run();
    await env.DB.prepare("DELETE FROM sealed WHERE kind = 'trophies' AND dst_device = ?").bind(d).run();
    await history.forgetDevice(env, user, d);
    await kick(env, user, d);
  }
}

async function onlineDevices(env: Env, user: string): Promise<string[]> {
  const r = await env.HUB.get(env.HUB.idFromName(user)).fetch("https://hub/devices", { method: "POST" });
  return ((await r.json()) as { devices: string[] }).devices;
}

/** the session, unless the account is blocked */
async function usable(req: Request, env: Env) {
  const s = await auth.authenticate(req, env);
  return s?.blocked ? null : s;
}

/** a browser that waits for approval listens in its own hub: it hears "look again" and nothing else */
const waitHub = (env: Env, device: string) => env.HUB.get(env.HUB.idFromName("wait:" + device));
async function tellWaiting(env: Env, device: string) {
  await waitHub(env, device).fetch("https://hub/push", { method: "POST", body: JSON.stringify({ type: "recheck" }) });
}

/** remembered so the owner of a waiting device can see which of their devices are around */
async function seen(env: Env, s: Session) {
  // at most every five minutes: a row written on each look would use up the free plan's daily writes
  if (s.approved) await env.DB.prepare("UPDATE devices SET last_seen = ?1 WHERE id = ?2 AND user_id = ?3 AND (last_seen IS NULL OR last_seen < ?1 - 300000)").bind(Date.now(), s.deviceId, s.userId).run();
}

async function refreshFriends(env: Env, users: string[]) {
  for (const u of users) {
    const ids = await social.presenceIds(env, u);
    await env.HUB.get(env.HUB.idFromName(u)).fetch("https://hub/friends", { method: "POST", body: JSON.stringify({ friends: ids }) });
  }
}

/** The owner's open pages refresh their list of waiting people. */
async function tellAdmins(env: Env) {
  const admins = await env.DB.prepare("SELECT id FROM users WHERE is_admin = 1").all<{ id: string }>();
  for (const a of admins.results) await pushTo(env, a.id, { type: "requests" });
}

/** browsers refuse port 53, and a refused address delays every connection (5349 is another port and stays) */
export function usableIce(list: unknown): unknown {
  if (!Array.isArray(list)) return list;
  return list.map((s: { urls?: string | string[] }) => ({ ...s, urls: [s.urls ?? []].flat().filter((u) => !/:53(\?|$)/.test(u)) })).filter((s) => s.urls.length);
}

/** one relay credential from Cloudflare; how many and for whom is decided in relay.ts */
const mintTurn: relay.Mint = async (env, ttl) => {
  try {
    const r = await fetch(`https://rtc.live.cloudflare.com/v1/turn/keys/${env.TURN_KEY_ID}/credentials/generate-ice-servers`, {
      method: "POST",
      headers: { authorization: `Bearer ${env.TURN_API_TOKEN}`, "content-type": "application/json" },
      body: JSON.stringify({ ttl }),
    });
    if (!r.ok) return null;
    const j = (await r.json()) as { iceServers: unknown };
    const username = [j.iceServers ?? []].flat().map((x) => (x as { username?: string }).username).find(Boolean);
    return { iceServers: usableIce(j.iceServers), username: username ?? "" };
  } catch {
    return null;
  }
};

export async function route(req: Request, env: Env, wa: WebAuthnApi = realWebAuthn, http: oauth.Http = (input, init) => fetch(input, init), ctx?: ExecutionContext): Promise<Response> {
  const url = new URL(req.url);
  const path = url.pathname;
  const m = req.method;
  const isApp = path.startsWith("/api/app/");

  // sign-ins and messages never travel unencrypted, whatever the zone settings say
  if (url.protocol === "http:" && !auth.isLocal(env) && !["localhost", "127.0.0.1"].includes(url.hostname)) throw new HttpError(403, "https_only");

  // a live server without its secrets answers nothing, so nobody can get in before the owner has set it up
  if (!auth.isLocal(env) && !auth.startCode(env) && !env.ADMIN_EMAILS && path !== "/api/health") throw new HttpError(503, "not_set_up");

  // CSRF / CORS lock: browser calls must come from an allowed origin. No ACAO header is ever sent (same origin).
  const origin = req.headers.get("origin");
  // A bearer header cannot be set by another website (that would need CORS), so it needs no origin check.
  const bearer = req.headers.has("authorization");
  if (m !== "GET" && m !== "HEAD" && !isApp && !bearer) {
    if (!origin || !auth.origins(env).includes(origin)) throw new HttpError(403, "bad_origin");
  }
  if (m === "OPTIONS") return new Response(null, { status: 204 });

  // public + auth
  if (m === "POST" && path === "/api/auth/register/options") return auth.registerOptions(req, env, wa);
  if (m === "POST" && path === "/api/auth/register/verify") {
    const res = await auth.registerVerify(req, env, wa);
    await tellAdmins(env);
    return res;
  }
  if (m === "POST" && path === "/api/auth/login/options") return auth.loginOptions(req, env, wa);
  if (m === "POST" && path === "/api/auth/login/verify") return auth.loginVerify(req, env, wa);
  // sign in by confirming a code on a device that is signed in already
  if (m === "POST" && path === "/api/auth/code/start") return applink.start(req, env, true);
  if (m === "POST" && path === "/api/auth/code/token") return applink.token(req, env, true);
  if (m === "POST" && path === "/api/auth/logout") {
    const leaving = bearer ? await auth.authenticate(req, env) : null;
    const res = await auth.logout(req, env);
    // the app's device is gone now: open pages of the same person reload their device list
    if (leaving) {
      await forgetDevices(env, leaving.userId, [leaving.deviceId]);
      await pushTo(env, leaving.userId, { type: "devices" });
    }
    return res;
  }
  if (path === "/api/health") return json({ ok: true });
  if (m === "GET" && path === "/api/version") return json({ version: release.version, date: release.date });
  // lets the desktop app check an address someone typed; nothing personal in here
  if (m === "GET" && path === "/api/server-info") return json({ product: "obsydyn-online", protocol: 1, minProtocol: 1, name: (env.SERVER_NAME ?? "").trim().slice(0, 60) || "Obsydyn Online" });
  if (m === "GET" && path === "/api/auth/providers") return oauth.providers(env);
  // a page that was refused asks whether its device is really gone (removed, or the account deleted): only then
  // does it throw away what it keeps. A session that merely ran out keeps everything for the next sign-in.
  if (m === "POST" && path === "/api/auth/device-state") return devices.deviceState(req, env);
  if (m === "POST" && path === "/api/auth/device-challenge") return devices.deviceChallenge(req, env);
  if (m === "GET" && path === "/api/auth/discord/start") return oauth.discordStart(req, env, await usable(req, env));
  if (m === "GET" && path === "/api/auth/discord/callback") return oauth.discordCallback(req, env, http);
  if (m === "POST" && path === "/api/auth/firebase") return oauth.firebaseSignIn(req, env, await usable(req, env), http);
  if (m === "GET" && path === "/api/auth/ticket") return oauth.ticketInfo(req, env);
  if (m === "POST" && path === "/api/auth/finish") {
    const res = await oauth.finishTicket(req, env);
    await tellAdmins(env);
    return res;
  }
  if (m === "POST" && path === "/api/app/device/start") return applink.start(req, env);
  if (m === "POST" && path === "/api/app/device/token") return applink.token(req, env);

  // the Obsydyn app (bearer token)
  if (m === "POST" && path === "/api/app/link/offer") return parent.appOffer(req, env);
  if (m === "GET" && path === "/api/app/link/status") return parent.appLinkStatus(env, url);
  if (m === "GET" && path === "/api/app/keys") return parent.appKeys(req, env);
  if (m === "PUT" && path === "/api/app/report") return parent.appReport(req, env);
  // the parent's side of "lock and unlock": the management secret, no session
  if (path === "/api/app/manage") {
    if (m === "GET") return manage.parentGet(req, env);
    if (m === "PUT") {
      const r = await manage.parentSet(req, env);
      // open pages look again at once; a room is left for them
      if (r.lock.locked || r.lock.calls) for (const p of await party.leaveAll(env, r.user)) await pushTo(env, p.user, p.msg);
      await pushTo(env, r.user, { type: "manage" });
      return r.res;
    }
    if (m === "DELETE") {
      const r = await manage.parentRemove(req, env);
      await pushTo(env, r.user, { type: "manage" });
      return r.res;
    }
  }

  // everything else needs a session
  const s: Session = auth.requireSession(await auth.authenticate(req, env));
  if (s.blocked) throw new HttpError(403, "blocked");

  if (m === "GET" && path === "/api/me") {
    await seen(env, s);
    const cookie = await auth.keepSession(req, env, s);
    const res = await auth.me(env, s, (await onlineDevices(env, s.userId)) ?? []);
    if (cookie) res.headers.append("set-cookie", cookie);
    return res;
  }
  // Someone the owner has not let in yet can look at their own state, withdraw, or ask again. Nothing else.
  if (!s.admitted) {
    const status = await auth.userStatus(env, s.userId);
    if (m === "DELETE" && path === "/api/me" && status === "waiting") {
      const res = await auth.deleteAccount(env, s);
      await tellAdmins(env);
      return res;
    }
    if (m === "POST" && path === "/api/me/request-again") {
      const res = await auth.requestAgain(env, s);
      await tellAdmins(env);
      return res;
    }
    throw new HttpError(403, "waiting");
  }
  // a device that still waits for approval sees its own account and the ways to get approved, nothing else
  if (m === "GET" && path === "/api/devices/wait") {
    if (!origin || !auth.origins(env).includes(origin)) throw new HttpError(403, "bad_origin");
    memLimit("wait:" + s.userId, 120, 60_000);
    const headers = new Headers(req.headers);
    headers.set("x-user-id", "");
    headers.set("x-friends", "");
    headers.set("x-device-id", s.deviceId);
    return waitHub(env, s.deviceId).fetch(new Request("https://hub/ws", { headers }));
  }
  if (m === "GET" && path === "/api/backup") return devices.getBackup(env, s);
  if (m === "POST" && path === "/api/devices/rekey") return auth.rekey(req, env, s);
  if (m === "POST" && path === "/api/devices/adopt") return devices.adoptDevice(req, env, s, s.tokenHash);
  if (m === "POST" && path === "/api/devices/reset") {
    const others = await env.DB.prepare("SELECT id FROM devices WHERE user_id = ? AND id <> ? AND revoked = 0").bind(s.userId, s.deviceId).all<{ id: string }>();
    const res = await devices.resetDevices(env, s);
    await forgetDevices(env, s.userId, others.results.map((d) => d.id));
    return res;
  }
  if (!s.approved) throw new HttpError(403, "device_pending");
  // locked from the parents' app: the server closes it, for every device and token of this account
  await manage.gate(env, s, req, path, url);

  const handed = await history.route(req, env, s, path);
  if (handed) {
    if (handed.tell) await toHub(env, s.userId, { type: "history" });
    return handed.res;
  }

  if (m === "GET" && path === "/api/manage") return manage.status(env, s);
  if (m === "POST" && path === "/api/manage/offer") {
    const res = await manage.offer(req, env, s);
    await pushTo(env, s.userId, { type: "manage" });
    return res;
  }
  if (m === "POST" && path === "/api/manage/confirm") {
    const res = await manage.confirm(req, env, s);
    await pushTo(env, s.userId, { type: "manage" });
    return res;
  }
  if (m === "POST" && path === "/api/info/seen") return manage.seenInfo(req, env, s);
  if (m === "GET" && path === "/api/report/people") return report.people(env, s);
  if (m === "POST" && path === "/api/report") {
    const res = await report.report(req, env, s);
    await tellAdmins(env);
    return res;
  }
  if (m === "GET" && path === "/api/admin/managed") return manage.ownerList(env, s);
  if (m === "DELETE" && path.startsWith("/api/admin/managed/")) {
    const id = path.slice(19);
    const res = await manage.ownerRemove(env, s, id);
    await pushTo(env, id, { type: "manage" });
    return res;
  }
  if (m === "GET" && path === "/api/admin/reports") return report.ownerList(env, s);
  if (m === "DELETE" && path.startsWith("/api/admin/reports/")) return report.ownerDone(env, s, path.slice(19));

  if (m === "DELETE" && path === "/api/me") {
    const friends = await social.friendIds(env, s.userId);
    const res = await auth.deleteAccount(env, s);
    await kick(env, s.userId);
    await refreshFriends(env, friends);
    return res;
  }
  if (m === "PATCH" && path === "/api/me") return auth.updateProfile(req, env, s);
  if (m === "PUT" && path === "/api/backup") return devices.putBackup(req, env, s);
  if (m === "POST" && path === "/api/devices/approve") {
    const r = await devices.approveDevice(req, env, s);
    await tellWaiting(env, r.id);
    await pushTo(env, s.userId, { type: "devices" });
    return r.res;
  }
  if (m === "GET" && path === "/api/avatars") return avatars.listAvatars(env, s);
  if (m === "GET" && path.startsWith("/api/avatar/")) return avatars.getAvatar(env, s, path.slice(12));
  if (path === "/api/me/avatar" && (m === "PUT" || m === "DELETE")) {
    const res = m === "PUT" ? await avatars.putAvatar(req, env, s) : await avatars.deleteAvatar(env, s);
    for (const u of await avatars.watchers(env, s.userId)) await pushTo(env, u, { type: "avatars" });
    return res;
  }
  if (m === "POST" && path === "/api/devices/link") return applink.confirm(req, env, s);
  if (m === "GET" && path.startsWith("/api/devices/link/")) return applink.info(env, s, path.slice(18));
  if (m === "DELETE" && path.startsWith("/api/identities/")) return oauth.unlink(env, s, path.slice(16));
  if (m === "POST" && path === "/api/passkeys/options") return auth.addPasskeyOptions(env, s, wa);
  if (m === "POST" && path === "/api/passkeys/verify") return auth.addPasskeyVerify(req, env, s, wa);
  const req1 = /^\/api\/admin\/requests\/([A-Za-z0-9_-]+)$/.exec(path);
  if (req1 && m === "POST") {
    const res = await admin.decide(req, env, s, req1[1]);
    await tellAdmins(env);
    return res;
  }
  if (m === "DELETE" && path.startsWith("/api/admin/invites/")) return admin.revokeInvite(env, s, path.slice(19));
  if (m === "DELETE" && path.startsWith("/api/devices/")) {
    const id = path.slice(13);
    const own = await env.DB.prepare("SELECT id FROM devices WHERE id = ? AND user_id = ?").bind(id, s.userId).first();
    const res = await auth.revokeDevice(env, s, id);
    if (own) {
      await forgetDevices(env, s.userId, [id]);
      await tellWaiting(env, id);
      await pushTo(env, s.userId, { type: "devices" });
    }
    return res;
  }

  if (m === "GET" && path === "/api/pc/pics") return pics.getIndex(env, s);
  if (m === "GET" && path === "/api/pc/pics/mine") return pics.mine(env, s);
  if (m === "PUT" && path === "/api/pc/pics") {
    const res = await pics.putIndex(req, env, s);
    await pushTo(env, s.userId, { type: "pc" });
    return res;
  }
  if (m === "DELETE" && path === "/api/pc/pics") return pics.deletePics(env, s);
  if (m === "PUT" && path.startsWith("/api/pc/pics/pack/")) return pics.putPack(req, env, s, path.slice(18));
  if (m === "GET" && path.startsWith("/api/pc/pics/pack/")) {
    const [device = "", id = ""] = path.slice(18).split("/");
    return pics.getPack(env, s, device, id);
  }
  if (m === "GET" && path === "/api/pc") return mypc.getSnapshots(env, s, await onlineDevices(env, s.userId));
  if (m === "PUT" && path === "/api/pc/snapshot") {
    const res = await mypc.putSnapshot(req, env, s);
    await pushTo(env, s.userId, { type: "pc" });
    return res;
  }
  if (m === "DELETE" && path === "/api/pc/snapshot") {
    const res = await mypc.deleteSnapshot(env, s);
    await pushTo(env, s.userId, { type: "pc" });
    return res;
  }
  if (m === "POST" && (path === "/api/pc/command" || path === "/api/pc/result")) {
    const r = await mypc.relay(req, env, s, path.endsWith("command") ? "command" : "result");
    const sent = await env.HUB.get(env.HUB.idFromName(s.userId)).fetch("https://hub/direct", { method: "POST", body: JSON.stringify(r) });
    if (!((await sent.json()) as { delivered: boolean }).delivered) throw new HttpError(409, "pc_offline");
    return json({ ok: true });
  }
  const planned = (await plans.route(req, env, s, path)) ?? (await quests.route(req, env, s, path));
  if (planned) { await deliver(env, planned.push, ctx); return planned.res; }
  const shown = await showcase.route(req, env, s, path);
  if (shown) return shown;
  if (m === "PUT" && path === "/api/trophies") return mypc.putTrophies(req, env, s);
  if (m === "DELETE" && path === "/api/trophies") return mypc.deleteTrophies(env, s);
  if (m === "GET" && path.startsWith("/api/trophies/")) return mypc.getTrophies(env, s, path.slice(14));

  if (m === "GET" && path === "/api/blocks") return blocks.listBlocks(env, s);
  if (m === "POST" && path === "/api/blocks") {
    const other = await blocks.block(req, env, s);
    await refreshFriends(env, [s.userId, other]);
    await pushTo(env, s.userId, { type: "friends" });
    return json({ ok: true });
  }
  if (m === "DELETE" && path.startsWith("/api/blocks/")) {
    const other = await blocks.unblock(env, s, path.slice(12));
    await refreshFriends(env, [s.userId, other]);
    await pushTo(env, s.userId, { type: "friends" });
    return json({ ok: true });
  }
  if (m === "GET" && path === "/api/mutes") return blocks.listMutes(env, s);
  if (m === "PUT" && path === "/api/mutes") {
    const res = await blocks.setMute(req, env, s);
    await pushTo(env, s.userId, { type: "mutes" });
    return res;
  }
  if (m === "GET" && path === "/api/ice") return relay.ice(env, s, url, mintTurn);
  if (m === "POST" && path === "/api/ice/used") return relay.used(req, env, s);
  if (m === "GET" && path === "/api/admin/costs") return relay.costs(env, s);
  if (m === "GET" && path === "/api/push/key") return json({ key: webpush.publicKey(env) });
  if (m === "GET" && path === "/api/push/kind") return webpush.lastKind(env, s);
  if (m === "POST" && path === "/api/push/test") return webpush.test(env, s);
  if (m === "POST" && path === "/api/push/seen") return webpush.seen(req, env, s);
  if (m === "GET" && path === "/api/push/prefs") return webpush.getPrefs(env, s);
  if (m === "PUT" && path === "/api/push/prefs") return webpush.setPrefs(req, env, s);
  if (m === "POST" && path === "/api/push/subscribe") return webpush.subscribe(req, env, s);
  if (m === "DELETE" && path === "/api/push/subscribe") return webpush.unsubscribe(req, env, s);

  if (m === "GET" && path === "/api/friends") return social.listFriends(env, s);
  if (m === "POST" && path === "/api/friends/request") {
    const r = await social.requestFriend(req, env, s);
    await refreshFriends(env, [s.userId, ...r.notify]);
    // a request between people where one blocked the other is kept quiet
    const quiet = await blocks.blockState(env, s.userId);
    for (const u of r.notify.filter((u) => !quiet.any(u))) {
      await pushTo(env, u, { type: "friends" });
      if (!(await manage.lockState(env, u)).locked) await webpush.wake(env, u, "friend", undefined, s.userId);
    }
    return r.res;
  }
  if (m === "POST" && path === "/api/friends/respond") {
    const r = await social.respondFriend(req, env, s);
    await refreshFriends(env, [s.userId, ...r.notify]);
    for (const u of r.notify) await pushTo(env, u, { type: "friends" });
    return r.res;
  }
  if (m === "DELETE" && path.startsWith("/api/friends/")) {
    const r = await social.removeFriend(env, s, path.slice(13));
    await refreshFriends(env, [s.userId, ...r.notify]);
    for (const u of r.notify) await pushTo(env, u, { type: "friends" });
    return r.res;
  }

  if (m === "POST" && path === "/api/messages") {
    const r = await social.sendMessage(req, env, s);
    await deliver(env, quietly(url, r.push), ctx);
    return r.res;
  }
  if (m === "GET" && path === "/api/messages") return social.fetchMessages(env, s, url);
  if (m === "POST" && path === "/api/messages/ack") {
    const r = await delivery.ack(req, env, s);
    await Promise.allSettled(r.push.map((p) => toHub(env, p.user, p.msg)));
    return r.res;
  }
  if (m === "GET" && path === "/api/inbox") return social.inbox(env, s);
  if (m === "DELETE" && path === "/api/message") return retract.remove(env, s, url);
  if (m === "POST" && path === "/api/p2p") return p2p.signal(req, env, s);
  if (m === "DELETE" && path === "/api/messages") return social.clearConversation(env, s, url.searchParams.get("conv") ?? "");
  if (m === "POST" && path === "/api/signal") {
    const r = await social.signal(req, env, s);
    // a new call to a locked account rings out, also in the seconds in which its running call is still hung up
    if (r.ring === "start" && r.push[0] && (await manage.lockState(env, r.push[0].user)).locked) return r.res;
    if (r.push[0]) await relay.noteCall(env, s.userId, r.push[0].user, r.ring); // before the other side hears of it
    for (const p of r.push) await pushTo(env, p.user, p.msg);
    if (r.ring && r.push[0] && r.push[0].user !== s.userId && !(await manage.holdsBack(env, r.push[0].user, r.push[0].msg))) await webpush.wake(env, r.push[0].user, r.ring === "start" ? "call" : "missed", undefined, s.userId);
    return r.res;
  }

  const sendAll = async (push: { user: string; msg: unknown }[]) => { for (const p of push) await pushTo(env, p.user, p.msg); };
  if (m === "GET" && path === "/api/groups") return groups.listGroups(env, s);
  if (m === "POST" && path === "/api/groups") { const r = await groups.createGroup(req, env, s); await sendAll(r.push); return r.res; }
  const g = /^\/api\/groups\/([A-Za-z0-9_-]+)(\/messages)?$/.exec(path);
  if (g && m === "DELETE" && !g[2]) { const r = await groups.leaveGroup(env, s, g[1]); await sendAll(r.push); return r.res; }
  if (g && m === "POST" && g[2]) { const r = await groups.sendGroupMessage(req, env, s, g[1]); await deliver(env, quietly(url, r.push), ctx); return r.res; }

  if (m === "GET" && path === "/api/party") return party.listParties(env, s);
  if (m === "POST" && path === "/api/party") { const r = await party.createParty(req, env, s); await sendAll(r.push); return r.res; }
  const p = /^\/api\/party\/([A-Za-z0-9_-]+)\/(join|leave|invite|signal)$/.exec(path);
  if (p && m === "POST") {
    if (p[2] === "leave") { await sendAll(await party.leaveParty(env, s.userId, p[1])); return json({ ok: true }); }
    const r = p[2] === "join" ? await party.joinParty(env, s, p[1])
      : p[2] === "invite" ? await party.inviteToParty(req, env, s, p[1])
      : await party.partySignal(req, env, s, p[1]);
    await sendAll(r.push);
    return r.res;
  }

  if (m === "GET" && path === "/api/ws") {
    if (!bearer && (!origin || !auth.origins(env).includes(origin))) throw new HttpError(403, "bad_origin");
    await seen(env, s);
    const ids = await social.presenceIds(env, s.userId);
    const headers = new Headers(req.headers);
    headers.set("x-user-id", s.userId);
    headers.set("x-friends", ids.join(","));
    headers.set("x-device-id", s.deviceId);
    const stub = env.HUB.get(env.HUB.idFromName(s.userId));
    return stub.fetch(new Request("https://hub/ws", { headers }));
  }

  if (m === "GET" && path === "/api/parent/children") return coparents.listChildren(env, s);
  if (m === "POST" && path === "/api/parent/link") return parent.parentLink(req, env, s);
  const fam = /^\/api\/parent\/children\/([A-Za-z0-9_-]+)\/parents(?:\/([A-Za-z0-9_-]+))?$/.exec(path);
  if (fam && m === "POST" && !fam[2]) return coparents.invite(req, env, s, fam[1]);
  if (fam && m === "DELETE" && fam[2]) return coparents.remove(env, s, fam[1], fam[2]);
  const answer = /^\/api\/parent\/invites\/([A-Za-z0-9_-]+)$/.exec(path);
  if (answer && m === "POST") return coparents.respond(req, env, s, answer[1]);
  if (m === "DELETE" && path.startsWith("/api/parent/children/")) return parent.deleteChild(env, s, path.slice(21));
  if (m === "GET" && path === "/api/parent/reports") return parent.parentReports(env, s, url);

  if (m === "POST" && path === "/api/admin/invites") return admin.createInvite(req, env, s);
  if (m === "GET" && path === "/api/admin") return admin.listAdmin(env, s);
  if (m === "POST" && path.startsWith("/api/admin/block/")) {
    const id = path.slice(17);
    const res = await admin.setBlocked(req, env, s, id);
    const row = await env.DB.prepare("SELECT blocked FROM users WHERE id = ?").bind(id).first<{ blocked: number }>();
    if (row?.blocked) await kick(env, id);
    await refreshFriends(env, await social.friendIds(env, id));
    return res;
  }
  if (m === "DELETE" && path.startsWith("/api/admin/users/")) {
    const id = path.slice(17);
    if (!s.isAdmin) throw new HttpError(403, "forbidden");
    const friends = await social.friendIds(env, id);
    const res = await admin.removeUser(env, s, id);
    await kick(env, id);
    await refreshFriends(env, friends);
    return res;
  }

  throw new HttpError(404, "not_found");
}

export default {
  async fetch(req: Request, env: Env, ctx?: ExecutionContext): Promise<Response> {
    const url = new URL(req.url);
    if (!url.pathname.startsWith("/api/")) {
      const a = env.ASSETS ? await env.ASSETS.fetch(req) : new Response("not found", { status: 404 });
      return finish(a, req);
    }
    if (ctx) ctx.waitUntil(relay.countRequest(env));
    try {
      return finish(await route(req, env, undefined, undefined, ctx), req);
    } catch (e) {
      if (e instanceof HttpError) return finish(json({ error: e.code }, e.status), req);
      const why = e instanceof Error ? e.message : String(e);
      console.error("unhandled", why);
      // a free plan at its daily limit fails requests (nothing is billed): say so instead of "server error"
      if (/(daily|free).*limit|exceeded.*(limit|free tier|quota)/i.test(why)) return finish(json({ error: "limit_reached" }, 503), req);
      return finish(json({ error: "server_error" }, 500), req);
    }
  },
  async scheduled(_e: ScheduledController, env: Env): Promise<void> {
    await social.purgeOld(env);
    await relay.purge(env);
    await history.purge(env);
    await plans.purge(env);
    await quests.purge(env);
  },
} satisfies ExportedHandler<Env>;
