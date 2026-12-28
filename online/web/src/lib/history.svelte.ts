// "Get my history from my other device" (history.ts, worker/src/history.ts). The new device asks, the other one
// says yes and lays the sealed pieces on the server, the new one picks them up whenever it is open. Nothing has
// to happen at the same moment.
import { api, ApiError } from "./api";
import { app, cleared, onPush, refreshDevices, refreshAll, sealFor, openFrom, keptChats, catchUpAll, importChats } from "./state.svelte";
import { approvedOnly } from "./crypto";
import { onReturn } from "./phone";
import { manage } from "./manage.svelte";
import { toast } from "./ui.svelte";
import { t, errText } from "./i18n.svelte";
import { pieces, portable, filesOf } from "./history";

interface Ask { id: string; device: string; from: string; state: "open" | "sending" | "sent" | "denied"; total: number; at: number; parts?: number[] }

export const hist = $state({
  /** what is being asked for or waits, as the server last said */
  asks: [] as Ask[],
  /** a question on this device: hand the history to that one (`offer`: nobody asked yet, it was just let in) */
  question: null as { id: string; device: string; offer: boolean } | null,
  sending: null as { to: string; done: number; total: number } | null,
  receiving: null as { done: number; total: number } | null,
  /** what has just arrived, until it is put away */
  got: null as { messages: number; from: string } | null,
  /** bumped when a note in the browser's storage changed, so that the views look again */
  noted: 0,
});

const key = (k: string) => "hist-" + k;
const note = (k: string) => { void hist.noted; return localStorage.getItem(key(k)); };
const setNote = (k: string, v: string) => { localStorage.setItem(key(k), v); hist.noted++; };

const others = () => approvedOnly(app.devices).filter((d) => d.id !== app.deviceId);
const kept = () => {
  const tooOld = Date.now() - app.retentionDays * 86400_000;
  return keptChats()
    .filter((c) => !(manage.st?.groups && app.groups.some((g) => g.id === c.conv)))
    .map((c) => ({ conv: c.conv, msgs: portable(c.msgs, tooOld) }))
    .filter((c) => c.msgs.length);
};
export const canSend = () => kept().length > 0;

/** my own question, if there is one */
export const myAsk = () => hist.asks.find((a) => a.device === app.deviceId);
/** other devices that were there before this one: they are the ones with the older messages */
export function olderDevices() {
  const me = app.devices.find((d) => d.id === app.deviceId);
  return me ? others().filter((d) => (d.created_at ?? 0) < (me.created_at ?? 0)) : [];
}
/** a device that is new on an account with older ones, and has not been given (or refused) the history */
export function offered(): boolean {
  if (app.demo || !app.user || !cleared() || app.loading) return false;
  if (note("done:" + app.deviceId) || note("off:" + app.deviceId)) return false;
  const me = app.devices.find((d) => d.id === app.deviceId);
  return !!me && Date.now() - (me.created_at ?? 0) < 30 * 86400_000 && olderDevices().length > 0 && (app.friends.length > 0 || app.groups.length > 0);
}
export const putAway = () => { setNote("off:" + app.deviceId, "1"); hist.got = null; };

/** asks for the history for this device */
export async function ask(): Promise<void> {
  try {
    await api("POST", "/api/history", {});
    localStorage.removeItem(key("off:" + app.deviceId));
    hist.got = null;
    hist.noted++;
    await refresh();
  } catch (e) { toast(errText(e instanceof ApiError ? e.code : "generic")); }
}
export async function cancel(): Promise<void> {
  const a = myAsk();
  putAway();
  if (a) await api("DELETE", "/api/history/" + a.id).catch(() => {});
  await refresh();
}

/** a device was just let in, or is picked in the list: ask once whether it gets the history */
export async function offerTo(device: string): Promise<boolean> {
  if (app.demo || device === app.deviceId) return false;
  await catchUpAll();
  if (!canSend()) return false;
  hist.question = { id: "", device, offer: true };
  return true;
}

export async function answer(yes: boolean): Promise<void> {
  const q = hist.question;
  if (!q) return;
  hist.question = null;
  if (!yes) {
    if (q.offer) return;
    setNote("no:" + q.id, "1");
    await api("POST", `/api/history/${q.id}/deny`, {}).catch(() => {});
    return;
  }
  try {
    const id = q.offer ? (await api("POST", "/api/history", { device: q.device })).id as string : q.id;
    await send(id, q.device);
  } catch (e) { toast(errText(e instanceof ApiError ? e.code : "generic")); }
}

let sending = false;
async function send(id: string, to: string): Promise<void> {
  if (sending) return;
  const target = others().find((d) => d.id === to);
  if (!target) return;
  sending = true;
  // said yes to exactly this key: after a reload or a lost connection it goes on without asking again
  setNote("yes:" + id, target.pub);
  hist.sending = { to, done: 0, total: 0 };
  try {
    await catchUpAll();
    const parts = pieces(kept()).slice(0, 120); // the server's limit, about 3 MB of text
    await api("POST", `/api/history/${id}/begin`, {});
    hist.sending = { to, done: 0, total: parts.length };
    for (let seq = 0; seq < parts.length; seq++) {
      await api("PUT", `/api/history/${id}/part`, { seq, blob: sealFor(target.pub, { v: 1, ask: id, chats: parts[seq] }) }, AbortSignal.timeout(30_000));
      hist.sending = { to, done: seq + 1, total: parts.length };
    }
    await api("POST", `/api/history/${id}/done`, { total: parts.length });
    setNote("sent:" + id, "1");
    toast(t("hist.sent", { device: target.label }));
  } catch (e) {
    const code = e instanceof ApiError ? e.code : "generic";
    if (code !== "busy" && code !== "locked") toast(code === "daily_limit" ? errText(code) : t("hist.sendFailed"));
  } finally {
    sending = false;
    hist.sending = null;
  }
}

let taking = false;
async function take(a: Ask): Promise<void> {
  if (taking || !app.user) return;
  taking = true;
  try {
    const count = "n:" + a.id;
    const parts = a.parts ?? [];
    let done = Math.max(0, a.total - parts.length);
    // a piece for a chat this page does not know yet would be thrown away: the lists first, or not at all
    if (parts.length) await refreshAll();
    for (const seq of parts) {
      hist.receiving = { done, total: Math.max(a.total, done + 1) };
      const r = await api<{ blob: string; from: string }>("GET", `/api/history/${a.id}/part/${seq}`);
      if (!others().some((d) => d.id === r.from)) await refreshDevices();
      // only from an approved device of this account, and only for this very question
      const p = others().some((d) => d.id === r.from) ? await openFrom<{ ask?: string; chats?: unknown }>(app.user.id, r.from, r.blob) : null;
      // not deleted before it is safely written here
      if (p && p.ask === a.id) setNote(count, String(Number(note(count) ?? 0) + await importChats(p.chats)));
      await api("DELETE", `/api/history/${a.id}/part/${seq}`);
      done++;
    }
    const now = await load();
    const after = now.find((x) => x.id === a.id);
    if (after?.state === "sent" && !after.parts?.length) {
      hist.got = { messages: Number(note(count) ?? 0), from: after.from };
      setNote("done:" + app.deviceId, "1");
      localStorage.removeItem(key(count));
      await api("DELETE", "/api/history/" + a.id);
      await load();
    }
  } catch (e) {
    if (e instanceof DOMException) toast(t("hist.full"));
    else console.warn("history", e);
  } finally {
    taking = false;
    hist.receiving = null;
  }
}

async function load(): Promise<Ask[]> {
  hist.asks = (await api<{ asks: Ask[] }>("GET", "/api/history")).asks ?? [];
  return hist.asks;
}

let running: Promise<void> | null = null;
let again = false;
/** looks what waits, for this device and for the others, and does it */
export function refresh(): Promise<void> {
  if (app.demo || !app.user || !cleared()) return Promise.resolve();
  if (running) { again = true; return running; }
  return (running = (async () => {
    do {
      again = false;
      await look().catch(() => {});
    } while (again);
  })().finally(() => { running = null; }));
}
async function look(): Promise<void> {
  const asks = await load();
  const own = asks.find((a) => a.device === app.deviceId);
  if (own && (own.state === "sending" || own.state === "sent")) await take(own);
  const rest = asks.filter((a) => a.device !== app.deviceId);
  if (hist.question && !hist.question.offer && !rest.some((a) => a.id === hist.question!.id && (a.state === "open" || a.state === "denied"))) hist.question = null;
  if (!rest.length) return;
  await refreshDevices();
  for (const a of rest) {
    const target = others().find((d) => d.id === a.device);
    if (!target) continue;
    const said = note("yes:" + a.id) === target.pub;
    // a yes that was cut off (reload, lock screen, no connection) goes on by itself
    if (said && ((a.state === "sending" && a.from === app.deviceId) || (a.state === "open" && !note("sent:" + a.id)))) { await send(a.id, a.device); continue; }
    if (a.state !== "open" && !(a.state === "denied" && a.from !== app.deviceId)) continue;
    // asked anew after it had gone through once: the question is put again
    if (note("no:" + a.id) || hist.question || sending) continue;
    await catchUpAll();
    if (canSend()) hist.question = { id: a.id, device: a.device, offer: false };
  }
}

/** files of the messages that came over: how many, and how large */
export const oldFiles = () => filesOf(keptChats());

onPush((m) => { if (m.type === "history" || m.type === "hello" || m.type === "manage") void refresh(); });
onReturn(() => { void refresh(); });
