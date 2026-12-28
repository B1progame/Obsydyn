// Per device: load photos by themselves (videos are always tapped), and how many days media stays here.
const read = (k: string) => (typeof localStorage === "undefined" ? null : localStorage.getItem(k));
export const prefs = {
  auto: () => read("media.auto") !== "off",
  days: () => { const n = Number(read("media.days") ?? 30); return [0, 7, 30, 90].includes(n) ? n : 30; },
};
export function setPrefs(p: { auto?: boolean; days?: number }) {
  if (p.auto !== undefined) localStorage.setItem("media.auto", p.auto ? "on" : "off");
  if (p.days !== undefined) localStorage.setItem("media.days", String(p.days));
}
