// The long proof: SOAK=1 npx vitest run src/lib/pendel/soak (60 simulated minutes on 20 seeds)
import { expect, it } from "vitest";
import { HZ, bot, dailySeed, newRun, step, type Event } from "./sim";
declare const process: { env: Record<string, string | undefined> };

it.runIf(process.env.SOAK)("sixty minutes on twenty seeds without a dead end", () => {
  const first = Number(process.env.FIRST ?? 0);
  for (let d = first; d < first + Number(process.env.COUNT ?? 20); d++) {
    const r = newRun(dailySeed("soak-" + d)), out: Event[] = [];
    let hold = true, hits = 0;
    for (let i = 0; i < HZ * 3600 && r.alive; i++) {
      if (i && i % 6 === 0) hold = bot(r);
      out.length = 0;
      step(r, hold, out);
      for (const e of out) if (e.type === "hit" || e.type === "dead") hits++;
    }
    console.log(`seed ${d}: ${(r.tick / HZ / 60).toFixed(1)} min, ${(r.z / 1000).toFixed(1)} km, world ${r.world}, score ${r.score}, hits ${hits}, alive ${r.alive} ${r.end}`);
    expect(r.alive).toBe(true);
  }
}, 3_600_000);
