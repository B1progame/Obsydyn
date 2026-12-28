// Text and message effects as they travel: ranges over the plain text. An older app shows the text alone.

export const TEXT = ["big", "small", "shake", "nod", "explode", "ripple", "bloom", "jitter", "glow", "type", "prism", "fall", "beat", "glitch"] as const;
export const STYLE = ["b", "i", "u", "s"] as const;
export const BUBBLE = ["slam", "loud", "gentle", "ink", "frost", "shatter", "float", "neon"] as const;
export const SCREEN = ["shards", "beam", "echo", "stars", "fireworks", "aurora", "snow", "confetti", "rain", "comet"] as const;
export type TextFx = (typeof TEXT)[number] | (typeof STYLE)[number];
export type BubbleFx = (typeof BUBBLE)[number];
export type ScreenFx = (typeof SCREEN)[number];

export type Range = [start: number, end: number, fx: TextFx];
export interface Fx { r?: Range[]; b?: BubbleFx; s?: ScreenFx }

export const MAX_RANGES = 24;
/** beyond this many letters the movement is left out: each moving letter is its own element */
export const MAX_MOVING = 160;
const ALL: readonly string[] = [...TEXT, ...STYLE];
export const isStyle = (f: TextFx): boolean => (STYLE as readonly string[]).includes(f);

export function parseFx(v: unknown, length: number): Fx | undefined {
  if (!v || typeof v !== "object") return undefined;
  const o = v as Record<string, unknown>;
  const out: Fx = {};
  if (Array.isArray(o.r)) {
    const r = o.r.slice(0, MAX_RANGES).filter((x): x is Range => Array.isArray(x) && x.length === 3 && Number.isInteger(x[0]) && Number.isInteger(x[1]) && x[0] >= 0 && x[0] < x[1] && x[1] <= length && ALL.includes(x[2] as string));
    if (r.length) out.r = r.map(([a, b, f]) => [a, b, f]);
  }
  if ((BUBBLE as readonly unknown[]).includes(o.b)) out.b = o.b as BubbleFx;
  if ((SCREEN as readonly unknown[]).includes(o.s)) out.s = o.s as ScreenFx;
  return out.r || out.b || out.s ? out : undefined;
}

/** Switches `fx` on or off for [a, b). One movement and each style at most per letter. */
export function toggle(ranges: Range[], a: number, b: number, fx: TextFx): Range[] {
  if (b <= a) return ranges;
  const same = (f: TextFx) => (isStyle(fx) ? f === fx : !isStyle(f));
  const had = ranges.some(([s, e, f]) => f === fx && s <= a && e >= b);
  const out: Range[] = [];
  for (const [s, e, f] of ranges) {
    if (!same(f) || e <= a || s >= b) { out.push([s, e, f]); continue; }
    if (s < a) out.push([s, a, f]);
    if (e > b) out.push([b, e, f]);
  }
  if (!had) out.push([a, b, fx]);
  return out.sort((x, y) => x[0] - y[0] || x[1] - y[1]).slice(0, MAX_RANGES);
}

/** keeps the ranges on their words while the text is edited */
export function shift(ranges: Range[], before: string, after: string): Range[] {
  if (before === after || !ranges.length) return ranges;
  let head = 0;
  while (head < before.length && head < after.length && before[head] === after[head]) head++;
  let tail = 0;
  while (tail < before.length - head && tail < after.length - head && before[before.length - 1 - tail] === after[after.length - 1 - tail]) tail++;
  const oldEnd = before.length - tail, delta = after.length - before.length;
  const move = (p: number, end: boolean) => (p <= head ? p : p >= oldEnd ? p + delta : end ? head : after.length - tail);
  return ranges.map(([s, e, f]): Range => [move(s, false), move(e, true), f]).filter(([s, e]) => s >= 0 && e > s && e <= after.length);
}

/** the text is trimmed before it is sent: the ranges move with it */
export function trimmed(text: string, ranges: Range[]): { text: string; ranges: Range[] } {
  const body = text.trim();
  const off = text.length - text.trimStart().length;
  return { text: body, ranges: ranges.map(([s, e, f]): Range => [Math.max(0, s - off), Math.min(body.length, e - off), f]).filter(([s, e]) => e > s) };
}

export interface Run { text: string; fx: TextFx[] }
/** the text cut where the set of effects changes */
export function runs(text: string, ranges: Range[] = []): Run[] {
  const cuts = [...new Set([0, text.length, ...ranges.flatMap(([s, e]) => [s, e])])].filter((n) => n >= 0 && n <= text.length).sort((a, b) => a - b);
  const out: Run[] = [];
  for (let i = 0; i + 1 < cuts.length; i++) {
    const a = cuts[i], b = cuts[i + 1];
    out.push({ text: text.slice(a, b), fx: ranges.filter(([s, e]) => s <= a && e >= b).map((r) => r[2]) });
  }
  return out;
}

/** whole characters as a person sees them (an emoji is one) */
export function graphemes(s: string): string[] {
  const Seg = (Intl as unknown as { Segmenter?: new () => { segment(s: string): Iterable<{ segment: string }> } }).Segmenter;
  return Seg ? Array.from(new Seg().segment(s), (x) => x.segment) : Array.from(s);
}
