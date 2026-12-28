// The goodbye after a call or a party. Microphone and camera are off before this is asked for: it is only
// a picture, lies over the page without taking a single tap, and is gone by itself.

export interface End {
  kind: "call" | "party";
  name: string;
  /** whose picture (a call) */
  id?: string;
  /** 0: it never connected */
  seconds: number;
}
export interface ShownEnd extends End { n: number; x: number; y: number }

export const end = $state({ shown: null as ShownEnd | null });
export const END_MS = 1600;
let seq = 0;
let timer: ReturnType<typeof setTimeout> | undefined;

export function showEnd(what: End) {
  if (typeof document === "undefined") return;
  clearTimeout(timer);
  // the red button that was just pressed is where it folds to; without one, the foot of the screen
  const r = document.querySelector(".call[open] .ctl.end .ic, .party-bar .ctl.end .ic, .live-btn.end")?.getBoundingClientRect();
  end.shown = { ...what, n: ++seq, x: r ? r.left + r.width / 2 - innerWidth / 2 : 0, y: r ? r.top + r.height / 2 - innerHeight * 0.42 : innerHeight * 0.45 };
  timer = setTimeout(clearEnd, END_MS);
}
export function clearEnd() {
  clearTimeout(timer);
  end.shown = null;
}
