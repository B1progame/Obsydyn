// Where one is. Normally that is the address bar. In the iPhone's Home Screen app a change of address can
// stop the microphone and bring its question back, so while it is open the page is kept in memory instead
// and the address is written once, without a navigation, when the microphone closes.
import { note } from "./miclog";

let held = false;
/** where one is while the address stands still */
let virtual: string | null = null;
let past: string[] = [];

export const hashNow = (): string => virtual ?? (typeof location === "undefined" ? "" : location.hash);
export const addressHeld = () => held;

function parse(): { name: string; id: string } {
  const h = hashNow().replace(/^#\/?/, "");
  const [name, id] = h.split("/");
  return { name: name || "home", id: id ?? "" };
}
/** from: the page before this one, for views that close back to it */
export const route = $state({ ...parse(), from: "profile" });
const read = () => {
  const next = parse();
  if (next.name !== route.name) route.from = route.name;
  Object.assign(route, next);
};

function move(hash: string) {
  virtual = hash;
  read();
  // others that follow the address hear of it as before
  dispatchEvent(new Event("hashchange"));
}

export function goHash(hash: string) {
  if (!held) { location.hash = hash; return; }
  if (hash === hashNow()) return;
  past = [...past.slice(-30), hashNow()];
  move(hash);
}
export const go = (path: string) => goHash("#/" + path);
/** takes the place of the current page, so that Back does not return to it */
export function replaceHash(hash: string) {
  if (!held) location.replace(hash);
  else move(hash);
}
export function goBack() {
  if (!held) return history.back();
  move(past.pop() ?? "#/home");
}

export function holdAddress(on: boolean) {
  if (on === held) return;
  held = on;
  if (on) return;
  if (virtual !== null && virtual !== location.hash) history.replaceState(history.state, "", virtual);
  virtual = null;
  past = [];
}

if (typeof addEventListener === "function") addEventListener("hashchange", (e) => {
  // a real navigation (a swipe back) says where we are now
  if (e.isTrusted) virtual = null;
  read();
  note("page changed: " + route.name);
});
if (typeof document !== "undefined") document.addEventListener("click", (e) => {
  if (!held || e.defaultPrevented || e.button !== 0) return;
  const href = (e.target as Element).closest?.("a[href]")?.getAttribute("href") ?? "";
  if (!href.startsWith("#/") && !href.startsWith("/#/")) return;
  e.preventDefault();
  goHash(href.replace(/^\//, ""));
});
