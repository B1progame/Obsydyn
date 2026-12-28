// Small hidden things: the Konami code or a long press on the logo unlocks the "prism" accent.
import { calm } from "./ui.svelte";
import { discover } from "./eggs/found.svelte";
import { playFilm } from "./eggs2/play.svelte";

export const easter = $state({ prism: localStorage.getItem("prism") === "1", burst: 0 });

export function setAccent(name: string) {
  localStorage.setItem("accent", name);
  document.documentElement.dataset.accent = name;
}

export function unlock() {
  easter.prism = true;
  localStorage.setItem("prism", "1");
  setAccent("prism");
  if (!playFilm("prism") && !calm()) { easter.burst++; setTimeout(() => (easter.burst = 0), 1600); }
  discover("prism");
}

const KONAMI = ["ArrowUp", "ArrowUp", "ArrowDown", "ArrowDown", "ArrowLeft", "ArrowRight", "ArrowLeft", "ArrowRight", "b", "a"];
let seen: string[] = [];
export function keys(e: KeyboardEvent) {
  seen = [...seen, e.key.length === 1 ? e.key.toLowerCase() : e.key].slice(-KONAMI.length);
  if (seen.length === KONAMI.length && seen.every((k, i) => k === KONAMI[i])) { seen = []; unlock(); }
}

/** Hold for a moment. A short tap still follows the link. */
export function longPress(el: HTMLElement) {
  let timer: ReturnType<typeof setTimeout> | undefined, fired = false;
  const down = () => { fired = false; el.classList.add("pressing"); timer = setTimeout(() => { fired = true; unlock(); }, 900); };
  const up = () => { clearTimeout(timer); el.classList.remove("pressing"); };
  const click = (e: Event) => { if (fired) e.preventDefault(); };
  const menu = (e: Event) => e.preventDefault();
  el.addEventListener("pointerdown", down); el.addEventListener("click", click); el.addEventListener("contextmenu", menu);
  for (const n of ["pointerup", "pointerleave", "pointercancel"]) el.addEventListener(n, up);
  return { destroy: up };
}
