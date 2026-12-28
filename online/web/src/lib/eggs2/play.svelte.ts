// What is playing right now. Whoever may not be disturbed says so through the guard: a quiet page, a
// call, an account locked by parents. Nothing here sends or stores anything.
import type { Film } from "./films";

export const playing = $state({ film: null as Film | null, text: "", run: 0, bare: false });
let begin: (() => (() => void) | void) | undefined, undo: (() => void) | void;

let guard: () => boolean = () => false;
/** `blocked` answers true while no film may run. Until it is set, none does. */
export function setFilmGuard(blocked: () => boolean) { guard = () => !blocked(); }
/** the phone's data saver is on: no film is fetched */
export const savingData = () => !!(navigator as { connection?: { saveData?: boolean } }).connection?.saveData;
/** never over someone who is writing */
const writing = () => !!document.activeElement?.matches('textarea, [contenteditable="true"], input:not([type="button"]):not([type="submit"]):not([type="checkbox"]):not([type="radio"]):not([type="range"])');
export const mayPlay = () => guard() && document.visibilityState === "visible" && !playing.film && !writing() && !live && !savingData();

// something drawn live is up (live.ts): no film over it, and it not over a film
let live = false;
export const setLive = (on: boolean) => { live = on; };
export const mayPlayLive = () => guard() && document.visibilityState === "visible" && !playing.film && !writing();

/**
 * false if it may not run now. `text` is laid over the film by the page. `along` starts something of the
 * page's own when the first picture is there, and what it returns is called when the film ends.
 */
export function playFilm(film: Film, text = "", along?: () => (() => void) | void): boolean {
  if (!mayPlay()) return false;
  playing.film = film;
  playing.text = text;
  playing.run++;
  begin = along;
  // the page breaks itself underneath, so nothing may dim it
  playing.bare = !!along;
  return true;
}

/** the film's first picture is on screen */
export function started() { undo = begin?.(); begin = undefined; }

export function stopFilm() {
  playing.film = null;
  playing.text = "";
  begin = undefined;
  undo?.();
  undo = undefined;
}
