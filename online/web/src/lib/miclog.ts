// What the microphone did, for the person to look at and pass on. Times and events only: no names, nothing
// is sent. The last 60 stay in this tab (sessionStorage) until it is closed or cleared.

export interface Line { at: number; what: string }
const MAX = 60;
const KEY = "mic.log";

function load(): Line[] {
  try {
    const list = JSON.parse(sessionStorage.getItem(KEY) ?? "[]");
    return Array.isArray(list) ? list.slice(-MAX) : [];
  } catch { return []; }
}
let list: Line[] | null = null;
export const lines = (): Line[] => (list ??= load());

export function note(what: string) {
  list = [...lines(), { at: Date.now(), what }].slice(-MAX);
  try { sessionStorage.setItem(KEY, JSON.stringify(list)); } catch { /* private mode: memory only */ }
}
export function clearLog() {
  list = [];
  try { sessionStorage.removeItem(KEY); } catch { /* nothing stored */ }
}

const two = (n: number) => String(n).padStart(2, "0");
export const clock = (at: number) => { const d = new Date(at); return `${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}`; };
export const asText = () => lines().map((l) => clock(l.at) + " " + l.what).join("\n");

/** the first line after every load: which iPhone software, and Home Screen or Safari */
export function noteStart(userAgent: string, standalone: boolean) {
  const os = /OS (\d+)[_.](\d+)/.exec(userAgent);
  const safari = /Version\/([\d.]+)/.exec(userAgent);
  note(`app start: ${os ? `iOS ${os[1]}.${os[2]}` : "no iPhone"}${safari ? `, Safari ${safari[1]}` : ""}, ${standalone ? "Home Screen" : "browser"}`);
}
