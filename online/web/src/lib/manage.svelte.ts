// The account's side of "parents can lock and unlock": what the server says about this account, the info page,
// and the report sheet. The server does the locking; this only shows it and ends running calls politely.
import { api } from "./api";
import { app, onPush } from "./state.svelte";
import { call, hangup } from "./call.svelte";
import { party, leaveParty } from "./party.svelte";

/** raise this when the info text changes: everyone then sees it once more */
export const INFO_VERSION = 2;
/** a running call gets this long after a lock, well within the server's grace */
export const END_AFTER = 15_000;

export interface Manage {
  managed: boolean;
  locked: boolean;
  opensAt: number;
  by: "" | "parents" | "bedtime";
  calls: boolean;
  friends: boolean;
  groups: boolean;
  pc: string;
  infoSeen: number;
  offer: { id: string; pc: string; here: boolean } | null;
}

export const manage = $state({
  st: null as Manage | null,
  info: false,
  /** "" closed, "pick" open without a person, else the person's id */
  report: "",
  /** the demo only: what a locked account sees */
  preview: false,
});

let ending: ReturnType<typeof setTimeout> | undefined;

const inCall = () => call.phase !== "idle" || !!party.id;

function endCalls() {
  ending = undefined;
  if (call.phase !== "idle") hangup().catch(() => {});
  if (party.id) leaveParty().catch(() => {});
}

const LOCKED = "locked";
/** the last answer, so that kept chats do not show for a moment before the server has said "locked" again */
export const wasLocked = () => { try { return !!app.user && localStorage.getItem(LOCKED) === app.user.id; } catch { return false; } };

export async function loadManage() {
  const next = await api<Manage>("GET", "/api/manage");
  const was = manage.st;
  manage.st = next;
  try { if (next.locked && !app.demo) localStorage.setItem(LOCKED, app.user?.id ?? ""); else localStorage.removeItem(LOCKED); } catch {}
  if ((next.locked || next.calls) && inCall() && !ending) ending = setTimeout(endCalls, next.locked ? END_AFTER : 0);
  // unlocked again: everything that was refused meanwhile is loaded fresh
  if (was?.locked && !next.locked && !app.demo) location.reload();
}

/** looks now and again, so that bedtimes and "until" times take effect without a push */
export function watchManage(): () => void {
  const look = () => loadManage().catch(() => {});
  look();
  const timer = setInterval(() => { if (document.visibilityState === "visible") look(); }, 30_000);
  const seen = () => { if (document.visibilityState === "visible") look(); };
  document.addEventListener("visibilitychange", seen);
  return () => { clearInterval(timer); document.removeEventListener("visibilitychange", seen); };
}

export async function answerOffer(accept: boolean) {
  const id = manage.st?.offer?.id;
  if (!id) return;
  try { await api("POST", "/api/manage/confirm", { id, accept }); }
  finally { await loadManage().catch(() => {}); }
}

export async function closeInfo() {
  manage.info = false;
  if (manage.st && manage.st.infoSeen < INFO_VERSION) {
    manage.st.infoSeen = INFO_VERSION;
    await api("POST", "/api/info/seen", { version: INFO_VERSION }).catch(() => {});
  }
}

onPush((m) => { if (m.type === "manage") loadManage().catch(() => {}); });
