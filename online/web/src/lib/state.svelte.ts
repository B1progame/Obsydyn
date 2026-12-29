import { dropPics } from "./pics/pics.svelte";
import { startAuthentication, startRegistration, browserSupportsWebAuthn } from "@simplewebauthn/browser";
import { inLite } from "./platform";
import { api, ApiError, useLocalBackend } from "./api";
import { b64url, generateKeyPair, openJson, sealJson, shortCheck, approvedOnly, forgetSharedSecrets, type KeyPair } from "./crypto";
import { createOutbox, keyOf, markDelivered, merge, sortMsgs, unsent, type Msg } from "./msgs";
import { splitDare } from "./game/dare";
import { msgStore } from "./msgstore";
import { importInto, type Chat } from "./history";
import * as trusted from "./trustui.svelte";
import { admit, applyDelete, applyReaction, fallbackText, readExtras, wire, type Extras, type Reaction } from "./media/payload";
import { STICKERS } from "./stickers/ids";
import { createDemoBackend } from "./demo/backend";
import { deviceKey, storeKey } from "./keystore";
import { proof, recoveryCode, sealBackup, openBackup } from "./secure";
import { net, size } from "./net";
import { announce, announceDesk, toast, notifyWanted, syncPush, dropPush, closeNotes } from "./ui.svelte";
import { onReturn } from "./phone";
import { goHash, hashNow } from "./route.svelte";
import { dropKept } from "./mic.svelte";
import { t, i18n, errText, tx } from "./i18n.svelte";
import { banner } from "./banner.svelte";

export interface User { id: string; username: string; displayName: string; isAdmin: boolean }
export interface Device { id: string; pub: string; label: string; created_at?: number; revoked?: number; approved?: number; last_seen?: number; online?: boolean }
export interface Request { id: string; username: string; displayName: string; via: string; domain: string | null; createdAt: number }
export interface Identity { provider: string; via: string; email: string }
export interface Friend { id: string; username: string; displayName: string; devices: Device[]; blocked?: boolean }
export interface Group { id: string; name: string; owner: string; members: Friend[] }
export interface Person { id: string; username: string; displayName: string }
export type { Msg };
export interface CallLog { peer: string; at: number; missed: boolean }

const empty = () => ({
  friends: [] as Friend[],
  groups: [] as Group[],
  incoming: [] as Person[],
  outgoing: [] as Person[],
  /** friends the owner has locked for now: not listed, but what is kept of them stays */
  held: [] as string[],
  online: {} as Record<string, boolean>,
  convs: {} as Record<string, Msg[]>,
  last: {} as Record<string, Msg>,
  unread: {} as Record<string, number>,
  devices: [] as Device[],
  calls: [] as CallLog[],
  /** what is half written, by chat */
  drafts: {} as Record<string, string>,
  /** who is writing: until when to say so */
  typing: {} as Record<string, number>,
  /** profile picture addresses by person; only people whose picture may be seen are in here */
  pics: {} as Record<string, string>,
});

export const app = $state({
  ready: false,
  /** friends and inbox not there yet: views show skeletons */
  loading: false,
  demo: false,
  user: null as User | null,
  deviceId: "",
  /** has the owner let this person in, and may this device read */
  status: "approved",
  approved: true,
  retryAt: 0,
  passkeys: 0,
  identities: [] as Identity[],
  requests: [] as Request[],
  connected: false,
  leaving: false,
  retentionDays: 30,
  ...empty(),
});

let kp: KeyPair;
let ws: WebSocket | null = null;
let wsTimer: ReturnType<typeof setTimeout> | undefined;
let wsTries = 0;
const handlers: ((m: any) => void)[] = [];
// filled in by extras.svelte.ts, which imports this module
let quiet: (conv: string) => boolean = () => false;
export const onQuiet = (f: (conv: string) => boolean) => { quiet = f; };
export const onPush = (h: (m: any) => void) => handlers.push(h);

// filled in by media/media.svelte.ts, which imports this module
export const mediaHooks = {
  /** messages that are (again) known here: their files are wanted */
  seen: (_conv: string, _msgs: Msg[]) => {},
  /** a message with these files is gone */
  dropped: (_conv: string, _ids: string[]) => {},
  forgot: (_conv: string) => {},
  wiped: () => {},
  /** the session ended but the device stays: nothing runs any more, nothing is thrown away */
  paused: () => {},
};

/** the line of a message in the list of chats and in a banner */
export function summary(m: Msg): string {
  if (m.gone) return t("msg.deleted");
  const label = m.sticker ? `${t("media.sticker")}: ${tx(...STICKERS[m.sticker])}`
    : m.media ? (m.media.length > 1 ? `${m.media.length} ${t("media.photos")}` : t("media." + m.media[0].kind)) : m.pg ? m.pg.n : "";
  const said = splitDare(m.text, typeof location === "undefined" ? "" : location.origin);
  const text = said.text || (said.dare ? (said.dare.game === "jet" ? "Redline" : said.dare.game === "pendel" ? t("pendel.name") : said.dare.game === "orbit" ? "Orbit" : "Flow") : "");
  return label && text && m.media ? `${label}: ${text}` : label || text;
}

export const myKey = () => kp;
export const friendOf = (id: string) => app.friends.find((f) => f.id === id);
export const groupOf = (id: string) => app.groups.find((g) => g.id === id);
export const nameOf = (userId: string): string => {
  if (userId === app.user?.id) return t("chat.you");
  const hit = friendOf(userId) ?? app.groups.flatMap((g) => g.members).find((m) => m.id === userId) ?? app.incoming.find((p) => p.id === userId);
  return hit?.displayName ?? "?";
};
export const convName = (conv: string) => groupOf(conv)?.name ?? friendOf(conv)?.displayName ?? "?";

function deviceLabel(): string {
  const ua = navigator.userAgent;
  const os = /Windows/.test(ua) ? "Windows" : /Android/.test(ua) ? "Android" : /iPhone|iPad/.test(ua) ? "iOS" : /Mac/.test(ua) ? "macOS" : /Linux/.test(ua) ? "Linux" : "Device";
  const br = /Edg\//.test(ua) ? "Edge" : /Firefox\//.test(ua) ? "Firefox" : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "Browser";
  const app = matchMedia("(display-mode: standalone)").matches || (navigator as any).standalone === true;
  // the label is kept on the server and read in both languages, so it has no words in it
  if (inLite()) return `Obsydyn Lite · ${os}`;
  return `${app ? "Web-App" : br} · ${os}`;
}

export function passkeysSupported() { return browserSupportsWebAuthn(); }

export async function boot(demo: boolean) {
  if (demo) return bootDemo();
  const leftDemo = sessionStorage.getItem("demo-left");
  sessionStorage.removeItem("demo-left");
  try {
    kp = await deviceKey();
    await loadMe();
    await matchKey();
    app.loading = cleared();
    app.ready = true;
    if (cleared()) await afterLogin();
  } catch (e) {
    if (e instanceof ApiError && (e.code === "blocked" || e.code === "limit_reached")) toast(errText(e.code));
    else if (!(e instanceof ApiError) || e.status !== 401) console.warn("boot", e);
  }
  app.loading = false;
  app.ready = true;
  // leaving the demo is not a sign-out: say so, or an open account looks like a failed one
  if (leftDemo) toast(t(app.user ? "demo.endedSignedIn" : "demo.ended"));
}

/**
 * The session may belong to a key this browser does not have (an iPhone home screen app starts with Safari's
 * cookie, or the browser cleared its storage). Going on would seal and open everything with the wrong key, so
 * nothing could be read here or by friends. Instead this browser becomes a device of its own.
 */
async function matchKey() {
  const here = app.devices.find((d) => d.id === app.deviceId);
  if (app.status !== "approved" || !here || here.pub === b64url(kp.pub)) return;
  await api("POST", "/api/devices/rekey", { pub: b64url(kp.pub), label: deviceLabel(), proof: await proof(kp) });
  await loadMe();
}

/** Everything below runs against an in-memory backend: no account, no storage, no network. */
async function bootDemo() {
  app.demo = true;
  kp = generateKeyPair();
  const backend = createDemoBackend({ me: kp, push: dispatch, replies: [t("demo.reply1"), t("demo.reply2")], lang: i18n.lang });
  useLocalBackend(backend.handle);
  await loadMe();
  app.loading = true;
  app.ready = true;
  app.online = Object.fromEntries(backend.onlineIds.map((id) => [id, true]));
  await new Promise((r) => setTimeout(r, 450));
  await refreshAll();
  await loadPics();
  await loadInbox();
  if (app.friends.length) {
    app.unread = { mia: 1, jonas: 1 };
    app.calls = [{ peer: "lena", at: Date.now() - 70 * 60_000, missed: true }];
  }
  app.connected = true;
  app.loading = false;
}

async function loadMe() {
  const me = await api("GET", "/api/me").catch(async (e) => {
    // Only a device that was removed, or an account that is gone, loses what it kept. A session that merely ran
    // out (30 days) keeps everything sealed for the next sign-in.
    if (e instanceof ApiError && e.status === 401 && !app.demo && await removedHere()) wipeKept();
    throw e;
  });
  if (!app.demo) localStorage.setItem("device-id", me.deviceId);
  app.user = me.user;
  app.deviceId = me.deviceId;
  app.devices = me.devices.filter((d: Device) => !d.revoked);
  noticeOwn();
  app.status = me.status ?? "approved";
  app.approved = me.approved ?? true;
  app.retryAt = me.retryAt ?? 0;
  app.passkeys = me.passkeys ?? 0;
  app.identities = me.identities ?? [];
}

/** asked only after a refusal: has the server thrown this device out, or did the session just end? */
async function removedHere(): Promise<boolean> {
  const device = localStorage.getItem("device-id");
  if (!device) return false;
  try { return (await api("POST", "/api/auth/device-state", { device })).gone === true; }
  catch { return false; }
}
/** nothing of the chats stays on this device */
function wipeKept() {
  localStorage.removeItem("device-id");
  for (const k of Object.keys(localStorage)) if (k.startsWith("hist-")) localStorage.removeItem(k);
  mediaHooks.wiped();
  dropPics(true);
  void msgStore?.wipe().catch(() => {});
}

/** A device added to my account, or to someone I write with, is never sealed to without a word (trust.ts). */
function noticeOwn() {
  if (app.demo || !app.user) return;
  trusted.open(app.user.id);
  const added = trusted.observe(app.user.id, approvedOnly(app.devices).map((d) => d.pub), kp ? b64url(kp.pub) : "");
  if (added.length) banner({ kind: "device", key: "newdevice", who: "device", title: "Obsydyn", line: t("trust.own", { device: app.devices.filter((d) => added.includes(d.pub)).map((d) => d.label).join(", ") }), href: "#/settings/devices" });
}
function noticeOthers(people: { id: string; devices: { pub: string }[] }[]) {
  if (app.demo || !app.user) return;
  trusted.open(app.user.id);
  for (const p of people) if (p.id !== app.user.id) trusted.observe(p.id, p.devices.map((d) => d.pub));
}

export async function refreshFriends() {
  const r = await api("GET", "/api/friends");
  app.friends = r.friends;
  app.held = r.held ?? [];
  noticeOthers(app.friends);
  app.incoming = r.incoming;
  app.outgoing = r.outgoing;
  fetched.friends = true;
  prune();
}
export async function refreshGroups() {
  app.groups = (await api("GET", "/api/groups")).groups;
  noticeOthers(app.groups.flatMap((g) => g.members));
  fetched.groups = true;
  prune();
}
export const refreshAll = () => Promise.all([refreshFriends(), refreshGroups()]);

/** the version in the address changes with the picture, so the browser may keep each one */
export async function loadPics() {
  const r = await api("GET", "/api/avatars");
  app.pics = r.urls ?? Object.fromEntries(Object.entries((r.versions ?? {}) as Record<string, number>).map(([id, v]) => [id, `/api/avatar/${id}?v=${v}`]));
}

export const cleared = () => app.status === "approved" && app.approved;

async function afterLogin() {
  if (!app.demo) try { app.calls = JSON.parse(localStorage.getItem("calls:" + app.user?.id) ?? "[]"); } catch { app.calls = []; }
  if (!app.demo && notifyWanted()) syncPush(true); // the subscription ends with a sign-out, bring it back
  // ask the browser not to clear this site's storage on its own (Firefox would show a question: not there)
  if (!app.demo && !/Firefox\//.test(navigator.userAgent)) void navigator.storage?.persist?.().catch(() => {});
  // what this device already has is on screen before the network has answered
  if (await hydrate().catch(() => false)) app.loading = false;
  // a locked account is refused here, but still needs the line on which the unlock arrives at once
  await refreshAll().catch((e) => { connectWs(); throw e; });
  loadPics().catch(() => {});
  connectWs();
  resumeOutbox();
  await loadInbox().catch(() => {});
  await loadRequests().catch(() => {});
}

/** After any successful sign-in: waiting room, new-device screen, or straight in. */
async function enter() {
  await loadMe();
  const wanted = sessionStorage.getItem("after");
  sessionStorage.removeItem("after");
  goHash(wanted ?? "#/home");
  if (cleared()) await afterLogin();
}

/** The waiting screens ask again until the door opens. */
export async function checkAccess() {
  const before = cleared();
  try { await loadMe(); } catch (e) {
    // refused from another device while waiting: the session is gone, so is the waiting page
    if (e instanceof ApiError && e.status === 401 && app.user) return signedOut();
    throw e;
  }
  if (!before && cleared()) await afterLogin();
}

export async function finishSignIn(account: Record<string, string>) {
  kp = await deviceKey();
  await api("POST", "/api/auth/finish", { ...account, devicePub: b64url(kp.pub), deviceLabel: deviceLabel(), proof: await proof(kp) });
  await enter();
}

export async function loadRequests() {
  if (!app.user?.isAdmin || !cleared()) return;
  app.requests = (await api("GET", "/api/admin")).requests ?? [];
}

export async function addPasskey() {
  const o = await api("POST", "/api/passkeys/options", {});
  let response;
  try { response = await startRegistration({ optionsJSON: o.options }); } catch (e) { throw cancelled(e); }
  await api("POST", "/api/passkeys/verify", { cid: o.cid, response });
}

export async function makeRecoveryCode(): Promise<string> {
  const code = recoveryCode();
  await api("PUT", "/api/backup", { pub: b64url(kp.pub), blob: sealBackup(code, kp.priv) });
  return code;
}
export async function restoreBackup(code: string) {
  const { backup } = await api("GET", "/api/backup");
  if (!backup) throw new ApiError(0, "no_backup");
  let restored: KeyPair;
  try { restored = openBackup(code, backup.blob); } catch { throw new ApiError(0, "bad_recovery"); }
  await api("POST", "/api/devices/adopt", { pub: backup.pub, proof: await proof(restored) });
  kp = await storeKey(restored);
  await checkAccess();
}
export async function resetDevices() { await api("POST", "/api/devices/reset", {}); await checkAccess(); }
export async function withdraw() { await api("DELETE", "/api/me"); await logout(); }
export async function askAgain() { await api("POST", "/api/me/request-again", {}); await checkAccess(); }

export async function register(username: string, invite: string, displayName: string, verified?: () => Promise<void>) {
  kp = await deviceKey();
  const o = await api("POST", "/api/auth/register/options", { username, invite });
  let response;
  try { response = await startRegistration({ optionsJSON: o.options }); } catch (e) { throw cancelled(e); }
  await api("POST", "/api/auth/register/verify", {
    cid: o.cid, invite, response, devicePub: b64url(kp.pub), deviceLabel: deviceLabel(), displayName,
  });
  await verified?.();
  await enter();
}

export async function login(verified?: () => Promise<void>) {
  kp = await deviceKey();
  const o = await api("POST", "/api/auth/login/options", {});
  let response;
  try { response = await startAuthentication({ optionsJSON: o.options }); } catch (e) { throw cancelled(e); }
  await api("POST", "/api/auth/login/verify", { cid: o.cid, response, devicePub: b64url(kp.pub), deviceLabel: deviceLabel(), proof: await proof(kp) });
  await verified?.();
  await enter();
}

/** Sign-in without a passkey here: this browser shows a code, a signed-in device confirms it. */
export async function codeStart(): Promise<{ deviceCode: string; userCode: string; check: string; expiresIn: number }> {
  kp = await deviceKey();
  const r = await api("POST", "/api/auth/code/start", { devicePub: b64url(kp.pub), label: deviceLabel(), proof: await proof(kp) });
  return { ...r, check: shortCheck(b64url(kp.pub)) };
}
/** true once the other device has said yes and this browser is signed in */
export async function codeDone(deviceCode: string): Promise<boolean> {
  if ((await api("POST", "/api/auth/code/token", { deviceCode })).status !== "ok") return false;
  await enter();
  return true;
}

function cancelled(e: unknown) {
  return new ApiError(0, e instanceof Error && e.name === "NotAllowedError" ? "cancelled" : "generic");
}

/** other open tabs share the cookie, so they sign out with this one */
const tabs = typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel("obsydyn-auth");
if (tabs) tabs.onmessage = () => { if (app.user && !app.demo) signedOut(true); };

/** `wipe`: the person signed out. Otherwise the server refused, and loadMe has decided what goes. */
function signedOut(wipe = false) {
  dropKept();
  sessionStorage.removeItem("invite-codes");
  localStorage.removeItem("games:" + (app.user?.id ?? ""));
  clearTimeout(wsTimer);
  const socket = ws;
  ws = null;
  socket?.close();
  forgetChats();
  if (wipe) wipeKept();
  else { mediaHooks.paused(); dropPics(); }
  Object.assign(app, { user: null, status: "approved", approved: true, requests: [], connected: false, ...empty() });
  goHash("#/signin");
  toast(t("auth.signedOut"));
}

/** The server session ends first; only when that has happened does the page look signed out. */
export async function logout() {
  if (app.demo) { sessionStorage.setItem("demo-left", "1"); location.assign("/"); return; }
  if (app.leaving) return;
  app.leaving = true;
  try {
    await api("POST", "/api/auth/logout", {}, AbortSignal.timeout(10_000));
  } catch (e) {
    if (!(e instanceof ApiError && e.status === 401)) { toast(t("err.signOut")); return; }
  } finally {
    app.leaving = false;
  }
  tabs?.postMessage("out");
  signedOut(true);
  void dropPush();
}

export async function refreshDevices() { await loadMe(); }

export const requestFriend = (username: string) => api("POST", "/api/friends/request", { username }).then(async (r) => { await refreshFriends(); return r; });
export const respondFriend = (userId: string, accept: boolean) => api("POST", "/api/friends/respond", { userId, accept }).then(refreshFriends);
export async function removeFriend(id: string) {
  await api("DELETE", "/api/friends/" + id);
  delete app.convs[id];
  delete app.last[id];
  delete app.unread[id];
  forget(id);
  await refreshFriends();
}

export async function createGroup(name: string, members: string[]): Promise<string> {
  const r = await api("POST", "/api/groups", { name, members });
  await refreshGroups();
  return r.id;
}
export async function leaveGroup(id: string) {
  await api("DELETE", "/api/groups/" + id);
  delete app.convs[id];
  delete app.last[id];
  delete app.unread[id];
  forget(id);
  await refreshGroups();
}

// ---- messages ------------------------------------------------------------------

/** The key is looked up under the claimed sender, so the server cannot pass one person's message off as another's. */
function pubFor(userId: string, deviceId: string): string | null {
  const devices = userId === app.user?.id
    ? app.devices
    : [friendOf(userId), ...app.groups.flatMap((g) => g.members.filter((m) => m.id === userId))].flatMap((u) => u?.devices ?? []);
  return devices.find((d) => d.id === deviceId)?.pub ?? null;
}

/** a message as it was opened: a delete or a reaction is not shown, it changes another one */
type Opened = Msg & { ctl?: Pick<Extras, "del" | "re"> };

async function decryptMsg(conv: string, m: { msgId: string; from: string; fromDevice: string; blob: string; at: number; cid?: string }): Promise<Opened> {
  let pub = pubFor(m.from, m.fromDevice);
  if (!pub) { await refreshAll(); await loadMe(); pub = pubFor(m.from, m.fromDevice); }
  const mine = m.from === app.user?.id;
  const base: Omit<Msg, "text"> = { id: m.msgId, from: m.from, mine, at: m.at, ...(mine ? { status: "sent" as const } : {}), ...(m.cid ? { cid: m.cid } : {}) };
  if (!pub) return { ...base, text: "", bad: true };
  try {
    const p = openJson<{ text: string; g?: string; to?: string }>(m.blob, kp, pub);
    // the conversation is sealed inside, so a message cannot be moved to another chat
    const group = !!groupOf(conv);
    if (group ? p.g !== conv : p.g !== undefined || (p.to !== undefined && p.to !== (base.mine ? conv : app.user?.id))) throw new Error("moved");
    const text = String(p.text ?? "");
    const { del, re, nc, ...extras } = readExtras(p, text.length);
    if (del || re) return { ...base, text: "", ctl: { del, re } };
    return { ...base, ...extras, text: nc ? "" : text, ...(extras.media ? { dev: m.fromDevice } : {}) };
  } catch {
    return { ...base, text: "", bad: true };
  }
}

/** applies a delete or a reaction; `list` is the chat it came in */
function control(conv: string, list: Msg[], c: Opened) {
  if (c.ctl?.del) {
    const media = applyDelete(list, c, c.ctl.del);
    if (media.length) mediaHooks.dropped(conv, media.map((x) => x.id));
  } else if (c.ctl?.re) applyReaction(list, c.from, c.ctl.re);
}

/** what another device of this chat is sealed with and to, for the set-up of direct connections */
export const sealFor = (pub: string, value: unknown) => sealJson(value, kp, pub);
export async function openFrom<T>(userId: string, deviceId: string, blob: string): Promise<T | null> {
  let pub = pubFor(userId, deviceId);
  if (!pub) { await refreshAll(); await loadMe(); pub = pubFor(userId, deviceId); }
  try { return pub ? openJson<T>(blob, kp, pub) : null; } catch { return null; }
}

function lastRead(conv: string): number { return app.demo ? 0 : Number(localStorage.getItem("read:" + conv) ?? "0"); }
export function markRead(conv: string) {
  if (!app.demo) localStorage.setItem("read:" + conv, String(Date.now()));
  app.unread[conv] = 0;
  if (app.demo || !notifyWanted()) return;
  // the number on the app's icon is counted by the server, which needs to know where reading got to
  api("POST", "/api/push/seen", { conv }).catch(() => {});
  closeNotes("obsydyn-msg:" + conv);
}

// The device keeps what it has read (msgstore.ts), so a chat opens at once and only newer messages are asked for.
const account = () => (app.demo || !msgStore ? "" : app.user?.id ?? "");
const KEPT = 100;
/** how far each chat has been fetched; a message that arrived live says nothing about the ones before it */
let cursors: Record<string, number> = {};
const fetched = { friends: false, groups: false };
const dirty = new Set<string>();
let listTimer: ReturnType<typeof setTimeout> | undefined;
let draftTimer: ReturnType<typeof setTimeout> | undefined;

/** chats whose record could not be read just now: not written over until it could */
const unread = new Set<string>();
function write(conv: string): Promise<void> {
  const acc = account();
  if (!acc || unread.has(conv)) return Promise.reject(new DOMException("not kept", "InvalidStateError"));
  // an unreadable message is not kept: it is asked for again
  const msgs = (app.convs[conv] ?? []).filter((m) => !m.bad).map(({ fresh: _, ...m }) => m);
  return msgStore!.save(acc, "c:" + conv, { msgs, cursor: cursors[conv] ?? 0, draft: app.drafts[conv] ?? "" });
}
/** written in the next turn, once, however many things changed just now */
function save(conv: string) {
  if (!account() || !conv) return;
  if (!dirty.size) queueMicrotask(() => {
    for (const c of dirty) write(c).catch(() => {});
    dirty.clear();
  });
  dirty.add(conv);
  saveList();
}
function saveList() {
  clearTimeout(listTimer);
  listTimer = setTimeout(() => {
    const acc = account();
    if (acc) msgStore!.save(acc, "list", { friends: app.friends, groups: app.groups, last: Object.fromEntries(Object.entries(app.last).filter(([, m]) => !m.bad)) }).catch(() => {});
  }, 300);
}

/** true when the list of chats could be put up from what is kept */
async function hydrate(): Promise<boolean> {
  const acc = account();
  if (!acc) return false;
  const list = await msgStore!.load<{ friends: Friend[]; groups: Group[]; last: Record<string, Msg> }>(acc, "list");
  const tooOld = Date.now() - app.retentionDays * 86400_000;
  for (const name of await msgStore!.names(acc)) {
    if (!name.startsWith("c:")) continue;
    const conv = name.slice(2);
    const kept = await msgStore!.load<{ msgs: Msg[]; cursor: number; draft: string }>(acc, name).catch(() => { unread.add(conv); return undefined; });
    if (!kept || account() !== acc) continue;
    unread.delete(conv);
    const msgs = kept.msgs.filter((m) => unsent(m) || m.at > tooOld);
    for (const m of msgs) if (m.status === "sending") { m.status = "failed"; m.offline = true; }
    cursors[conv] = kept.cursor;
    if (kept.draft) app.drafts[conv] ??= kept.draft;
    app.convs[conv] ??= msgs;
    mediaHooks.seen(conv, msgs);
  }
  if (!list || account() !== acc) return false;
  if (!app.friends.length) app.friends = list.friends;
  if (!app.groups.length) app.groups = list.groups;
  for (const [conv, m] of Object.entries(list.last)) {
    if (m.at <= tooOld) continue;
    app.last[conv] = app.convs[conv]?.at(-1) ?? m;
    app.unread[conv] = !m.mine && m.at > lastRead(conv) ? 1 : 0;
  }
  return true;
}

function forget(conv: string) {
  mediaHooks.forgot(conv);
  delete cursors[conv];
  delete app.drafts[conv];
  dirty.delete(conv);
  const acc = account();
  if (acc) msgStore!.drop(acc, "c:" + conv).catch(() => {});
  saveList();
}
/** a friendship or group that ended elsewhere takes its kept messages with it (the server has dropped them) */
function prune() {
  if (!fetched.friends || !fetched.groups) return;
  for (const conv of new Set([...Object.keys(app.convs), ...Object.keys(app.last)])) {
    if (friendOf(conv) || groupOf(conv)) continue;
    // locked for now, not gone: out of the list, but kept
    if (app.held.includes(conv)) { delete app.last[conv]; delete app.unread[conv]; continue; }
    delete app.convs[conv];
    delete app.last[conv];
    delete app.unread[conv];
    forget(conv);
  }
  saveList();
}
/** out of memory; what is on the device is another matter (wipeKept) */
function forgetChats() {
  outbox.clear();
  clearTimeout(listTimer);
  clearTimeout(draftTimer);
  dirty.clear();
  cursors = {};
  fetched.friends = fetched.groups = false;
  acks.clear();
  syncing.clear();
  unread.clear();
  forgetSharedSecrets();
}

async function loadInbox() {
  const r = await api("GET", "/api/inbox");
  const newer: string[] = [];
  for (const m of r.latest) {
    const have = app.convs[m.conv]?.find((x) => x.id === m.msgId && !x.bad);
    const d: Opened = have ?? await decryptMsg(m.conv, m);
    if (!have) newer.push(m.conv);
    if (d.ctl) {
      // the list keeps showing the message before; what the control changes comes with the sync below
      if (app.convs[m.conv]?.length) app.last[m.conv] = app.convs[m.conv].at(-1)!;
      else if (d.ctl.del) app.last[m.conv] = { id: d.id, from: d.from, mine: d.mine, at: d.at, text: "", gone: true };
      continue;
    }
    // something still on its way stays the last line
    const waiting = app.convs[m.conv]?.findLast(unsent);
    app.last[m.conv] = waiting ?? d;
    app.unread[m.conv] = !d.mine && d.at > lastRead(m.conv) ? 1 : 0;
  }
  saveList();
  // fetched and decrypted behind the list, so that opening a chat costs nothing
  if (account()) void (async () => { for (const c of newer) await syncConv(c).catch(() => {}); })();
}

/** `??=` would hand back the plain array, not the one that is watched: put it in, then read it */
function listOf(conv: string): Msg[] {
  app.convs[conv] ??= [];
  return app.convs[conv];
}

const syncing = new Map<string, Promise<void>>();
function syncConv(conv: string): Promise<void> {
  let p = syncing.get(conv);
  if (!p) {
    p = fetchNewer(conv).finally(() => syncing.delete(conv));
    syncing.set(conv, p);
  }
  return p;
}
async function fetchNewer(conv: string) {
  const user = app.user?.id;
  // a little overlap: two sends at the same moment may be stored out of order
  const after = app.convs[conv] && cursors[conv] ? cursors[conv] - 10_000 : 0;
  const r = await api("GET", `/api/messages?conv=${encodeURIComponent(conv)}&limit=${KEPT}${after > 0 ? "&after=" + after : ""}`);
  const have = new Set((app.convs[conv] ?? []).filter((m) => !m.bad).map((m) => m.id));
  const got: Msg[] = [];
  for (const m of r.messages) if (!have.has(m.msgId)) got.push(await decryptMsg(conv, m));
  if (app.user?.id !== user) return;
  let list = listOf(conv);
  for (const m of got as Opened[]) if (!m.ctl && admit(list, m)) merge(list, m);
  // before anything is taken out below: the server removes a message deleted for everyone, and only its delete,
  // while the message is still here, says which files have to go with it
  for (const m of got as Opened[]) if (m.ctl) control(conv, list, m);
  // everything was asked for (or more than fits has come): what the server no longer has goes
  // (what came from another of my devices was never on the server for this one, and stays)
  if (after <= 0 || r.messages.length >= KEPT) {
    const there = new Set<string>(r.messages.map((m: any) => m.msgId));
    const newest = r.messages.at(-1)?.at ?? 0;
    if (list.some((m) => !unsent(m) && !m.gone && !m.old && !there.has(m.id) && m.at <= newest)) {
      app.convs[conv] = list.filter((m) => unsent(m) || m.gone || m.old || there.has(m.id) || m.at > newest);
      list = app.convs[conv];
    }
  }
  markDelivered(list, r.delivered ?? []);
  sortMsgs(list);
  if (list.length > KEPT) list.splice(0, list.length - KEPT);
  const bad = got.filter((m) => m.bad).map((m) => m.at);
  if (r.messages.length) cursors[conv] = bad.length ? Math.min(...bad) - 1 : r.messages.at(-1).at;
  for (const m of got) if (!m.mine && !m.bad) ack(m.id);
  if (list.length) app.last[conv] = list[list.length - 1];
  save(conv);
  mediaHooks.seen(conv, list);
}

// ---- handing the history to another of my devices (history.svelte.ts) ---------------

export const keptChats = (): Chat[] => Object.entries(app.convs).filter(([c]) => friendOf(c) || groupOf(c)).map(([conv, msgs]) => ({ conv, msgs }));
/** every chat up to date, so that what is handed over is all there is */
export async function catchUpAll(): Promise<void> {
  for (const c of [...app.friends.filter((f) => !f.blocked), ...app.groups]) await syncConv(c.id).catch(() => {});
}
/** puts another device's messages in and writes them down; rejects if they could not be written */
export async function importChats(chats: unknown): Promise<number> {
  if (!Array.isArray(chats)) return 0;
  let added = 0;
  for (const c of chats as Chat[]) {
    const conv = c?.conv;
    if (typeof conv !== "string" || (!friendOf(conv) && !groupOf(conv))) continue;
    const list = listOf(conv);
    added += importInto(list, c.msgs, app.user!.id);
    const last = list.at(-1);
    if (!last) continue;
    app.last[conv] = list.findLast(unsent) ?? last;
    // old news is not unread news
    const theirs = list.findLast((m) => m.old)?.at ?? 0;
    if (theirs > lastRead(conv)) localStorage.setItem("read:" + conv, String(theirs));
    mediaHooks.seen(conv, list);
    if (msgStore) await write(conv);
  }
  saveList();
  return added;
}

export async function openConversation(conv: string) {
  await syncConv(conv);
  markRead(conv);
}

/** "received": told to the server in bundles, and only for what was fetched and could be read */
const acks = new Set<string>();
let ackTimer: ReturnType<typeof setTimeout> | undefined;
function ack(id: string) {
  if (app.demo) return;
  acks.add(id);
  ackTimer ??= setTimeout(async () => {
    ackTimer = undefined;
    const ids = [...acks].slice(0, 100);
    if (!ids.length) return;
    for (const i of ids) acks.delete(i);
    try { await api("POST", "/api/messages/ack", { ids }); }
    catch { for (const i of ids) acks.add(i); } // goes with the next one
  }, 60);
}

export async function clearConversation(conv: string) {
  await api("DELETE", `/api/messages?conv=${encodeURIComponent(conv)}`);
  app.convs[conv] = [];
  delete app.last[conv];
  forget(conv);
}

export function setDraft(conv: string, text: string) {
  app.drafts[conv] = text;
  clearTimeout(draftTimer);
  draftTimer = setTimeout(() => save(conv), 400);
}

// ---- sending ---------------------------------------------------------------------

/** lets the bubble reach the screen before the sealing takes the processor */
const painted = () => new Promise<void>((done) => {
  if (typeof requestAnimationFrame !== "function") return void setTimeout(done, 0);
  const late = setTimeout(done, 80); // a hidden page draws no frames
  requestAnimationFrame(() => setTimeout(() => { clearTimeout(late); done(); }, 0));
});

async function post(conv: string, m: Msg & { ctl?: Opened["ctl"]; words?: string }, again = true): Promise<{ msgId: string; at: number }> {
  await painted();
  const group = groupOf(conv);
  const friend = friendOf(conv);
  if (!group && !friend) throw new ApiError(403, "not_friends");
  const targets = group ? group.members.flatMap((x) => x.devices) : [...friend!.devices, ...approvedOnly(app.devices)];
  // compared before and changed since: the person decides before anything is sealed
  if (!app.demo && !(await trusted.mayseal(group ? group.members.map((x) => x.id).filter((x) => x !== app.user?.id) : [conv]))) throw new ApiError(0, "held");
  // an older app shows `text`: without a caption it says what was sent
  const stand = m.media ? fallbackText(m.media, { photo: t("media.photo"), video: t("media.video"), gif: t("media.gif"), photos: t("media.photos") }) : m.sticker ? tx(...STICKERS[m.sticker]) : m.pg ? t("play.text", { name: m.pg.n }) : m.words ?? "";
  const payload = wire(m.text || stand, { media: m.media, sticker: m.sticker, fx: m.fx, pg: m.pg, ...m.ctl, ...(!m.text && (m.media || m.sticker || m.pg) ? { nc: true } : {}) }, group ? { g: conv } : { to: conv });
  // a delete or a reaction must not wake anybody's phone
  const quietly = m.ctl ? "?quiet=1" : "";
  const copies = targets.map((d) => ({ device: d.id, blob: sealJson(payload, kp, d.pub) }));
  try {
    return await api("POST", (group ? `/api/groups/${conv}/messages` : "/api/messages") + quietly, group ? { copies, cid: m.cid } : { to: conv, copies, cid: m.cid }, AbortSignal.timeout(20_000));
  } catch (e) {
    if (again && e instanceof ApiError && e.code === "devices_changed") {
      await refreshAll();
      await loadMe();
      return post(conv, m, false);
    }
    throw e;
  }
}

const outbox = createOutbox({
  post: (conv, m) => post(conv, m),
  changed(conv) {
    const list = app.convs[conv];
    if (!list) return;
    if (list.length) app.last[conv] = list[list.length - 1];
    save(conv);
  },
  // without a connection the bubble says it; a refusal is also explained
  failed(_conv, code) { if (code !== "network") toast(errText(code)); },
});

/** The message is on screen at once; sealing and sending follow. Resolves when the line is through. */
export function sendText(conv: string, text: string, extras: Pick<Msg, "media" | "sticker" | "fx" | "dev" | "pg"> = {}): Promise<void> {
  if (!groupOf(conv) && !friendOf(conv)) return Promise.reject(new ApiError(0, "not_friends"));
  const cid = b64url(crypto.getRandomValues(new Uint8Array(16)));
  const list = listOf(conv);
  void outbox.retry(conv, list, true); // what waited for the connection goes first
  list.push({ id: cid, cid, from: app.user!.id, mine: true, text, at: Date.now(), status: "sending", fresh: true, ...extras });
  const m = list[list.length - 1];
  app.last[conv] = m;
  save(conv);
  return outbox.push(conv, [m]);
}
// ---- delete and react ----------------------------------------------------------------

const newCid = () => b64url(crypto.getRandomValues(new Uint8Array(16)));
const sendControl = (conv: string, words: string, ctl: NonNullable<Opened["ctl"]>) => {
  const cid = newCid();
  return post(conv, { id: cid, cid, from: app.user!.id, mine: true, text: "", at: Date.now(), words, ctl });
};

function takeOut(conv: string, m: Msg) {
  app.convs[conv] = (app.convs[conv] ?? []).filter((x) => keyOf(x) !== keyOf(m));
  const last = app.convs[conv].at(-1);
  if (last) app.last[conv] = last;
  else delete app.last[conv];
  if (m.media) mediaHooks.dropped(conv, m.media.map((x) => x.id));
  save(conv);
  saveList();
}

/** on this device only; the server drops this device's copy */
export async function deleteForMe(conv: string, m: Msg): Promise<void> {
  if (unsent(m)) outbox.remove(conv, keyOf(m));
  else await api("DELETE", `/api/message?id=${encodeURIComponent(m.id)}`);
  takeOut(conv, m);
}

/** the others are told (sealed), then the server removes every copy of the message itself */
export async function deleteForAll(conv: string, m: Msg): Promise<void> {
  if (!m.mine) return;
  if (unsent(m)) { outbox.remove(conv, keyOf(m)); return takeOut(conv, m); }
  const del = { id: m.id, at: m.at };
  await sendControl(conv, t("msg.deleted"), { del });
  await api("DELETE", `/api/message?id=${encodeURIComponent(m.id)}&all=1`);
  const media = applyDelete(listOf(conv), { from: app.user!.id, mine: true, at: Date.now() }, del);
  if (media.length) mediaHooks.dropped(conv, media.map((x) => x.id));
  app.last[conv] = listOf(conv).at(-1)!;
  save(conv);
}

export async function react(conv: string, m: Msg, r: Reaction | ""): Promise<void> {
  const me = app.user!.id;
  const before = (m.rx?.[me] ?? "") as Reaction | "";
  const re = { id: m.id, r: before === r ? "" as const : r };
  applyReaction(listOf(conv), me, re);
  save(conv);
  try { await sendControl(conv, t("msg.reaction") + (re.r ? ": " + t("msg.react." + re.r) : ""), { re }); }
  catch (e) {
    applyReaction(listOf(conv), me, { id: m.id, r: before });
    save(conv);
    throw e;
  }
}

export const retrySend = (conv: string) => outbox.retry(conv, app.convs[conv] ?? []);
function resumeOutbox() {
  for (const [conv, list] of Object.entries(app.convs)) if (friendOf(conv) || groupOf(conv)) void outbox.retry(conv, list.filter((m) => m.at > Date.now() - 3600_000), true);
}
if (typeof addEventListener === "function") addEventListener("online", () => { if (app.user) resumeOutbox(); });

// ---- typing: passed through, never stored, and can be switched off -----------------

export const typingPref = { get: () => typeof localStorage === "undefined" || localStorage.getItem("typing") !== "off", set: (on: boolean) => localStorage.setItem("typing", on ? "on" : "off") };
let typedAt = 0;
export function sendTyping(conv: string) {
  const f = friendOf(conv);
  if (app.demo || !f || f.blocked || !typingPref.get() || ws?.readyState !== 1 || Date.now() - typedAt < 3000) return;
  typedAt = Date.now();
  ws.send(JSON.stringify({ type: "typing", to: conv }));
}

const msgNote = (conv: string, d: { id: string; from: string }) => ({
  kind: "msg" as const, id: "msg:" + d.id, tag: "obsydyn-msg:" + conv, href: "#/chats/" + conv,
  body: t("banner.msg"), name: groupOf(conv)?.name ?? nameOf(d.from),
});

async function onMsg(m: any) {
  if (m.toDevice !== app.deviceId) return;
  const conv: string = m.conv;
  // one's own message coming back: the text is here already, nothing to open
  const waiting = m.cid && m.from === app.user?.id ? app.convs[conv]?.find((x) => x.cid === m.cid) : undefined;
  if (waiting) {
    merge(app.convs[conv], { ...waiting, id: m.msgId, at: m.at, status: "sent" });
    return save(conv);
  }
  if (!friendOf(conv) && !groupOf(conv)) await refreshAll();
  const d = await decryptMsg(conv, m);
  delete app.typing[d.from];
  const list = listOf(conv);
  if (d.ctl) {
    control(conv, list, d);
    if (list.length) app.last[conv] = list[list.length - 1];
    if (!d.mine) ack(d.id);
    return save(conv);
  }
  if (admit(list, d) && !list.some((x) => x.id === d.id)) {
    // a chat that was never fetched has no cursor, and opening it asks for everything
    list.push({ ...d, fresh: true });
    sortMsgs(list);
  }
  app.last[conv] = list[list.length - 1];
  save(conv);
  if (d.media) mediaHooks.seen(conv, list);
  const viewing = hashNow() === "#/chats/" + conv && document.visibilityState === "visible";
  if (d.mine) return;
  if (!d.bad) ack(d.id);
  if (viewing) {
    const read = markRead(conv);
    // open but behind another window: on a desktop that still deserves a note
    if (!quiet(conv)) void Promise.resolve(read).then(() => announceDesk(msgNote(conv, d)));
    return read;
  }
  app.unread[conv] = (app.unread[conv] ?? 0) + 1;
  if (quiet(conv)) return; // muted: it is there to read, without sound or note
  const group = groupOf(conv), name = nameOf(d.from);
  const line = d.bad || !summary(d) ? t("banner.msg") : summary(d).slice(0, 200);
  banner({ kind: "msg", key: "msg:" + conv, who: conv, group: !!group, title: group ? group.name : name, line: group ? `${name}: ${line}` : line, href: "#/chats/" + conv });
  announce(t("toast.msg", { name }), msgNote(conv, d));
}

// ---- websocket -------------------------------------------------------------------

function dispatch(m: any) {
  if (m.type === "typing") {
    if (typingPref.get()) app.typing[m.from] = Date.now() + 5000;
    return;
  }
  if (m.type === "delivered") {
    const list = app.convs[m.conv];
    if (list && markDelivered(list, m.ids)) save(m.conv);
    return;
  }
  if (m.type === "hello") { app.online = Object.fromEntries((m.online as string[]).map((x) => [x, true])); resumeOutbox(); }
  else if (m.type === "presence") app.online[m.user] = m.online;
  else if (m.type === "friends") {
    const known = new Set(app.incoming.map((p) => p.id));
    refreshFriends().then(() => {
      for (const p of app.incoming) if (!known.has(p.id)) banner({ kind: "friend", key: "friend:" + p.id, who: p.id, title: p.displayName, line: t("banner.friend"), href: "#/friends" });
      for (const p of app.incoming) if (!known.has(p.id)) announceDesk({ kind: "friend", id: "friend:" + p.id, tag: "obsydyn-friend:" + p.id, href: "#/friends", body: t("banner.friend"), name: p.displayName });
    }).catch(() => {});
  }
  else if (m.type === "groups") refreshGroups().catch(() => {});
  else if (m.type === "msg") onMsg(m).catch(() => {});
  else if (m.type === "requests") {
    const before = app.requests.length;
    loadRequests().then(() => { if (app.requests.length > before) { banner({ kind: "request", key: "request", who: "request", title: "Obsydyn", line: t("admin.newRequest"), href: "#/admin" }); announce(t("admin.newRequest"), { kind: "request", id: "request:" + app.requests.length, tag: "obsydyn-request", href: "#/admin", body: t("admin.newRequest") }); } }).catch(() => {});
  } else if (m.type === "devices") loadMe().then(() => { if (app.devices.some((d) => !d.approved)) banner({ kind: "device", key: "device", who: "device", title: "Obsydyn", line: t("profile.newDevice"), href: "#/settings/devices" }); }).catch(() => {});
  // who may see whose picture changes with friends and groups
  if (m.type === "avatars" || m.type === "friends" || m.type === "groups") loadPics().catch(() => {});
  for (const h of handlers) h(m);
}

/** what arrived while the phone had the page asleep: the list of chats and the open one */
async function catchUp() {
  if (!cleared()) return;
  await loadInbox();
  const conv = /^#\/chats\/([A-Za-z0-9_-]+)/.exec(hashNow())?.[1];
  if (conv && document.visibilityState === "visible") await openConversation(conv);
}

/** iOS leaves a socket "open" after it has put the page to sleep, though nothing gets through any more */
function replaceSocket(s: WebSocket) {
  if (ws !== s || !app.user) return;
  wsTries = Math.max(wsTries, 1);
  ws = null;
  try { s.close(); } catch { /* already gone */ }
  app.connected = false;
  net.ping = null;
  connectWs();
}
function checkSocket() {
  if (!app.user || app.demo || !ws) return;
  const s = ws;
  const again = () => replaceSocket(s);
  if (s.readyState === 0) return; // still opening
  if (s.readyState !== 1) return again();
  let answered = false;
  s.addEventListener("message", () => (answered = true), { once: true });
  s.send("ping");
  setTimeout(() => { if (!answered) again(); }, 3000);
}
let synced = 0;
onReturn(() => {
  checkSocket();
  // a subscription can end while nobody looks: put it back, at most once an hour
  if (app.user && !app.demo && cleared() && notifyWanted() && Date.now() - synced > 3600_000) { synced = Date.now(); syncPush(true); }
});
if (typeof addEventListener === "function") {
  addEventListener("online", checkSocket);
  addEventListener("pageshow", (e) => { if (e.persisted) checkSocket(); });
}
// a tapped notification in an app that is already open: go there without loading the page again
if (typeof navigator !== "undefined") navigator.serviceWorker?.addEventListener("message", (e) => {
  const url = e.data?.type === "open" ? String(e.data.url) : "";
  if (url.startsWith("/#/")) goHash(url.slice(1));
});

function connectWs() {
  if (!app.user || app.demo) return;
  clearTimeout(wsTimer);
  const url = (location.protocol === "https:" ? "wss://" : "ws://") + location.host + "/api/ws";
  const s = new WebSocket(url);
  ws = s;
  s.onopen = () => {
    // back after a gap: a device may be waiting, a picture may have changed, messages may have arrived
    if (wsTries) { loadMe().catch(() => {}); loadPics().catch(() => {}); catchUp().catch(() => {}); }
    wsTries = 0; app.connected = true;
  };
  let pinged = 0;
  /** since when a ping waits for its answer; a line that is dead without saying so never answers */
  let waiting = 0;
  const ping = () => {
    if (s.readyState !== 1) return;
    if (waiting && Date.now() - waiting >= 10_000) return replaceSocket(s);
    waiting ||= Date.now();
    pinged = performance.now(); net.up += 4; s.send("ping");
  };
  s.addEventListener("open", ping);
  s.onmessage = (ev) => {
    net.down += size(String(ev.data));
    waiting = 0;
    if (ev.data === "pong") { net.ping = Math.max(1, Math.round(performance.now() - pinged)); return; }
    let m: any;
    try { m = JSON.parse(ev.data); } catch { return; }
    dispatch(m);
  };
  s.onclose = () => {
    app.connected = false;
    net.ping = null;
    if (ws !== s || !app.user) return;
    wsTries++;
    wsTimer = setTimeout(connectWs, Math.min(1000 * 2 ** wsTries, 20000));
    // the line also closes when the account is removed or its session ends: then the page must not stay up
    loadMe().catch((e) => { if (e instanceof ApiError && e.status === 401 && app.user) signedOut(); });
  };
  const iv = setInterval(ping, 5000);
  s.addEventListener("close", () => clearInterval(iv));
}
