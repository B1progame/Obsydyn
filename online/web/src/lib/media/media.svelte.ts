// Ties the media parts to the app: one transfer engine for the whole page (so that files move whichever view is
// open), the files kept on this device, what the chat shows of them, and the delete that can still be undone.
import { api } from "../api";
import { app, friendOf, groupOf, nameOf, mediaHooks, onPush, sealFor, openFrom, sendText, deleteForMe, deleteForAll, type Device } from "../state.svelte";
import { onReturn } from "../phone";
import { call } from "../call.svelte";
import { party } from "../party.svelte";
import { manage } from "../manage.svelte";
import { toast } from "../ui.svelte";
import { t, errText } from "../i18n.svelte";
import { keyOf, type Msg } from "../msgs";
import { seal, unseal } from "./files";
import { createMediaStore, idbBackend, memoryBackend, type Backend } from "./store";
import { createTransfers, type Peer, type Progress, type Signal } from "./transfer";
import { bytesOf, previewSide, type MediaItem } from "./types";
import type { Prepared } from "./prepare";
import { prefs } from "./prefs";

let backend: Backend | null = null;
const where = () => (backend ??= app.demo || typeof indexedDB === "undefined" ? memoryBackend() : idbBackend());
export const mediaStore = createMediaStore({
  get: (k) => where().get(k),
  put: (k, v) => where().put(k, v),
  del: (k) => where().del(k),
  keys: (p) => where().keys(p),
  clear: () => where().clear(),
});

export const media = $state({
  states: {} as Record<string, Progress | undefined>,
  urls: {} as Record<string, string | undefined>,
  /** own files: the devices that have not fetched them yet */
  pending: {} as Record<string, string[] | undefined>,
});

const members = (conv: string) => groupOf(conv)?.members ?? (friendOf(conv) ? [friendOf(conv)!] : []);
function allowed(conv: string, user: string): boolean {
  const g = groupOf(conv);
  const f = friendOf(user);
  if (f?.blocked) return false;
  return g ? g.members.some((m) => m.id === user) : conv === user && !!f;
}

let ice: RTCIceServer[] = [];
let asked = 0;
async function addresses() {
  if (app.demo || Date.now() - asked < 3600_000) return;
  asked = Date.now();
  // no relay is asked for: files only ever go the direct way
  try { ice = (await api("GET", "/api/ice")).iceServers ?? []; } catch { asked = 0; }
}

/** where a device is found: the person it belongs to and its key */
function deviceOf(id: string): { user: string; device: Device } | null {
  const own = app.devices.find((d) => d.id === id);
  if (own) return { user: app.user!.id, device: own };
  for (const u of [...app.friends, ...app.groups.flatMap((g) => g.members)]) {
    const device = u.devices.find((d) => d.id === id);
    if (device) return { user: u.id, device };
  }
  return null;
}

const transfers = createTransfers({
  me: () => (app.user ? { user: app.user.id, device: app.deviceId } : null),
  store: mediaStore,
  allowed,
  locked: () => !!manage.st?.locked,
  busy: () => call.phase !== "idle" || !!party.id,
  ice: () => ice,
  async send(to, conv, signal) {
    const target = deviceOf(to);
    if (!target || app.demo) return false;
    await addresses();
    const group = !!groupOf(conv);
    // the chat is named inside the seal, as in a message
    const blob = sealFor(target.device.pub, { ...signal, ...(group ? { g: conv } : { to: conv }) });
    return (await api("POST", "/api/p2p", { device: to, blob, ...(group ? { group: conv } : {}) })).delivered === true;
  },
  changed(id, p) {
    media.states[id] = p;
    if (p.phase === "done") void showKnown(id);
  },
  delivered(id, peer) { media.pending[id] = (media.pending[id] ?? []).filter((d) => d !== peer.device); },
});

// ---- showing -----------------------------------------------------------------------

/** the items the open chat has asked for: only those are decrypted into memory */
const wanted = new Map<string, MediaItem>();
const making = new Set<string>();
async function showKnown(id: string) {
  const item = wanted.get(id);
  if (!item || media.urls[id] || making.has(id)) return;
  making.add(id);
  try {
    const blob = await unseal(mediaStore, item);
    if (wanted.has(id)) media.urls[id] = URL.createObjectURL(blob);
  } catch (e) {
    // damaged or no longer there; a store that did not answer just now keeps its copy
    const err = e as Error;
    if (err.name === "OperationError" || err.message === "incomplete" || err.message === "wrong_hash") await mediaStore.remove(id).catch(() => {});
    media.states[id] = undefined;
  } finally {
    making.delete(id);
  }
}

/** whom to ask, the sending device first; then that person's other devices and my own */
function sources(m: Msg): Peer[] {
  const me = app.user!.id;
  const out: Peer[] = [];
  const add = (user: string, device: string | undefined) => { if (device && device !== app.deviceId && !out.some((p) => p.device === device)) out.push({ user, device }); };
  const theirs = m.from === me ? [] : (friendOf(m.from) ?? app.groups.flatMap((g) => g.members).find((u) => u.id === m.from))?.devices ?? [];
  add(m.from, m.dev);
  for (const d of theirs) add(m.from, d.id);
  for (const d of app.devices) if (d.approved !== 0) add(me, d.id);
  return out.slice(0, 6);
}

async function fetchItem(conv: string, m: Msg, item: MediaItem, by: "auto" | "user") {
  const rec = await mediaStore.get(item.id);
  if (rec?.done) {
    media.states[item.id] = { phase: "done", got: item.size, size: item.size };
    if (rec.pending) media.pending[item.id] = rec.pending;
    return showKnown(item.id);
  }
  if (app.demo || !app.user || (by === "auto" && (item.kind === "video" || !prefs.auto()))) return;
  await transfers.want(item, conv, sources(m), by);
}

/** what the open chat renders: files that are here get an address, missing photos are asked for */
export function show(conv: string, msgs: Msg[]) {
  for (const m of msgs) for (const item of m.media ?? []) {
    if (wanted.has(item.id)) continue;
    wanted.set(item.id, item);
    void fetchItem(conv, m, item, "auto").catch(() => {});
  }
}
/** the chat was left: the decrypted copies in memory go */
export function hideAll() {
  wanted.clear();
  for (const [id, url] of Object.entries(media.urls)) if (url) { URL.revokeObjectURL(url); delete media.urls[id]; }
}
export const load = (conv: string, m: Msg, item: MediaItem) => { wanted.set(item.id, item); void fetchItem(conv, m, item, "user").catch(() => {}); };
export const pause = (item: MediaItem) => transfers.pause(item.id);
export const cancel = (item: MediaItem) => void transfers.cancel(item.id);
export const blobOf = (item: MediaItem) => unseal(mediaStore, item);

/** whom my own file has not reached yet: a person counts once none of their devices has it */
export function waitingFor(conv: string, m: Msg): string {
  if (!m.mine || !m.media) return "";
  const left = new Set(m.media.flatMap((i) => media.pending[i.id] ?? []));
  if (!left.size) return "";
  const names = members(conv).filter((u) => u.id !== app.user?.id && u.devices.length && u.devices.every((d) => left.has(d.id))).map((u) => nameOf(u.id));
  return names.length > 2 ? `${names[0]} +${names.length - 1}` : names.join(", ");
}

// ---- sending -----------------------------------------------------------------------

export async function sendMedia(conv: string, list: Prepared[], caption: string): Promise<void> {
  const me = app.user!.id;
  const pending = members(conv).filter((u) => u.id !== me).flatMap((u) => u.devices.map((d) => d.id));
  void navigator.storage?.persist?.().catch(() => {});
  const side = previewSide(list.length, bytesOf(JSON.stringify(caption)));
  const items: MediaItem[] = [];
  try {
    for (const p of list) {
      const sealed = await seal(mediaStore, p.file);
      await mediaStore.put({ id: sealed.id, owner: me, conv, dir: "out", size: sealed.size, have: Number.MAX_SAFE_INTEGER, done: true, at: Date.now(), pending });
      const preview = p.preview(side);
      const item: MediaItem = { ...sealed, kind: p.kind, mime: p.mime, w: p.w, h: p.h, ...(p.dur !== undefined ? { dur: Math.round(p.dur) } : {}), ...(preview ? { preview } : {}) };
      items.push(item);
      media.pending[item.id] = pending;
      media.states[item.id] = { phase: "done", got: item.size, size: item.size };
      wanted.set(item.id, item);
      media.urls[item.id] = URL.createObjectURL(p.file);
    }
  } catch (e) {
    for (const i of items) await mediaStore.remove(i.id).catch(() => {});
    throw e;
  }
  return sendText(conv, caption, { media: items, dev: app.deviceId });
}

export async function clearMedia() {
  transfers.stop();
  hideAll();
  media.states = {};
  media.pending = {};
  await mediaStore.wipe();
}

// ---- delete with a few seconds to think again -------------------------------------

export const deleting = $state({ now: null as { conv: string; key: string; all: boolean } | null });
let waiting: { run(): void; timer: ReturnType<typeof setTimeout> } | null = null;
function commit() {
  if (!waiting) return;
  clearTimeout(waiting.timer);
  const run = waiting.run;
  waiting = null;
  run();
}
export function deleteSoon(conv: string, m: Msg, all: boolean) {
  commit(); // an earlier one is done now
  const key = keyOf(m);
  deleting.now = { conv, key, all };
  const run = () => {
    const target = app.convs[conv]?.find((x) => keyOf(x) === key);
    const done = () => { if (deleting.now?.key === key) deleting.now = null; };
    if (!target) return done();
    (all ? deleteForAll(conv, target) : deleteForMe(conv, target)).catch((e) => toast((e as { code?: string })?.code === "held" ? errText("held") : t("msg.delFailed"))).finally(done);
  };
  waiting = { run, timer: setTimeout(commit, 5000) };
}
export function undoDelete() {
  if (waiting) clearTimeout(waiting.timer);
  waiting = null;
  deleting.now = null;
}

// ---- the app's events --------------------------------------------------------------

mediaHooks.seen = (conv, msgs) => {
  if (app.demo) return;
  // files of others that are still missing are fetched even while another view is open
  for (const m of msgs.slice(-30)) {
    if (m.mine && m.dev === app.deviceId) {
      for (const item of m.media ?? []) void mediaStore.get(item.id).then((r) => { if (r?.pending) media.pending[item.id] = r.pending; }).catch(() => {});
      continue;
    }
    for (const item of m.media ?? []) void fetchItem(conv, m, item, "auto").catch(() => {});
  }
};
mediaHooks.dropped = (conv, ids) => {
  for (const id of ids) void mediaStore.get(id).then(async (rec) => {
    // another message naming the same file, or a file of another chat, is left alone
    if (rec && (rec.conv !== conv || (app.convs[conv] ?? []).some((m) => m.media?.some((i) => i.id === id)))) return;
    wanted.delete(id);
    if (media.urls[id]) { URL.revokeObjectURL(media.urls[id]!); delete media.urls[id]; }
    delete media.states[id];
    delete media.pending[id];
    await transfers.drop(id);
  }).catch(() => {});
};
mediaHooks.forgot = (conv) => {
  void mediaStore.all().then(async (all) => { for (const r of all) if (r.conv === conv) await transfers.drop(r.id); }).catch(() => {});
};
mediaHooks.wiped = () => { void clearMedia().catch(() => {}); };
mediaHooks.paused = () => { transfers.stop(); hideAll(); media.states = {}; media.pending = {}; };

let tidied = false;
function back() {
  transfers.retry();
  void transfers.announce().catch(() => {});
}
onPush((m) => {
  if (m.type === "p2p" && m.toDevice === app.deviceId) {
    void openFrom<Record<string, unknown>>(m.from, m.fromDevice, m.blob).then(async (p) => {
      if (!p) return;
      const conv = typeof p.g === "string" ? p.g : m.from === app.user?.id ? String(p.to ?? "") : m.from;
      await addresses();
      await transfers.signal({ user: m.from, device: m.fromDevice }, conv, p as unknown as Signal);
    }).catch(() => {});
  } else if (m.type === "hello") {
    if (!tidied && app.user) { tidied = true; void mediaStore.tidy(app.user.id, prefs.days()).catch(() => {}); }
    void addresses();
    back();
  } else if (m.type === "presence" && m.online) {
    transfers.retry(m.user);
    void transfers.announce().catch(() => {});
  }
});
onReturn(() => { if (app.user) back(); });
