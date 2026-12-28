// An invitation as a link: /#/join/CODE. The part after # never leaves the browser, so the code is in no
// server log. It is kept for a day, because a sign-in link from a mail opens a new tab, and then used up.
const KEY = "invite";
const DAY = 86_400_000;
const CODE = /^[A-Za-z0-9-]{8,40}$/;

export const inviteLink = (code: string) => `${location.origin}/#/join/${code}`;

export function codeFrom(hash: string, search: string): string {
  const code = /^#\/?join\/([^/?]+)$/.exec(hash)?.[1] ?? new URLSearchParams(search).get("invite") ?? "";
  return CODE.test(code) ? code : "";
}

/** Takes the code out of the address, so it is neither shared nor bookmarked by accident. */
export function takeInvite(): boolean {
  const code = codeFrom(location.hash, location.search);
  if (!code) return false;
  try { localStorage.setItem(KEY, JSON.stringify({ code, at: Date.now() })); } catch { return false; }
  const rest = new URLSearchParams(location.search);
  rest.delete("invite");
  history.replaceState(null, "", "/" + (rest.size ? "?" + rest : "") + "#/register");
  return true;
}

export function heldInvite(): string {
  try {
    const held = JSON.parse(localStorage.getItem(KEY) ?? "null");
    if (held && Date.now() - held.at < DAY && CODE.test(held.code)) return held.code;
    localStorage.removeItem(KEY);
  } catch { /* nothing held */ }
  return "";
}
export const dropInvite = () => { try { localStorage.removeItem(KEY); } catch { /* nothing held */ } };
