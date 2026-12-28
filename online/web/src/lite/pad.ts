// The controller in Obsydyn Lite: the cross or stick walks to the nearest thing in that direction.
// Silent while the window is not focused (a game is running) and on the game pages, which read the pad themselves.
import { call, toggleMute as callMute } from "../lib/call.svelte";
import { party, toggleMute as partyMute } from "../lib/party.svelte";

/** whose symbols the hints show; "any": a pad that is neither, its face buttons are shown by their place */
export type Kind = "ps" | "xbox" | "any";
export interface Hooks { rail(step: number): void; keys(target: HTMLInputElement | HTMLTextAreaElement): void; closeKeys(): boolean; used(kind: Kind | null): void }

const TEXT = "input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=file]):not([type=button]):not([type=submit]), textarea";
const WALK = `a[href], button:not(:disabled), input:not(:disabled), textarea:not(:disabled), select, summary, [tabindex]:not([tabindex="-1"])`;

function walkable() {
  const top = [...document.querySelectorAll<HTMLElement>("[aria-modal=true], dialog[open]")].pop();
  return [...(top ?? document.body).querySelectorAll<HTMLElement>(WALK)].filter((e) => {
    const r = e.getBoundingClientRect();
    return r.width > 2 && r.height > 2 && !e.closest("[inert], [aria-hidden=true], .skip, .split") && getComputedStyle(e).visibility !== "hidden";
  });
}

/** the nearest box beyond this one in the direction (x, y): straight ahead counts, sideways costs double */
export function nearest<T>(from: DOMRect, items: T[], box: (i: T) => DOMRect, x: number, y: number): T | undefined {
  let best: T | undefined, score = Infinity;
  for (const item of items) {
    const r = box(item);
    const ahead = x > 0 ? r.left + r.width / 2 - (from.left + from.width / 2) : x < 0 ? from.left + from.width / 2 - (r.left + r.width / 2)
      : y > 0 ? r.top + r.height / 2 - (from.top + from.height / 2) : from.top + from.height / 2 - (r.top + r.height / 2);
    if (ahead <= 2) continue;
    const gap = x ? Math.max(0, r.top - from.bottom, from.top - r.bottom) : Math.max(0, r.left - from.right, from.left - r.right);
    const off = x ? Math.abs(r.top + r.height / 2 - from.top - from.height / 2) : Math.abs(r.left + r.width / 2 - from.left - from.width / 2);
    const s = ahead + gap * 3 + off * 0.3;
    if (s < score) { score = s; best = item; }
  }
  return best;
}

/** the columns of the window: up and down stay in one, left and right cross over */
const zone = (e: Element) => e.closest(".rail, .desk-list, .desk-person-col, .dockcall, .conv-list, .thread, main");

/** where the cross leads from here. Sideways: the same row first. Up and down: the same column first. */
export function step(at: HTMLElement, all: HTMLElement[], x: number, y: number): HTMLElement | undefined {
  const from = at.getBoundingClientRect(), box = (e: HTMLElement) => e.getBoundingClientRect(), others = all.filter((e) => e !== at);
  const first = x
    ? others.filter((e) => { const r = box(e); return r.top < from.bottom - 2 && r.bottom > from.top + 2; })
    : others.filter((e) => zone(e) === zone(at));
  return nearest(from, first, box, x, y) ?? (x ? nearest(from, others.filter((e) => zone(e) !== zone(at)), box, x, y) : undefined) ?? nearest(from, others, box, x, y);
}

/** into a dialog when one opens, back onto the page when what had the focus is gone */
function hold() {
  const at = document.activeElement as HTMLElement | null;
  const top = [...document.querySelectorAll<HTMLElement>("[aria-modal=true], dialog[open]")].pop();
  if (at && at !== document.body && (!top || top.contains(at))) return;
  const all = walkable();
  (all.find((e) => e.closest("main")) ?? all[0])?.focus();
}

function move(x: number, y: number) {
  const at = document.activeElement as HTMLElement;
  // a slider takes left and right itself
  if (x && at instanceof HTMLInputElement && at.type === "range") {
    if (x > 0) at.stepUp(); else at.stepDown();
    at.dispatchEvent(new Event("input", { bubbles: true }));
    return void at.dispatchEvent(new Event("change", { bubbles: true }));
  }
  const all = walkable();
  if (!all.includes(at)) return hold();
  const to = step(at, all, x, y);
  to?.focus();
  to?.scrollIntoView({ block: "center", inline: "nearest" });
}

export function startPad(h: Hooks) {
  let raf = 0, was: boolean[] = Array(17).fill(true), since = 0, kind: Kind | null = null, used = 0;
  // where B leads: the pages walked since Lite opened, so it never goes back out of the site
  const trail = [location.hash];
  const walked = () => { if (trail.length > 1 && trail[trail.length - 2] === location.hash) trail.pop(); else if (trail[trail.length - 1] !== location.hash) trail.push(location.hash); };
  addEventListener("hashchange", walked);
  const back = () => { if (trail.length > 1) history.back(); else if (!/^#?\/?(home|signin)?$/.test(location.hash)) location.hash = "#/home"; };
  // a test walks every page with the same rules
  if (navigator.webdriver) Object.assign(window, { __liteNav: { walkable, step } });
  const use = (k: Kind | null) => { if (k !== kind) { kind = k; document.documentElement.classList.toggle("lite-pad", !!k); h.used(k); } };
  const hand = () => use(null);
  addEventListener("pointerdown", hand, true);
  addEventListener("pointermove", hand, true);
  addEventListener("keydown", (e) => { if (e.isTrusted) hand(); }, true);

  const tick = (now: number) => {
    raf = requestAnimationFrame(tick);
    // the controller used last: the hints and the focus follow that one
    const pads = [...(navigator.getGamepads?.() ?? [])].filter((g): g is Gamepad => !!g);
    const pressed = pads.find((g) => g.index !== used && g.buttons.some((b) => b.pressed));
    if (pressed && !pads.find((g) => g.index === used)?.buttons.some((b) => b.pressed)) { used = pressed.index; was = Array(17).fill(false); }
    const p = pads.find((g) => g.index === used) ?? pads[0];
    if (!p || !document.hasFocus() || location.hash.startsWith("#/play")) { was = Array(17).fill(true); if (location.hash.startsWith("#/play")) use(null); return; }
    const down = p.buttons.map((b) => b.pressed);
    down[14] ||= p.axes[0] < -0.6; down[15] ||= p.axes[0] > 0.6; down[12] ||= p.axes[1] < -0.6; down[13] ||= p.axes[1] > 0.6;
    // a held direction repeats
    const hit = (i: number) => down[i] && (!was[i] || (i >= 12 && i <= 15 && now - since > 380));
    const any = down.some((d, i) => d && !was[i]);
    if (any) { use(/054c|dualsense|dualshock|playstation/i.test(p.id) ? "ps" : /045e|xbox|xinput/i.test(p.id) ? "xbox" : "any"); since = now; }
    else if (down.slice(12, 16).some(Boolean) && now - since > 500) since = now - 380;
    const at = document.activeElement as HTMLElement | null;
    if (hit(12)) move(0, -1);
    if (hit(13)) move(0, 1);
    if (hit(14)) move(-1, 0);
    if (hit(15)) move(1, 0);
    if (hit(0) && at && at !== document.body) {
      if (at.matches(TEXT)) h.keys(at as HTMLInputElement);
      else if (at.matches("[data-wrap]")) at.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
      else if (at instanceof HTMLSelectElement) { at.selectedIndex = (at.selectedIndex + 1) % at.options.length; at.dispatchEvent(new Event("change", { bubbles: true })); }
      else at.click();
    }
    if (hit(1) && !h.closeKeys()) {
      if (document.querySelector("[aria-modal=true], dialog[open]")) (at ?? document.body).dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
      else back();
    }
    if (hit(2)) {
      if (call.phase !== "idle") callMute();
      else if (party.id) partyMute();
      else at?.matches("[data-wrap], [data-menu]") && at.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: at.getBoundingClientRect().left + 40, clientY: at.getBoundingClientRect().top + 20 }));
    }
    if (hit(3)) { const all = walkable(); (all.find((e) => e.matches("input[type=search]")) ?? all.find((e) => e.matches(".composer textarea")))?.focus(); }
    if (hit(4)) h.rail(-1);
    if (hit(5)) h.rail(1);
    if (hit(9)) location.hash = "#/settings/appearance";
    was = down;
    if (kind) hold();
  };
  raf = requestAnimationFrame(tick);
  return () => { cancelAnimationFrame(raf); use(null); removeEventListener("hashchange", walked); removeEventListener("pointerdown", hand, true); removeEventListener("pointermove", hand, true); };
}
