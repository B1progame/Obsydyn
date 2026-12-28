// Three players for measuring how hard the course is (used by the tests only).
import { HZ, bot, newRun, step, type Event, type Run } from "./sim";
import { rng } from "../flow/course";

export type Who = "tapper" | "average" | "expert";
export function play(who: Who, seed: number, minutes = 10, sim = { newRun, step, bot }) {
  const run = sim.newRun(seed), r = rng(seed * 31 + who.length), out: Event[] = [], seen: boolean[] = [];
  let hold = true, until = 0, lapse = 0;
  for (let i = 0; i < HZ * 60 * minutes && run.alive; i++) {
    if (who === "tapper") {
      if (i >= until) { if (i) hold = !hold; until = i + HZ * (0.25 + r() * 0.9); }
    } else if (i && i % 6 === 0) {
      if (who === "expert") hold = sim.bot(run);
      else {
        // a practised hand: it knows what is coming, but its timing is out by up to 200 ms, and now and then
        // it presses at the wrong moment
        seen.push(sim.bot(run));
        if (seen.length > 4) seen.shift();
        hold = seen[Math.max(0, seen.length - 1 - Math.floor(r() * r() * 4))];
        if (i >= lapse && r() < 0.005) lapse = i + HZ * (0.3 + r() * 0.6);
        if (i < lapse) hold = true;
      }
    }
    sim.step(run, hold, out);
    out.length = 0;
  }
  return run;
}
export const median = (a: number[]) => [...a].sort((x, y) => x - y)[a.length >> 1];
export const seconds = (run: Run) => run.tick / HZ;
