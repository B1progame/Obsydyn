// Matching and ordering of the games on my own PC (no state, so it can be tested alone).
import type { Pc, PcGame } from "../extras.svelte";
import { gameOf, type PlayGame } from "../media/payload";

export interface MyGame extends PlayGame { last: number }

/** most recently played first; over several PCs each game once */
export function sortGames(pcs: { data: { games: PcGame[] } }[]): MyGame[] {
  const all = new Map<string, MyGame>();
  for (const p of pcs) {
    for (const g of p.data.games) {
      const game = gameOf(String(g.id), String(g.title));
      if (!game) continue;
      const id = game.k ? game.k + ":" + game.i : "n:" + game.n.toLowerCase();
      const last = Number(g.last) || 0;
      const have = all.get(id);
      if (!have || have.last < last) all.set(id, { ...game, last });
    }
  }
  return [...all.values()].sort((a, b) => b.last - a.last || a.n.localeCompare(b.n));
}

/** my own copy of a game somebody named: by the store's id, else by the very same name. The library id that
 *  goes to the PC is always one out of my own list, never a word of the message. */
export function findOn(pcs: Pc[], game: PlayGame): { pc: Pc; game: PcGame } | undefined {
  const order = [...pcs].sort((a, b) => Number(b.online) - Number(a.online));
  const by = (match: (g: PcGame) => boolean) => {
    for (const pc of order) { const g = pc.data.games.find(match); if (g) return { pc, game: g }; }
  };
  const name = game.n.toLowerCase();
  return (game.k ? by((g) => g.id === game.k + ":" + game.i) : undefined) ?? by((g) => g.title.trim().toLowerCase() === name);
}
