// The stage for what is drawn live over the page: one canvas, one thing at a time, silent. A tap, Escape or
// Back ends it, and so does anything that may not be disturbed. Nothing of it stays behind.
import { mayPlayLive, setLive } from "./play.svelte";

export interface Scene {
  /** draw one frame at t seconds; false when it is over */
  draw(g: CanvasRenderingContext2D, t: number, w: number, h: number): boolean;
}

let stop: (() => void) | null = null;
export const stopLive = () => stop?.();

/** `open` answers whether it may go on; false if it may not start now */
export function startLive(name: string, open: () => boolean, make: (w: number, h: number) => Scene | null, max = 14): boolean {
  if (stop || !open() || !mayPlayLive() || matchMedia("(prefers-reduced-motion: reduce)").matches) return false;
  const w = innerWidth, h = innerHeight, scene = make(w, h);
  if (!scene) return false;
  const canvas = document.createElement("canvas"), dpr = Math.min(devicePixelRatio || 1, 2);
  canvas.className = "egg-live";
  canvas.dataset.egg = name;
  canvas.setAttribute("aria-hidden", "true");
  canvas.width = w * dpr;
  canvas.height = h * dpr;
  canvas.style.cssText = "position:fixed;inset:0;width:100%;height:100%;z-index:995;touch-action:none;-webkit-tap-highlight-color:transparent";
  const g = canvas.getContext("2d");
  if (!g) return false;
  const born = performance.now();
  let frame = 0, pressed = false;
  const end = () => {
    if (!stop) return;
    stop = null;
    setLive(false);
    cancelAnimationFrame(frame);
    clearInterval(watch);
    canvas.remove();
    removeEventListener("keydown", key, true);
    removeEventListener("popstate", end);
    removeEventListener("hashchange", end);
    removeEventListener("resize", end);
    document.removeEventListener("visibilitychange", hidden);
  };
  const key = (e: KeyboardEvent) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); end(); } };
  const hidden = () => { if (document.hidden) end(); };
  // only a tap that began here ends it: the finger that set it off may still be on the glass
  canvas.addEventListener("pointerdown", () => { pressed = true; });
  canvas.addEventListener("click", (e) => { e.stopPropagation(); if (pressed && performance.now() - born > 350) end(); });
  addEventListener("keydown", key, true);
  addEventListener("popstate", end);
  addEventListener("hashchange", end);
  addEventListener("resize", end);
  document.addEventListener("visibilitychange", hidden);
  const watch = setInterval(() => { if (!open()) end(); }, 200);
  const tick = (now: number) => {
    const t = Math.max(0, (now - born) / 1000);
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);
    if (t > max || !scene.draw(g, t, w, h)) return end();
    frame = requestAnimationFrame(tick);
  };
  stop = end;
  setLive(true);
  document.body.append(canvas);
  frame = requestAnimationFrame(tick);
  return true;
}
