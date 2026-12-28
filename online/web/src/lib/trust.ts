// The devices seen so far, per person. A device the server adds must never be sealed to without a word.
// Kept free of Svelte; state.svelte.ts stores the book in this browser.

export interface Known {
  /** the public keys of the last look */
  pubs: string[];
  /** keys that appeared since the person last looked */
  fresh: string[];
  /** the safety number was compared */
  checked: boolean;
  /** compared before and changed since: ask before the next message is sealed */
  held: boolean;
}
export type Book = Record<string, Known>;

/** Take in the current list; returns the keys that were not there before. The first sight is silent. */
export function see(book: Book, user: string, pubs: string[]): string[] {
  if (!pubs.length) return [];
  const k = book[user];
  if (!k) { book[user] = { pubs: [...pubs], fresh: [], checked: false, held: false }; return []; }
  const added = pubs.filter((p) => !k.pubs.includes(p));
  k.pubs = [...pubs];
  k.fresh = [...new Set([...k.fresh, ...added])].filter((p) => pubs.includes(p));
  if (added.length && k.checked) k.held = true;
  if (!k.fresh.length) k.held = false; // what was new is gone again
  return added;
}
/** the line was read */
export function seen(book: Book, user: string) { if (book[user] && !book[user].held) book[user].fresh = []; }
export function compared(book: Book, user: string) { if (book[user]) Object.assign(book[user], { fresh: [], checked: true, held: false }); }
/** send although it changed: no longer compared, the line stays */
export function sendAnyway(book: Book, user: string) { if (book[user]) Object.assign(book[user], { checked: false, held: false }); }
