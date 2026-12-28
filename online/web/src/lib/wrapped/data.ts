// Wrapped on the website: what arrives (from the person's own PC inside the sealed "My PC" picture, or a child's
// family report) turned into one plain shape, and which cards that shape can honestly show. Pure functions.

export interface Named { name: string; secs: number }
export interface Year {
  y: number;
  kind: "dated" | "year" | "all";
  since: number;
  secs: number;
  sessions: number;
  days: number;
  months: number[] | null;
  weekdays: number[] | null;
  parts: number[] | null;
  peak: number;
  /** only the busiest weekday is known (Monday = 0), as in a family report */
  bestDay: number;
  top: Named[];
  cover: string;
  longest: { name: string; secs: number; at: number } | null;
  /** null: the report says nothing about achievements */
  ach: { n: number; rare: { game: string; name: string; pct: number | null } | null } | null;
  prev: { y: number; secs: number } | null;
}
export type Card = "intro" | "hours" | "top" | "list" | "months" | "rhythm" | "longest" | "trophies" | "compare" | "close";

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : 0);
const str = (v: unknown) => (typeof v === "string" ? v.slice(0, 80) : "");
const list = (v: unknown, n: number) => (Array.isArray(v) && v.length === n && v.some((x) => num(x) > 0) ? v.map(num) : null);

/** One record as the PC sends it. Anything odd is left out, never shown. */
export function parseYear(v: any): Year | null {
  if (!v || !Number.isInteger(v.y) || v.y < 2000 || v.y > 2200) return null;
  const dated = v.kind === "dated";
  const top: Named[] = (Array.isArray(v.top) ? v.top : []).map((x: any) => ({ name: str(x?.name), secs: num(x?.secs) })).filter((x: Named) => x.name && x.secs).slice(0, 5);
  const n = num(v.ach?.n);
  const secs = num(v.secs);
  if (!secs && !n) return null;
  const rare = v.ach?.rare;
  return {
    y: v.y,
    kind: dated ? "dated" : v.kind === "year" ? "year" : "all",
    since: num(v.since),
    secs,
    sessions: num(v.sessions),
    days: num(v.days),
    months: dated ? list(v.months, 12) : null,
    weekdays: dated ? list(v.weekdays, 7) : null,
    parts: dated ? list(v.parts, 4) : null,
    peak: dated && Number.isInteger(v.peak) && v.peak >= 0 && v.peak < 24 ? v.peak : -1,
    bestDay: -1,
    top,
    cover: typeof v.cover === "string" && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(v.cover) && v.cover.length <= 16000 ? v.cover : "",
    longest: dated && num(v.longest?.secs) && str(v.longest?.name) ? { name: str(v.longest.name), secs: num(v.longest.secs), at: num(v.longest.at) } : null,
    ach: { n, rare: n && str(rare?.name) ? { game: str(rare.game), name: str(rare.name), pct: typeof rare.pct === "number" && rare.pct >= 0 && rare.pct <= 100 ? rare.pct : null } : null },
    prev: dated && num(v.prev?.secs) ? { y: num(v.prev.y), secs: num(v.prev.secs) } : null,
  };
}

/** Why there is nothing to show, or the years to show. */
export type Found = { state: "nopc" | "old" | "nodata" } | { state: "ok"; years: Year[] };
export function fromPcs(pcs: { data: { wrapv?: unknown; wrapped?: unknown } }[]): Found {
  if (!pcs.length) return { state: "nopc" };
  if (!pcs.some((p) => p.data.wrapv)) return { state: "old" };
  // two PCs often know the same launcher hours: per year the fuller record, never a sum
  const by = new Map<number, Year>();
  for (const p of pcs) for (const raw of Array.isArray(p.data.wrapped) ? p.data.wrapped : []) {
    const r = parseYear(raw), have = r && by.get(r.y);
    if (r && (!have || r.secs > have.secs)) by.set(r.y, r);
  }
  const years = [...by.values()].sort((a, b) => b.y - a.y);
  return years.length ? { state: "ok", years } : { state: "nodata" };
}

const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
/** A child's family report: fewer figures, so fewer cards. */
export function fromChild(w: { year: number; gamesSeconds: number; achievements: number; longestSessionSeconds: number; busiestDay: string; topGames: { name: string; seconds: number }[] }): Year | null {
  const r = parseYear({ y: w.year, kind: "year", secs: w.gamesSeconds, top: (w.topGames ?? []).map((g) => ({ name: g.name, secs: g.seconds })), ach: { n: w.achievements } });
  if (!r) return null;
  r.bestDay = DAYS.indexOf(w.busiestDay);
  if (num(w.longestSessionSeconds)) r.longest = { name: "", secs: w.longestSessionSeconds, at: 0 };
  return r;
}

export const bestMonth = (r: Year) => (r.months ? r.months.indexOf(Math.max(...r.months)) : -1);
export const bestDay = (r: Year) => (r.weekdays ? r.weekdays.indexOf(Math.max(...r.weekdays)) : r.bestDay);
export const bestPart = (r: Year) => (r.parts ? r.parts.indexOf(Math.max(...r.parts)) : -1);
/** The year before: what the record says, else the record of that year, and only when both count recorded plays. */
export function before(r: Year, all: Year[]): { y: number; secs: number } | null {
  if (r.kind !== "dated") return null;
  const other = all.find((x) => x.y === r.y - 1 && x.kind === "dated");
  return r.prev ?? (other ? { y: other.y, secs: other.secs } : null);
}

export function cards(r: Year, all: Year[] = [r]): Card[] {
  const c: Card[] = ["intro"];
  if (r.secs >= 60) c.push("hours");
  if (r.top.length) c.push("top");
  if (r.top.length >= 2) c.push("list");
  if (r.months && r.months.filter((v) => v > 0).length >= 2) c.push("months");
  if (bestDay(r) >= 0 || bestPart(r) >= 0) c.push("rhythm");
  if (r.longest) c.push("longest");
  if (r.ach?.n) c.push("trophies");
  if (before(r, all)) c.push("compare");
  c.push("close");
  return c;
}

/** The year Start offers its card for: December, and January for the year before. */
export function season(now = new Date()): number | null {
  return now.getMonth() === 11 ? now.getFullYear() : now.getMonth() === 0 ? now.getFullYear() - 1 : null;
}

export const letters = (s: string) => s.split(/[^\p{L}\p{N}]+/u).filter(Boolean).slice(0, 2).map((w) => [...w][0]).join("").toUpperCase() || "?";
export const hue = (s: string) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7);
