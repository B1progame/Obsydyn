// One behaviour for every segmented control (use:segDrag): a pill lies under the chosen item and follows
// a finger or the mouse, stretches a little on the way and snaps in; arrow keys, Home and End move the
// choice. The control keeps its own markup: what is chosen is read from .on / aria-pressed / -selected / -current.
import "./segdrag.css";

const SLOP = 6;
/** where the pill of a control was, for one that is drawn anew when the page changes */
const last = new Map<string, { x: number; w: number }>();

export function segDrag(box: HTMLElement) {
  const pill = document.createElement("span");
  pill.className = "sd-pill";
  pill.setAttribute("aria-hidden", "true");
  box.classList.add("sd");
  box.prepend(pill);
  const key = () => box.getAttribute("aria-label") ?? "";
  const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
  const items = () => [...box.querySelectorAll<HTMLElement>(":scope > a, :scope > button")];
  const chosen = (el: HTMLElement) => el.matches('.on, [aria-pressed="true"], [aria-selected="true"], [aria-current="page"], [aria-current="true"]');

  let id = -1, mode: "idle" | "press" | "drag" = "idle", x0 = 0, y0 = 0, px = 0, hot: HTMLElement | null = null;

  function put(x: number, w: number, y: number, h: number, stretch = 1) {
    pill.style.width = `${w}px`;
    pill.style.height = `${h}px`;
    pill.style.transform = `translate(${x}px, ${y}px) scale(${stretch}, ${1 - (stretch - 1) / 2})`;
  }
  function place() {
    if (mode === "drag") return;
    const el = items().find(chosen);
    pill.style.opacity = el && el.offsetWidth ? "1" : "0";
    if (!el || !el.offsetWidth) return;
    put(el.offsetLeft, el.offsetWidth, el.offsetTop, el.offsetHeight);
    last.set(key(), { x: el.offsetLeft, w: el.offsetWidth });
  }
  /** first drawing: from where the same control had it a moment ago */
  function first() {
    const el = items().find(chosen), from = last.get(key());
    if (el && from && from.x !== el.offsetLeft && !calm()) {
      pill.style.transition = "none";
      put(from.x, from.w, el.offsetTop, el.offsetHeight);
      pill.style.opacity = "1";
      void pill.offsetWidth;
      pill.style.transition = "";
    } else pill.style.transition = "none";
    place();
    requestAnimationFrame(() => (pill.style.transition = ""));
  }

  /** the item under a horizontal position; the ends count for anything beyond them */
  function under(clientX: number) {
    const all = items().filter((el) => !(el as HTMLButtonElement).disabled);
    return all.find((el) => clientX < el.getBoundingClientRect().right) ?? all[all.length - 1] ?? null;
  }
  function light(el: HTMLElement | null) {
    if (el === hot) return;
    hot?.classList.remove("sd-hot");
    hot = el;
    hot?.classList.add("sd-hot");
    if (hot && navigator.userActivation?.hasBeenActive !== false) navigator.vibrate?.(4);
  }
  function follow(clientX: number) {
    const el = under(clientX);
    if (!el) return;
    light(el);
    const r = box.getBoundingClientRect(), all = items(), a = all[0], z = all[all.length - 1];
    const w = el.offsetWidth;
    const x = Math.max(a.offsetLeft, Math.min(z.offsetLeft + z.offsetWidth - w, clientX - r.left + box.scrollLeft - box.clientLeft - w / 2));
    const speed = calm() ? 0 : Math.min(Math.abs(clientX - px) / 90, 0.2);
    put(x, w, el.offsetTop, el.offsetHeight, 1 + speed);
    px = clientX;
  }

  function down(e: PointerEvent) {
    if (mode !== "idle" || !e.isPrimary || e.button !== 0) return;
    const on = (e.target as Element).closest("a, button") as HTMLElement | null;
    // a row that scrolls sideways is dragged by its pill only, so that the rest still scrolls
    if (box.scrollWidth > box.clientWidth + 1 && !(on && chosen(on))) return;
    mode = "press"; id = e.pointerId; x0 = px = e.clientX; y0 = e.clientY;
    addEventListener("pointermove", moved);
    addEventListener("pointerup", up);
    addEventListener("pointercancel", end);
    addEventListener("blur", end);
  }
  function moved(e: PointerEvent) {
    if (e.pointerId !== id) return;
    if (mode === "press") {
      const dx = Math.abs(e.clientX - x0), dy = Math.abs(e.clientY - y0);
      if (dx < SLOP && dy < SLOP) return;
      if (dy > dx) return end();
      mode = "drag";
      box.classList.add("sd-drag");
      try { box.setPointerCapture(id); } catch { /* gone */ }
    }
    follow(e.clientX);
  }
  function up(e: PointerEvent) {
    if (e.pointerId !== id) return;
    const to = mode === "drag" ? under(e.clientX) : null;
    if (mode === "drag") {
      // the click that follows a drag must not choose a second time
      const stop = (c: Event) => { c.preventDefault(); c.stopPropagation(); };
      addEventListener("click", stop, { capture: true });
      setTimeout(() => removeEventListener("click", stop, { capture: true }), 40);
    }
    end();
    if (to && !chosen(to)) setTimeout(() => to.click(), 60);
    else place();
  }
  function end() {
    mode = "idle";
    box.classList.remove("sd-drag");
    light(null);
    removeEventListener("pointermove", moved);
    removeEventListener("pointerup", up);
    removeEventListener("pointercancel", end);
    removeEventListener("blur", end);
    place();
  }

  function keys(e: KeyboardEvent) {
    if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    const all = items().filter((el) => !(el as HTMLButtonElement).disabled), i = all.indexOf(document.activeElement as HTMLElement);
    if (i < 0) return;
    const to = e.key === "ArrowRight" || e.key === "ArrowDown" ? (i + 1) % all.length
      : e.key === "ArrowLeft" || e.key === "ArrowUp" ? (i - 1 + all.length) % all.length
      : e.key === "Home" ? 0 : e.key === "End" ? all.length - 1 : -1;
    if (to < 0) return;
    e.preventDefault();
    e.stopPropagation();
    const el = all[to], label = key(), href = el.getAttribute("href");
    el.focus();
    el.click();
    // a link leads to a page that draws the control anew: the focus goes along
    if (href) setTimeout(() => document.querySelector<HTMLElement>(`[aria-label="${CSS.escape(label)}"] > a[href="${href}"]`)?.focus(), 80);
  }
  const still = (e: Event) => e.preventDefault();

  box.addEventListener("pointerdown", down);
  box.addEventListener("keydown", keys);
  box.addEventListener("dragstart", still);
  const watch = new MutationObserver(place);
  watch.observe(box, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ["class", "aria-pressed", "aria-selected", "aria-current", "disabled"] });
  // the class on items changes while one is lit; place() keeps out of the way then
  const size = new ResizeObserver(place);
  size.observe(box);
  queueMicrotask(first);

  return {
    destroy() {
      end();
      watch.disconnect();
      size.disconnect();
      box.removeEventListener("pointerdown", down);
      box.removeEventListener("keydown", keys);
      box.removeEventListener("dragstart", still);
      pill.remove();
    },
  };
}
