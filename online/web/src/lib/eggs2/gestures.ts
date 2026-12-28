// The new hidden gestures. They only watch: no event is stopped, nothing is prevented, nothing is sent.
import { marble, snow, sparks, sundial, type Sundial } from "./scenes";
import { startLive, stopLive } from "./live";
import { fullMoon, milestone, rubbing, visit, wishIn, type Days } from "./moments";
import { hashNow } from "../route.svelte";
import type { Film } from "./films";

export type Point = { x: number; y: number };

/** five taps on the same empty spot */
export function knocks() {
  let hits: (Point & { t: number })[] = [];
  return (x: number, y: number, t: number): boolean => {
    hits = [...hits.filter((h) => t - h.t < 1800 && Math.hypot(h.x - x, h.y - y) < 48), { x, y, t }];
    if (hits.length < 5) return false;
    hits = [];
    return true;
  };
}

/** a full circle around a centre, at a fair distance from it */
export function circle(min: number, max: number) {
  let last: number | null = null, turned = 0, done = false;
  return (p: Point, c: Point): boolean => {
    const d = Math.hypot(p.x - c.x, p.y - c.y);
    if (done || d < min || d > max) { last = null; turned = 0; return false; }
    const a = Math.atan2(p.y - c.y, p.x - c.x);
    if (last !== null) {
      let step = a - last;
      if (step > Math.PI) step -= Math.PI * 2;
      if (step < -Math.PI) step += Math.PI * 2;
      // a change of direction starts again
      turned = turned * step < 0 && Math.abs(step) > 0.12 ? step : turned + step;
    }
    last = a;
    done = Math.abs(turned) >= Math.PI * 1.9;
    return done;
  };
}

const WORDS = ["aurora", "polarlicht", "nordlicht"];
export const isWord = (s: string) => WORDS.includes(s.trim().toLowerCase());
/** between two and five in the morning; the date it counts for */
export const lateNight = (d: Date): string | null => (d.getHours() >= 2 && d.getHours() < 5 ? d.toDateString() : null);

const CONTROLS = "a, button, input, textarea, select, label, summary, video, audio, canvas, dialog, [role=button], [role=dialog], [contenteditable], .dock, .sheet, .thread, .egg";
/** where a knock does not count: controls, and the gems with their own seven taps */
const BUSY = CONTROLS + ", svg.gem, .gem-turn, .gem-clock, .id-gem, .auth-logo";
/** a finger on a gem itself (not the one in the header, which has its own long press) */
const gemAt = (target: EventTarget | null, p: Point) => {
  if (!(target instanceof Element) || target.closest(".top-brand")) return null;
  const gem = target.closest("svg.gem") ?? target.closest(".gem-turn, .id-gem, .auth-logo")?.querySelector("svg.gem");
  const r = gem?.getBoundingClientRect();
  return r && p.x >= r.left && p.x <= r.right && p.y >= r.top && p.y <= r.bottom ? gem : null;
};

type Play = (film: Film, at: Point) => unknown; // false: it did not run

/** `open` answers whether anything hidden may happen right now */
export function startGestures(open: () => boolean, play: Play): () => void {
  const off: (() => void)[] = [];
  const on = <T extends Event>(target: EventTarget, name: string, fn: (e: T) => void) => {
    target.addEventListener(name, fn as EventListener, { passive: true, capture: true });
    off.push(() => target.removeEventListener(name, fn as EventListener, { capture: true }));
  };

  let knock = knocks();
  on<MouseEvent>(window, "click", (e) => {
    // a tap on a control, or one that only closes the keyboard, starts the count again
    if (!(e.target instanceof Element) || e.target.closest(BUSY) || !open() || getSelection()?.toString() || document.documentElement.classList.contains("kb")) { knock = knocks(); return; }
    if (knock(e.clientX, e.clientY, e.timeStamp)) play("shatter", { x: e.clientX, y: e.clientY });
  });

  // holding a gem still
  let timer: ReturnType<typeof setTimeout> | undefined, from: Point | null = null;
  const letGo = () => { clearTimeout(timer); from = null; };
  // a gem rubbed like a lamp; the clock's figures held (full moon) or dragged (a day runs past)
  let rub: ReturnType<typeof rubbing> | null = null, figures: Point | null = null, dial: Sundial | null = null;
  const letDial = () => { figures = null; dial?.release(); dial = null; };
  // drawing a circle around a gem
  let ring: ReturnType<typeof circle> | null = null, centre: Point = { x: 0, y: 0 };

  const down = (p: Point, target: EventTarget | null) => {
    letGo();
    ring = null;
    rub = null;
    figures = null;
    if (!open()) return;
    if (target instanceof Element && target.closest(".gem-clock p")) {
      figures = from = p;
      if (fullMoon(new Date())) timer = setTimeout(() => { if (open() && figures) play("moon", p); figures = from = null; }, 1600);
      return;
    }
    const stone = gemAt(target, p);
    if (stone) {
      rub = rubbing(Math.max(20, stone.getBoundingClientRect().width * 0.22), 5, 2200);
      from = p;
      timer = setTimeout(() => { if (open()) play("room", p); from = null; }, 2200);
      return;
    }
    if (target instanceof Element && target.closest(CONTROLS)) return;
    const gem = [...document.querySelectorAll("svg.gem")].find((g) => !g.closest(".top-brand") && g.getBoundingClientRect().width > 40);
    if (!gem) return;
    // taken once: a finger drawing on a phone scrolls the page, and the circle is around where the stone was
    const r = gem.getBoundingClientRect(), half = r.width / 2;
    centre = { x: r.x + half, y: r.y + r.height / 2 };
    ring = circle(half * 0.7, Math.max(half * 4, 160));
  };
  const move = (p: Point) => {
    if (from && Math.hypot(p.x - from.x, p.y - from.y) > 10) letGo();
    if (ring?.(p, centre) && open()) play("orbit", centre);
    if (rub?.(p.x, performance.now()) && open()) { rub = null; play("genie", p); }
    if (figures) {
      const dx = p.x - figures.x;
      if (!dial && Math.abs(dx) > 56 && Math.abs(dx) > 2 * Math.abs(p.y - figures.y)) {
        const made = sundial(innerWidth, innerHeight, new Date(), document.documentElement.lang || "en");
        if (startLive("sundial", open, () => made, 60)) dial = made;
        else figures = null;
      }
      dial?.pull(dx);
    }
  };
  const up = () => { letGo(); ring = null; rub = null; letDial(); };

  // the dock scrubbed from end to end and back, again and again: its lens comes loose
  let scrub: ReturnType<typeof rubbing> | null = null, loose = false;
  on<PointerEvent>(window, "pointerdown", (e) => {
    const dock = e.target instanceof Element ? e.target.closest("nav.dock") : null;
    loose = false;
    scrub = dock && dock.getBoundingClientRect().width > dock.getBoundingClientRect().height ? rubbing(dock.getBoundingClientRect().width * 0.45, 4, 3500) : null;
  });
  on<PointerEvent>(window, "pointermove", (e) => { if (scrub?.(e.clientX, e.timeStamp)) loose = true; });
  on<PointerEvent>(window, "pointerup", (e) => {
    const x = e.clientX, y = e.clientY;
    // after the release has done what it does (it opens the item under the finger)
    if (loose) setTimeout(() => startLive("marble", open, (w, h) => marble(x, y, w, h)), 450);
    loose = false;
    scrub = null;
  });
  on(window, "pointercancel", () => { loose = false; scrub = null; });
  // a page that moves, or text that gets marked, is someone reading: no knock and no hold
  on(window, "scroll", () => { letGo(); knock = knocks(); });
  on(document, "selectionchange", () => { if (getSelection()?.toString()) letGo(); });

  // fingers by touch events, which go on while the page scrolls; everything else by pointer events
  const finger = (e: TouchEvent) => ({ x: e.touches[0].clientX, y: e.touches[0].clientY });
  on<TouchEvent>(window, "touchstart", (e) => (e.touches.length === 1 ? down(finger(e), e.target) : up()));
  on<TouchEvent>(window, "touchmove", (e) => move(finger(e)));
  on(window, "touchend", up);
  on(window, "touchcancel", up);
  on<PointerEvent>(window, "pointerdown", (e) => { if (e.pointerType !== "touch" && e.button === 0) down({ x: e.clientX, y: e.clientY }, e.target); });
  on<PointerEvent>(window, "pointermove", (e) => { if (e.pointerType !== "touch" && e.buttons === 1) move({ x: e.clientX, y: e.clientY }); });
  on<PointerEvent>(window, "pointerup", (e) => { if (e.pointerType !== "touch") up(); });

  // a certain word in a search field (these only filter what is already on the device)
  let said = false;
  on<Event>(window, "input", (e) => {
    const field = e.target as HTMLInputElement;
    if (field.type !== "search") return;
    const now = isWord(field.value);
    if (now && !said && open()) { field.blur(); play("aurora", { x: innerWidth / 2, y: innerHeight / 2 }); }
    said = now;
  });

  // very late: once a night, on the start page, after a quiet moment
  let touched = 0;
  on(window, "pointerdown", () => { touched = Date.now(); });
  on(window, "keydown", () => { touched = Date.now(); });
  const night = () => {
    const day = lateNight(new Date());
    if (!day || localStorage.getItem("night-seen") === day || !open() || Date.now() - touched < 4000) return;
    if (document.visibilityState !== "visible" || !/^(#\/?(home)?)?$/.test(hashNow()) || document.activeElement?.matches("input, textarea")) return;
    localStorage.setItem("night-seen", day);
    play("night", { x: innerWidth / 2, y: innerHeight / 2 });
  };
  // days in a row: a crown on the seventh (and 30th, 100th, 365th), on the start page after a quiet moment
  const crown = () => {
    if (document.visibilityState !== "visible") return;
    let was: Days | null = null;
    try { was = JSON.parse(localStorage.getItem("egg-days") ?? "null"); } catch { /* starts again */ }
    const days = visit(was, new Date());
    if (days !== was) localStorage.setItem("egg-days", JSON.stringify(days));
    if (!milestone(days) || !open() || Date.now() - touched < 4000) return;
    if (!/^(#\/?(home)?)?$/.test(hashNow()) || document.activeElement?.matches("input, textarea")) return;
    if (play("comet", { x: innerWidth / 2, y: innerHeight / 2 }) === false) return;
    localStorage.setItem("egg-days", JSON.stringify({ ...days, shown: days.n }));
  };
  // a wish that arrives (or is sent) in a chat with a friend: both see it, once the keyboard is away
  const seen = new WeakSet<Element>();
  let waiting: { kind: "snow" | "sparks"; key: string; until: number } | null = null;
  const wish = () => {
    if (!/^#\/chats\/./.test(hashNow())) { waiting = null; return; }
    const chat = hashNow();
    for (const bubble of document.querySelectorAll(".messages .msg.fresh .bubble")) {
      if (seen.has(bubble)) continue;
      seen.add(bubble);
      const kind = wishIn(bubble.textContent ?? "");
      if (kind) waiting = { kind, key: `egg-${kind}:${chat}`, until: Date.now() + 120_000 };
    }
    // only between two: a group marks who wrote what
    if (!waiting || Date.now() > waiting.until || !waiting.key.endsWith(chat) || document.querySelector(".messages .from")) return;
    const today = new Date().toDateString();
    if (localStorage.getItem(waiting.key) === today) { waiting = null; return; }
    if (document.querySelector<HTMLTextAreaElement>(".composer textarea, .composer input[type=text]")?.value) return;
    const { kind, key } = waiting;
    if (startLive(kind, open, (w, h) => (kind === "snow" ? snow(w, h) : sparks(w, h)))) { localStorage.setItem(key, today); waiting = null; }
  };
  const soon = setTimeout(night, 6000), often = setInterval(night, 30000);
  const first = setTimeout(crown, 6500), again = setInterval(crown, 31000), listen = setInterval(wish, 700);
  off.push(() => { clearTimeout(soon); clearInterval(often); clearTimeout(first); clearInterval(again); clearInterval(listen); clearTimeout(timer); stopLive(); });

  return () => off.forEach((f) => f());
}
