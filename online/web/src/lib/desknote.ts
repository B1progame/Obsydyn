// Desktop browsers without push (Brave with Google's push service off, say) still notify while the site
// is open in some tab: the live connection tells the page, the page shows the notification. Phones and
// Obsydyn Lite are left to push and are not touched by anything here.
import { isIos, inLite } from "./platform";

export type DeskKind = "msg" | "call" | "missed" | "party" | "friend" | "request";
export interface DeskNote {
  kind: DeskKind;
  /** the event itself: every tab hears of it, one shows it */
  id: string;
  /** the same tags as the service worker's, so that a push and this can never stand side by side */
  tag: string;
  href: string;
  body: string;
  name?: string;
}

export const desktop = () => !isIos() && !/Android|Mobi/i.test(navigator.userAgent ?? "") && !inLite();

const here = () => document.visibilityState === "visible" && document.hasFocus();

// whichever tab is in front holds this lock, so the tabs behind it stay quiet
let release: (() => void) | null = null;
function front() {
  if (!navigator.locks || !desktop()) return;
  if (here() && !release) {
    const held = new Promise<void>((done) => (release = done));
    void navigator.locks.request("obsydyn-front", { mode: "shared" }, () => held);
  } else if (!here() && release) { release(); release = null; }
}
if (typeof document !== "undefined" && typeof addEventListener === "function") {
  for (const type of ["focus", "blur", "visibilitychange"]) addEventListener(type, () => setTimeout(front), true);
  front();
}

/** the switches of this device, kept here because nobody asks the server before showing one of these */
export function keepPrefs(p: unknown) {
  const { off, names } = (p ?? {}) as { off?: unknown; names?: unknown };
  if (Array.isArray(off)) localStorage.setItem("notify.prefs", JSON.stringify({ off, names: names !== false }));
}
function prefs(): { off: string[]; names: boolean } {
  try { const p = JSON.parse(localStorage.getItem("notify.prefs") ?? ""); if (Array.isArray(p.off)) return p; } catch { /* never chosen */ }
  return { off: [], names: true };
}

/** false when this browser would not show it */
async function show(title: string, body: string, tag: string, href: string, ringing = false): Promise<boolean> {
  const options = { body, tag, renotify: true, icon: "/icon-192.png", badge: "/badge-96.png", requireInteraction: ringing };
  try {
    let registration = await navigator.serviceWorker?.getRegistration();
    if (!registration?.active && navigator.serviceWorker) {
      await navigator.serviceWorker.register("/sw.js");
      registration = await Promise.race([navigator.serviceWorker.ready, new Promise<undefined>((r) => setTimeout(r, 3000))]);
    }
    if (registration?.active) { await registration.showNotification(title, { ...options, data: "/" + href } as NotificationOptions); return true; }
  } catch { /* no worker: the page's own notification below */ }
  try {
    const n = new Notification(title, options);
    n.onclick = () => { window.focus(); location.hash = href; n.close(); };
    return true;
  } catch { return false; }
}

/** one tab of all, once: the lock is atomic across tabs and is held a while for the late ones */
function once(id: string, run: () => Promise<unknown>) {
  const claim = async () => {
    const now = Date.now();
    let seen: Record<string, number> = {};
    try { seen = JSON.parse(localStorage.getItem("noted") ?? "{}"); } catch { /* start over */ }
    if (now - (seen[id] ?? 0) < 60_000) return;
    seen = Object.fromEntries(Object.entries(seen).filter(([, at]) => now - at < 60_000));
    localStorage.setItem("noted", JSON.stringify({ ...seen, [id]: now }));
    await run();
  };
  if (!navigator.locks) return void claim();
  void navigator.locks.request("obsydyn-note:" + id, { ifAvailable: true }, async (lock) => {
    if (!lock) return;
    await claim();
    await new Promise((r) => setTimeout(r, 5000));
  });
}

/** Never carries message text. Silent when a tab is in front, when switched off, and when push does it. */
export async function deskNote(note: DeskNote) {
  if (here() || localStorage.getItem("notify") !== "1" || localStorage.getItem("push") === "1") return;
  if (typeof Notification === "undefined" || Notification.permission !== "granted") return;
  const { off, names } = prefs();
  if (off.includes(note.kind === "missed" ? "call" : note.kind)) return;
  if (navigator.locks && (await navigator.locks.query()).held?.some((l) => l.name === "obsydyn-front")) return;
  once(note.id, () => show((names && note.name) || "Obsydyn Online", note.body, note.tag, note.href, note.kind === "call"));
}

export const deskTest = (body: string) => show("Obsydyn Online", body, "obsydyn-test", "#/settings");
