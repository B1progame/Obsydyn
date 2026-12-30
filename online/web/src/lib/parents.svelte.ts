import { api } from "./api";
import { openJson } from "./crypto";
import { myKey } from "./state.svelte";

export interface DayReport {
  v: 1; day: string;
  games: { seconds: number; items: { id: string; name: string; seconds: number; sessions: number }[] };
  apps: { seconds: number; items: { name: string; seconds: number }[] };
  achievements: { game: string; name: string; at: string }[];
  limitSeconds?: number;
}
export interface Wrapped {
  v: 1; year: number; gamesSeconds: number; appsSeconds: number; achievements: number; longestSessionSeconds: number;
  busiestDay: string; topGames: { name: string; seconds: number }[];
}
export interface StoreInfo {
  v: 1; updatedAt: string;
  library: { id: string; name: string; source: string; installed: boolean }[];
  wishlist: { name: string }[];
  requests: { name: string; at: string }[];
}
export interface Parent { id: string; username: string; displayName: string; owner: boolean; pending: boolean }
/** `owner`: I linked this child's PC, so I invite and remove the other parents */
export interface Child { id: string; nickname: string; appPub: string; createdAt: number; lastUpload: number | null; owner: boolean; parents: Parent[] }
export interface Invite { childId: string; nickname: string; from: { id: string; username: string; displayName: string } }

export const parents = $state({
  children: [] as Child[],
  invites: [] as Invite[],
  max: 4,
  selected: "",
  days: {} as Record<string, DayReport>,
  wrapped: [] as Wrapped[],
  store: null as StoreInfo | null,
  unreadable: 0,
  loading: false,
});

export async function loadChildren() {
  const r = await api("GET", "/api/parent/children");
  parents.children = r.children;
  parents.invites = r.invites ?? [];
  parents.max = r.maxParents ?? 4;
  if (!parents.children.some((c) => c.id === parents.selected)) parents.selected = parents.children[0]?.id ?? "";
  if (parents.selected) await loadReports();
}

export async function loadReports() {
  const child = parents.children.find((c) => c.id === parents.selected);
  parents.days = {}; parents.wrapped = []; parents.store = null; parents.unreadable = 0;
  if (!child) return;
  parents.loading = true;
  try {
    const r = await api("GET", `/api/parent/reports?child=${encodeURIComponent(child.id)}`);
    // another child was picked while this one was on its way: never show these under that name
    if (parents.selected !== child.id) return;
    parents.wrapped = []; parents.unreadable = 0;
    const days: Record<string, DayReport> = {};
    for (const x of r.reports as { kind: string; key: string; blob: string }[]) {
      try {
        const data = openJson<any>(x.blob, myKey(), child.appPub);
        if (x.kind === "day") days[x.key] = data;
        else if (x.kind === "wrapped") parents.wrapped.push(data);
        else if (x.kind === "store") parents.store = data;
      } catch { parents.unreadable++; }
    }
    parents.days = days;
    parents.wrapped.sort((a, b) => b.year - a.year);
  } finally { if (parents.selected === child.id) parents.loading = false; }
}

export async function linkChild(code: string, nickname: string) {
  const r = await api("POST", "/api/parent/link", { code, nickname });
  await loadChildren();
  parents.selected = r.id;
  await loadReports();
  return r as { id: string; appPub: string };
}

export async function unlinkChild(id: string) {
  await api("DELETE", "/api/parent/children/" + id);
  parents.selected = "";
  await loadChildren();
}

export async function inviteParent(child: string, userId: string) {
  await api("POST", `/api/parent/children/${child}/parents`, { userId });
  await loadChildren();
}

/** removes another parent, or oneself (then this is leaving) */
export async function removeParent(child: string, userId: string) {
  await api("DELETE", `/api/parent/children/${child}/parents/${userId}`);
  await loadChildren();
}

export async function answerInvite(child: string, accept: boolean) {
  await api("POST", `/api/parent/invites/${child}`, { accept });
  if (accept) parents.selected = child;
  await loadChildren();
}

// ---- aggregation for the charts ---------------------------------------------------

export const isoDay = (d: Date) => d.toISOString().slice(0, 10);

export function rangeDays(n: number, end = new Date()): string[] {
  const out: string[] = [];
  for (let i = n - 1; i >= 0; i--) { const d = new Date(end); d.setUTCDate(d.getUTCDate() - i); out.push(isoDay(d)); }
  return out;
}

export function series(days: string[]) {
  return days.map((d) => ({ day: d, games: parents.days[d]?.games.seconds ?? 0, apps: parents.days[d]?.apps.seconds ?? 0, limit: parents.days[d]?.limitSeconds }));
}

export function topItems(days: string[], kind: "games" | "apps", max = 8) {
  const m = new Map<string, number>();
  for (const d of days) for (const it of parents.days[d]?.[kind].items ?? []) m.set(it.name, (m.get(it.name) ?? 0) + it.seconds);
  return [...m.entries()].map(([name, seconds]) => ({ name, seconds })).sort((a, b) => b.seconds - a.seconds).slice(0, max);
}

export function achievements(days: string[]) {
  return days.flatMap((d) => parents.days[d]?.achievements ?? []).sort((a, b) => b.at.localeCompare(a.at));
}

export function fmtDuration(sec: number, h: string, m: string): string {
  const mins = Math.round(sec / 60);
  if (mins < 60) return `${mins} ${m}`;
  return `${Math.floor(mins / 60)} ${h} ${String(mins % 60).padStart(2, "0")} ${m}`;
}
