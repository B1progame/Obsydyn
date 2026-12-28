// Game night, weekly tasks, favourite trophies: what travels inside the sealed boxes, and the choosing of a
// task. No browser and no server here. Whatever arrives is checked and cut to size before it is shown.

export const GAMES = 3;
export const FAVOURITES = 6;

export type Answer = "yes" | "maybe" | "no";
export interface PlanText { title: string; games: string[]; note: string }
export interface Trophy { name: string; game: string; at: number }
export type TaskKind = "new" | "second" | "revisit" | "favourite" | "tell" | "free";
export const TASKS: TaskKind[] = ["new", "second", "revisit", "favourite", "tell", "free"];
export interface QuestShare { week: string; kind: TaskKind; done: boolean }
export interface LibraryGame { id: string; title: string; min?: number; last?: number }

const DAY = 86400_000;
const text = (v: unknown, max: number): string =>
  typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f\u200e\u200f\u202a-\u202e\u2066-\u2069]+/g, " ").trim().slice(0, max) : "";

/** a chat between two has the same name on both sides; a group is its own id */
export const convKey = (me: string, conv: string, group: boolean) => (group ? conv : [me, conv].sort().join("~"));

export const cleanPlan = (p: PlanText): PlanText => ({
  title: text(p.title, 60),
  games: p.games.map((g) => text(g, 60)).filter(Boolean).slice(0, GAMES),
  note: text(p.note, 200),
});

export const planPayload = (p: PlanText, by: string, conv: string, at: number) => ({ t: "plan", v: 1, by, conv, at, ...cleanPlan(p) });

/** null unless this really is the plan of this writer, for this chat, at this time: the server cannot move it */
export function readPlan(o: any, by: string, conv: string, at: number): PlanText | null {
  if (o?.t !== "plan" || o.v !== 1 || o.by !== by || o.conv !== conv || o.at !== at || !Array.isArray(o.games)) return null;
  return cleanPlan(o);
}

export const answerPayload = (answer: Answer, by: string, plan: string) => ({ t: "plan-answer", v: 1, by, plan, answer });
export function readAnswer(o: any, by: string, plan: string): Answer | null {
  if (o?.t !== "plan-answer" || o.v !== 1 || o.by !== by || o.plan !== plan) return null;
  return o.answer === "yes" || o.answer === "maybe" || o.answer === "no" ? o.answer : null;
}

/** ISO week, in the person's own time: "2026-W52" */
export function weekKey(at: number): string {
  const d = new Date(at);
  const x = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  x.setUTCDate(x.getUTCDate() + 4 - (x.getUTCDay() || 7));
  const week = Math.ceil(((x.getTime() - Date.UTC(x.getUTCFullYear(), 0, 1)) / DAY + 1) / 7);
  return `${x.getUTCFullYear()}-W${String(week).padStart(2, "0")}`;
}

const hash = (s: string) => [...s].reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) >>> 0, 2166136261);

/** what the library offers for each kind of task. None of them asks for more hours. */
function pools(games: LibraryGame[], now: number): Record<TaskKind, LibraryGame[]> {
  const min = (g: LibraryGame) => g.min ?? 0;
  return {
    new: games.filter((g) => min(g) === 0),
    second: games.filter((g) => min(g) > 0 && min(g) < 60),
    revisit: games.filter((g) => !!g.last && now - g.last > 365 * DAY),
    favourite: games.filter((g) => min(g) >= 300),
    tell: games.filter((g) => min(g) >= 60),
    free: [],
  };
}

/** One task for this week, the same however often it is asked. `skip` is "show me another". */
export function pickTask(games: LibraryGame[], who: string, week: string, skip = 0, now = Date.now()): { kind: TaskKind; game: LibraryGame | null } {
  const all = pools(games, now);
  const kinds = TASKS.filter((k) => k === "free" || all[k].length);
  const h = hash(who + "|" + week);
  const kind = kinds[(h + skip) % kinds.length];
  const pool = all[kind];
  return { kind, game: pool.length ? pool[(h + skip * 7) % pool.length] : null };
}

export const questPayload = (q: QuestShare, by: string) => ({ t: "quest", v: 1, by, week: q.week, kind: q.kind, done: q.done });
/** only this week's word counts */
export function readQuest(o: any, by: string, week: string): QuestShare | null {
  if (o?.t !== "quest" || o.v !== 1 || o.by !== by || o.week !== week || !TASKS.includes(o.kind)) return null;
  return { week, kind: o.kind, done: o.done === true };
}

export const trophyKey = (x: { name: string; game: string }) => x.game + "\u0000" + x.name;

export function cleanTrophies(list: unknown, max: number): Trophy[] {
  if (!Array.isArray(list)) return [];
  const seen = new Set<string>();
  const out: Trophy[] = [];
  for (const x of list as any[]) {
    const t = { name: text(x?.name, 80), game: text(x?.game, 80), at: Number.isFinite(x?.at) ? x.at : 0 };
    if (!t.name || !t.game || seen.has(trophyKey(t))) continue;
    seen.add(trophyKey(t));
    out.push(t);
    if (out.length >= max) break;
  }
  return out;
}

export const showcasePayload = (items: Trophy[], by: string) => ({ t: "showcase", v: 1, by, items: cleanTrophies(items, FAVOURITES) });
export const readShowcase = (o: any, by: string): Trophy[] => (o?.t === "showcase" && o.v === 1 && o.by === by ? cleanTrophies(o.items, FAVOURITES) : []);
export const readTrophyList = (o: any): Trophy[] => (o?.t === "mytrophies" && o.v === 1 ? cleanTrophies(o.items, 400) : []);
