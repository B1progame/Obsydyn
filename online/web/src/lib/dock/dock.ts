// The bar as in Apple's glass tab bar: slide on it and the lens follows the finger; hold it and it can
// be carried to another edge (wide screens) or a little higher (phones). A short tap is left alone.
import { goHash, hashNow } from "../route.svelte";
import "./dock.css";
import { HOME, parsePlace, snapLift, snapEdge, nudge, itemAt, lensAt, onBar, farPull, type Place } from "./pos";

const KEY = "dock.place";
const HOLD = 500, SLOP = 8;

export function dockBar(nav: HTMLElement, opts: { farPull?: () => void } = {}) {
  const root = document.documentElement;
  const wide = matchMedia("(min-width: 761px)");
  const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
  const lens = () => nav.querySelector<HTMLElement>(".dock-lens")!;
  const items = () => [...nav.querySelectorAll<HTMLAnchorElement>("a")];
  const buzz = (ms: number) => { if (navigator.userActivation?.hasBeenActive !== false) navigator.vibrate?.(ms); };
  let place = parsePlace(localStorage.getItem(KEY));

  const vertical = () => wide.matches && place.edge !== "bottom";
  function apply() {
    const side = wide.matches && place.edge !== "bottom";
    const lift = wide.matches ? 0 : place.lift;
    if (side) root.dataset.dock = place.edge; else if (lift) root.dataset.dock = "lifted"; else delete root.dataset.dock;
    // the one measure of the room the bar takes away from the rest of the page
    if (side || lift) root.style.setProperty("--dock-space", side ? "96px" : `${lift}px`); else root.style.removeProperty("--dock-space");
    nav.setAttribute("aria-orientation", side ? "vertical" : "horizontal");
  }
  function move(next: Place) {
    if (next.edge === place.edge && next.lift === place.lift) return;
    const from = nav.getBoundingClientRect();
    place = next;
    if (next.edge === HOME.edge && next.lift === HOME.lift) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, JSON.stringify(next));
    nav.style.translate = "";
    apply();
    glide(from);
  }
  /** from where it was to where it is now */
  function glide(from: DOMRect) {
    if (calm()) return;
    const to = nav.getBoundingClientRect();
    const dx = from.left + from.width / 2 - to.left - to.width / 2, dy = from.top + from.height / 2 - to.top - to.height / 2;
    if (dx || dy) nav.animate([{ translate: `${dx}px ${dy}px` }, { translate: "0px 0px" }], { duration: 420, easing: "cubic-bezier(0.3, 1.35, 0.5, 1)" });
  }

  let mode: "idle" | "press" | "scrub" | "lift" | "dead" = "idle";
  let id = -1, t0 = 0, x0 = 0, y0 = 0, last = 0, travel = 0, hot = -1, pulled = false, hold: ReturnType<typeof setTimeout> | undefined;
  let box: DOMRect;

  const along = (e: PointerEvent) => (vertical() ? e.clientY - box.top : e.clientX - box.left) - 6;
  const length = () => (vertical() ? box.height : box.width) - 12;
  const beside = (e: PointerEvent) => vertical()
    ? Math.max(box.left - e.clientX, e.clientX - box.right, 0)
    : Math.max(box.top - e.clientY, e.clientY - box.bottom, 0);

  function light(i: number) {
    if (i === hot) return;
    if (hot >= 0 && i >= 0) buzz(4);
    hot = i;
    items().forEach((a, n) => a.classList.toggle("hot", n === i));
  }

  function scrub(e: PointerEvent) {
    const all = items(), size = length() / all.length, at = along(e), l = lens();
    const far = farPull(at, length());
    // a phone has no room beside the bar: there, a very long way to and fro in one go counts as well
    travel += Math.abs(at - last);
    if ((far || travel > length() * 4) && !pulled) { pulled = true; if (!calm()) opts.farPull?.(); }
    if (!onBar(at, length(), beside(e)) && !far) { l.style.transform = ""; l.style.transition = ""; light(-1); last = at; return; }
    const axis = vertical() ? "Y" : "X";
    const speed = calm() ? 0 : Math.min(Math.abs(at - last) / 70, 0.28);
    const pull = far && !calm() ? 0.5 : 0;
    const long = 1 + speed + pull, thin = 1 - speed / 2 - pull / 3;
    l.style.transition = calm() ? "none" : "transform 0.2s cubic-bezier(0.3, 1.5, 0.5, 1)";
    l.style.transform = `translate${axis}(${lensAt(at, size, all.length) * 100}%) scale(${axis === "X" ? long : thin}, ${axis === "X" ? thin : long})`;
    l.classList.remove("none");
    last = at;
    light(onBar(at, length(), beside(e)) ? itemAt(at, size, all.length) : -1);
  }

  /** the click that follows a slide or a hold must not open anything */
  function swallow() {
    const stop = (e: Event) => { e.preventDefault(); e.stopPropagation(); };
    addEventListener("click", stop, { capture: true });
    setTimeout(() => removeEventListener("click", stop, { capture: true }), 60);
  }

  function lifting() {
    mode = "lift";
    try { nav.setPointerCapture(id); } catch { /* the finger is already gone */ }
    nav.classList.add("lifted");
    buzz(14);
  }

  function down(e: PointerEvent) {
    if (mode !== "idle" || !e.isPrimary || e.button !== 0) return;
    mode = "press"; id = e.pointerId; t0 = e.timeStamp; x0 = e.clientX; y0 = e.clientY; pulled = false; travel = 0;
    box = nav.getBoundingClientRect();
    last = along(e);
    hold = setTimeout(lifting, HOLD);
    addEventListener("pointermove", moved);
    addEventListener("pointerup", up);
    addEventListener("pointercancel", cancel);
    addEventListener("keydown", escape, true);
    addEventListener("blur", cancel);
  }
  function moved(e: PointerEvent) {
    if (e.pointerId !== id) return;
    const dx = e.clientX - x0, dy = e.clientY - y0;
    if (mode === "press") {
      if (Math.hypot(dx, dy) < SLOP) return;
      clearTimeout(hold);
      const [on, off] = vertical() ? [dy, dx] : [dx, dy];
      mode = Math.abs(on) >= Math.abs(off) ? "scrub" : "dead";
      if (mode === "scrub") { try { nav.setPointerCapture(id); } catch { /* gone */ } nav.classList.add("scrubbing"); }
    }
    if (mode === "scrub") scrub(e);
    else if (mode === "lift") nav.style.translate = wide.matches ? `${dx}px ${dy}px` : `0px ${Math.max(-place.lift - 110, Math.min(place.lift, dy))}px`;
  }
  function up(e: PointerEvent) {
    if (e.pointerId !== id) return;
    if (mode === "scrub") {
      const at = along(e), all = items();
      swallow();
      if (onBar(at, length(), beside(e))) {
        const to = all[itemAt(at, length() / all.length, all.length)].getAttribute("href")!;
        if (hashNow() !== to) goHash(to);
      }
    } else if (mode === "lift") {
      // a busy phone may run the timer before it hands over a finger that left long ago: that was a tap
      if (e.timeStamp - t0 >= HOLD || Math.hypot(e.clientX - x0, e.clientY - y0) >= SLOP) swallow();
      if (Math.hypot(e.clientX - x0, e.clientY - y0) >= SLOP) {
        const next = wide.matches
          ? { ...place, edge: snapEdge(e.clientX, e.clientY, innerWidth, innerHeight) }
          : { ...place, lift: snapLift(place.lift + y0 - e.clientY) };
        buzz(8);
        if (next.edge === place.edge && next.lift === place.lift) settle();
        else move(next);
      }
    } else if (mode === "dead") swallow();
    end();
  }
  function settle() {
    const from = nav.getBoundingClientRect();
    nav.style.translate = "";
    glide(from);
  }
  function cancel() { if (mode === "lift") settle(); if (mode !== "press") swallow(); end(); }
  function escape(e: KeyboardEvent) { if (e.key === "Escape" && (mode === "scrub" || mode === "lift")) { e.preventDefault(); cancel(); } }
  function end() {
    clearTimeout(hold);
    mode = "idle";
    nav.classList.remove("lifted", "scrubbing");
    nav.style.translate = "";
    const l = lens();
    if (l) { l.style.transform = ""; l.style.transition = ""; if (items().every((a) => !a.classList.contains("on"))) l.classList.add("none"); }
    light(-1);
    removeEventListener("pointermove", moved);
    removeEventListener("pointerup", up);
    removeEventListener("pointercancel", cancel);
    removeEventListener("keydown", escape, true);
    removeEventListener("blur", cancel);
  }

  // a double tap on an empty edge of the screen brings the bar home
  let tap = 0, tapX = 0, tapY = 0;
  function edgeTap(e: PointerEvent) {
    if (!root.dataset.dock || !e.isPrimary || nav.contains(e.target as Node)) return;
    if ((e.target as Element).closest?.("a, button, input, textarea, select, label, summary, dialog, canvas, [role=button]")) return;
    const { clientX: x, clientY: y } = e;
    if (x > 32 && x < innerWidth - 32 && y < innerHeight - 40) return;
    if (e.timeStamp - tap < 350 && Math.hypot(x - tapX, y - tapY) < 40) { tap = 0; move({ ...HOME }); return; }
    tap = e.timeStamp; tapX = x; tapY = y;
  }

  function keys(e: KeyboardEvent) {
    if (!e.shiftKey || !/^(Arrow(Up|Down|Left|Right)|Home)$/.test(e.key)) return;
    e.preventDefault();
    e.stopPropagation();
    move(nudge(place, e.key, wide.matches));
  }
  // a finger on the bar neither scrolls the page nor drags a link or opens its preview
  const still = (e: Event) => { if (e.cancelable) e.preventDefault(); };

  nav.addEventListener("pointerdown", down);
  nav.addEventListener("keydown", keys);
  nav.addEventListener("touchmove", still, { passive: false });
  nav.addEventListener("contextmenu", still);
  nav.addEventListener("dragstart", still);
  addEventListener("pointerup", edgeTap);
  wide.addEventListener("change", apply);
  apply();

  return {
    destroy() {
      end();
      removeEventListener("pointerup", edgeTap);
      wide.removeEventListener("change", apply);
      delete root.dataset.dock;
      root.style.removeProperty("--dock-space");
    },
  };
}
