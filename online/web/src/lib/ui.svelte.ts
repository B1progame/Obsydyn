// Toasts and the few page-level overlays.

import { api } from "./api";
import { desktop, deskNote, keepPrefs, type DeskNote } from "./desknote";

export interface Toast { id: number; text: string; href?: string }

export const ui = $state({ toasts: [] as Toast[], profile: "", safety: "" });

let seq = 0;
export function toast(text: string, href?: string) {
  const id = ++seq;
  ui.toasts = [...ui.toasts.slice(-2), { id, text, href }];
  setTimeout(() => dismiss(id), href ? 6000 : 3500);
}
export const dismiss = (id: number) => { ui.toasts = ui.toasts.filter((x) => x.id !== id); };

export const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

// ---- browser notifications: from the open page, and by Web Push when it is closed --

/** granted, wanted, but the push subscription could not be made: say so instead of looking "on" */
export const push = $state({ failed: false, reason: "" as "" | "service" | "worker" | "key" | "server" | "offline" | "denied" });
/** a push subscription stands: the service worker announces what happens while the page is away */
export const pushActive = () => localStorage.getItem("push") === "1";

/** Registers or removes this browser's push subscription. false only when it should have worked and did not. */
export async function syncPush(on: boolean): Promise<boolean> {
  // desktop: the switches are needed here when the page shows notifications itself
  if (on && desktop()) void api("GET", "/api/push/prefs").then(keepPrefs, () => {});
  if (!("serviceWorker" in navigator) || !("PushManager" in window)) {
    if (desktop()) { push.failed = on; push.reason = "worker"; }
    return true;
  }
  let step: "worker" | "server" | "key" | "service" = "worker"; // where it broke, so the page can say why
  try {
    if (!on) {
      localStorage.removeItem("push");
      push.failed = false;
      // never register just to switch off, and never wait for a browser that does not answer
      const current = await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription();
      if (current) { await api("DELETE", "/api/push/subscribe", { endpoint: current.endpoint }).catch(() => {}); await current.unsubscribe(); }
      return true;
    }
    await navigator.serviceWorker.register("/sw.js");
    // subscribing needs an *active* worker: right after the first registration it is still installing
    const registration = await navigator.serviceWorker.ready;
    step = "server";
    const { key } = await api("GET", "/api/push/key");
    if (!key) return true; // this server sends no push at all
    step = "key";
    const raw = Uint8Array.from(atob(key.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
    step = "service";
    let sub = await registration.pushManager.getSubscription();
    // one made for an earlier server key is refused by the push service for ever: make a new one
    const had = sub?.options?.applicationServerKey;
    if (sub && had && String(new Uint8Array(had)) !== String(raw)) { await sub.unsubscribe(); sub = null; }
    const make = () => registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: raw });
    sub ??= await make().catch(async (e) => {
      // an older subscription with another key that did not tell its key: drop it and make one anew
      const old = e?.name === "InvalidStateError" ? await registration.pushManager.getSubscription() : null;
      if (!old) throw e;
      await old.unsubscribe();
      return make();
    });
    step = "server";
    await api("POST", "/api/push/subscribe", { endpoint: sub.endpoint });
    localStorage.setItem("push", "1");
    push.failed = false;
    return true;
  } catch (e) {
    console.warn("push", e instanceof Error ? e.message : e);
    localStorage.removeItem("push");
    push.failed = true; // notifications from the open page still work
    const name = (e as { name?: string })?.name, code = (e as { code?: string })?.code;
    push.reason = navigator.onLine === false || code === "network" ? "offline" : name === "NotAllowedError" ? "denied"
      : name === "InvalidAccessError" || name === "InvalidCharacterError" ? "key" : step;
    return false;
  }
}

/** takes away notifications that have been seen: a chat that was read, a call that is on the screen */
export async function closeNotes(tag: string) {
  try {
    const registration = await navigator.serviceWorker?.getRegistration();
    for (const n of (await registration?.getNotifications?.()) ?? []) if (n.tag === tag) n.close();
  } catch { /* not supported */ }
}

export const notifyState = () => (typeof Notification === "undefined" ? "unsupported" : Notification.permission);
export const notifyWanted = () => localStorage.getItem("notify") === "1" && notifyState() === "granted";

/** after a sign-out the server has already forgotten the subscription; only the browser's copy is left */
export async function dropPush(): Promise<void> {
  localStorage.removeItem("push");
  try { await (await (await navigator.serviceWorker?.getRegistration())?.pushManager.getSubscription())?.unsubscribe(); }
  catch { /* nothing to clean up */ }
}

export async function setNotify(on: boolean): Promise<boolean> {
  if (!on) { localStorage.removeItem("notify"); await syncPush(false); return false; }
  if (notifyState() === "unsupported") return false;
  if ((await Notification.requestPermission()) !== "granted") return false;
  localStorage.setItem("notify", "1");
  await syncPush(true);
  return true;
}

/** for the things only a desktop browser says by itself */
export const announceDesk = (note: DeskNote) => { if (desktop()) void deskNote(note); };
/** a call that was answered or declined no longer rings in the notification centre either */
export const closeDesk = (tag: string) => { if (desktop()) void closeNotes(tag); };

/** Never carries message text: the lock screen is not end-to-end. */
export function announce(text: string, note?: DeskNote) {
  if (desktop()) { if (note) void deskNote(note); return; }
  // with a push subscription the service worker says it: twice would be noise
  // a window that only lies behind another one is still "visible": what counts is being in front
  if ((document.visibilityState === "visible" && document.hasFocus()) || !notifyWanted() || pushActive()) return;
  try { new Notification("Obsydyn Online", { body: text }); } catch { /* some mobile browsers only allow this from a worker */ }
}

/** the small live connection badge, off unless someone turns it on */
export const hud = $state({ on: localStorage.getItem("hud") === "1" });
export function setHud(on: boolean) { hud.on = on; localStorage.setItem("hud", on ? "1" : "0"); }
