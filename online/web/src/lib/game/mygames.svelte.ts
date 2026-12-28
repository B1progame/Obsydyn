// The games on my own PC, from the sealed picture it publishes to my own devices (extras.pcs). The names are
// kept on this device, so the list is there while the PC is off.
import { app } from "../state.svelte";
import { extras, loadPcs } from "../extras.svelte";
import { parseGame } from "../media/payload";
import { sortGames, type MyGame } from "./matchgame";

const key = () => "games:" + (app.user?.id ?? "");

export function ensurePcs() {
  if (!extras.pcsLoaded) loadPcs().catch(() => {});
}

export function myGames(): MyGame[] {
  if (extras.pcs.length) {
    const list = sortGames(extras.pcs);
    if (!app.demo) try { localStorage.setItem(key(), JSON.stringify(list)); } catch {}
    return list;
  }
  try {
    const kept = JSON.parse(localStorage.getItem(key()) ?? "[]") as MyGame[];
    return kept.slice(0, 1000).flatMap((g) => { const game = parseGame(g); return game ? [{ ...game, last: Number(g.last) || 0 }] : []; });
  } catch { return []; }
}
