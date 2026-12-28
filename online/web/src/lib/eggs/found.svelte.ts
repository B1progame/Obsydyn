// Which hidden things have been found on this device.

export type Egg = "prism" | "gem" | "lens" | "greet" | "shake" | "console" | "game";

/** shaking needs no question only where the browser never asks; an iPhone would show a dialog */
export const canShake = typeof DeviceMotionEvent !== "undefined" && typeof (DeviceMotionEvent as any).requestPermission !== "function" && matchMedia("(pointer: coarse)").matches;
/** only what can be found on this device is counted */
export const EGGS: Egg[] = ["prism", "gem", "lens", "greet", ...(canShake ? ["shake" as const] : []), ...(matchMedia("(pointer: fine)").matches ? ["console" as const] : []), "game"];

function load(): Egg[] {
  try { const a = JSON.parse(localStorage.getItem("eggs") ?? "[]") as Egg[]; return EGGS.filter((e) => a.includes(e) || (e === "prism" && localStorage.getItem("prism") === "1")); }
  catch { return []; }
}
export const eggs = $state({ found: load() });

/** true the first time. Nothing pops up: the effect itself is the answer */
export function discover(egg: Egg): boolean {
  if (eggs.found.includes(egg) || !EGGS.includes(egg)) return false;
  eggs.found = [...eggs.found, egg];
  localStorage.setItem("eggs", JSON.stringify(eggs.found));
  return true;
}
