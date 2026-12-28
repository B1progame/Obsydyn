// The book of known devices (trust.ts), kept in this browser, and the question before a held message goes out.
import { see, seen, compared, sendAnyway, type Book } from "./trust";

export const trust = $state({
  book: {} as Book,
  me: "",
  /** a message waits for an answer: with whom the numbers were compared before */
  ask: null as { who: string[]; answer(send: boolean): void } | null,
});

const key = () => "trust:" + trust.me;
const save = () => { try { localStorage.setItem(key(), JSON.stringify(trust.book)); } catch { /* full or blocked: the book lives until reload */ } };

export function open(me: string) {
  if (trust.me === me) return;
  trust.me = me;
  try { trust.book = JSON.parse(localStorage.getItem(key()) ?? "{}"); } catch { trust.book = {}; }
  trust.ask = null;
}

/** The current device list of a person; returns the keys that are new. `mine` is this browser's own key. */
export function observe(user: string, pubs: string[], mine = ""): string[] {
  if (!trust.me) return [];
  const added = see(trust.book, user, pubs).filter((p) => p !== mine);
  const k = trust.book[user];
  if (k && mine) k.fresh = k.fresh.filter((p) => p !== mine);
  save();
  return added;
}
/** approved right here by the person: not news on this device */
export function know(pub: string) {
  const k = trust.book[trust.me];
  if (!k) return;
  if (!k.pubs.includes(pub)) k.pubs.push(pub);
  k.fresh = k.fresh.filter((p) => p !== pub);
  save();
}
export function dismiss(user: string) { seen(trust.book, user); save(); }
export function match(user: string) { compared(trust.book, user); save(); settle(); }

/** Resolves true when the message may be sealed now. */
export async function mayseal(users: string[]): Promise<boolean> {
  while (trust.ask) await new Promise((r) => setTimeout(r, 300));
  const who = users.filter((u) => trust.book[u]?.held);
  if (!who.length) return true;
  // where the person was writing: the focus goes back there, also after a look at the safety number
  const from = typeof document === "undefined" ? null : (document.activeElement as HTMLElement | null);
  return new Promise((resolve) => {
    trust.ask = { who, answer(send) {
      trust.ask = null;
      if (send) { who.forEach((u) => sendAnyway(trust.book, u)); save(); }
      // after the sheet has faded away
      if (from) setTimeout(() => { if (from.isConnected && !document.querySelector("dialog[open]")) from.focus(); }, 340);
      resolve(send);
    } };
  });
}
/** comparing in the sheet can answer the question by itself */
function settle() {
  if (trust.ask && !trust.ask.who.some((u) => trust.book[u]?.held)) trust.ask.answer(true);
}
