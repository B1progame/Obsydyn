// Dates and counts that decide whether something hidden may happen. Pure, so it can be tested.

/** within a day and a half of a full moon (the mean month is off by some hours, which does not matter here) */
export function fullMoon(d: Date): boolean {
  const month = 29.530588853, newMoon = Date.UTC(2000, 0, 6, 18, 14);
  const age = (((d.getTime() - newMoon) / 864e5) % month + month) % month;
  return Math.abs(age - month / 2) <= 1.5;
}

export interface Days { day: string; n: number; shown?: number }
/** one more day of coming by; a day left out starts again at one */
export function visit(was: Days | null, now: Date): Days {
  const key = (d: Date) => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
  const today = key(now), before = key(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1));
  if (was?.day === today) return was;
  return was?.day === before ? { day: today, n: was.n + 1, shown: was.shown } : { day: today, n: 1 };
}
export const milestone = (d: Days) => [7, 30, 100, 365].includes(d.n) && d.shown !== d.n;

export type Wish = "snow" | "sparks";
export function wishIn(text: string): Wish | null {
  if (/(^|\W)(frohe weihnachten|frohes fest|merry christmas|happy christmas|let it snow|es schneit)(?!\w)/i.test(text)) return "snow";
  if (/(^|\W)(guten rutsch|frohes neues|happy new year)(?!\w)/i.test(text)) return "sparks";
  return null;
}

/**
 * Feed it where a finger or mouse is while pressed; true once it has turned round `turns` times, each leg
 * at least `leg` pixels long, all inside `ms`.
 */
export function rubbing(leg: number, turns: number, ms: number) {
  let from: number | null = null, edge = 0, way = 0, times: number[] = [], done = false;
  return (x: number, at: number): boolean => {
    if (from === null) { from = edge = x; return false; }
    if (!way) { if (Math.abs(x - from) >= leg) { way = Math.sign(x - from); edge = x; } return false; }
    if ((x - edge) * way > 0) { edge = x; return false; }
    if (Math.abs(x - edge) < leg) return false;
    way = -way;
    edge = x;
    times = [...times.filter((t) => at - t < ms), at];
    if (times.length < turns || done) return false;
    return (done = true);
  };
}
