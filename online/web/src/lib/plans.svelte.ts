// The three features on this device: fetch, open, seal, send. The server only ever gets sealed boxes.
import { api } from "./api";
import { approvedOnly, openJson, sealJson } from "./crypto";
import { app, friendOf, groupOf, myKey, nameOf, onPush } from "./state.svelte";
import { extras, loadPcs } from "./extras.svelte";
import { t } from "./i18n.svelte";
import { banner } from "./banner.svelte";
import {
  answerPayload, cleanTrophies, convKey, FAVOURITES, pickTask, planPayload, questPayload, readAnswer, readPlan, readQuest, readShowcase,
  readTrophyList, showcasePayload, weekKey, type Answer, type LibraryGame, type PlanText, type QuestShare, type Trophy,
} from "./plans";

type Dev = { id: string; pub: string };
export interface Plan {
  id: string; owner: string; conv: string; group: string | null; at: number;
  /** null: sealed for other devices of mine */
  text: PlanText | null;
  answers: Record<string, Answer>;
}
export interface Member { id: string; name: string; joined: boolean; devices: Dev[]; share: QuestShare | null }
export interface Circle { id: string; owner: string; joined: boolean; people: Member[] }

export const planning = $state({
  plans: [] as Plan[],
  circles: [] as Circle[],
  questsOn: typeof localStorage !== "undefined" && localStorage.getItem("quests") === "on",
  task: { week: "", skip: 0, done: false },
});

const me = () => app.user!.id;
const ownDevices = (): Dev[] => approvedOnly(app.devices) as Dev[];
const devicesOfUser = (user: string): Dev[] => (user === me() ? ownDevices() : (friendOf(user)?.devices ?? []) as Dev[]);
const sealFor = (payload: unknown, devices: Dev[]) => devices.map((d) => ({ device: d.id, blob: sealJson(payload, myKey(), d.pub) }));
function unseal(blob: string | null | undefined, device: string, devices: Dev[]): any {
  const pub = devices.find((d) => d.id === device)?.pub;
  if (!blob || !pub) return null;
  try { return openJson(blob, myKey(), pub); } catch { return null; }
}

// ---- game night ------------------------------------------------------------

function convDevices(conv: string): { group: boolean; devices: Dev[]; of: (user: string) => Dev[] } {
  const g = groupOf(conv);
  if (g) {
    const of = (user: string) => (g.members.find((m) => m.id === user)?.devices ?? []) as Dev[];
    return { group: true, devices: g.members.flatMap((m) => m.devices as Dev[]), of };
  }
  return { group: false, devices: [...ownDevices(), ...devicesOfUser(conv)], of: devicesOfUser };
}

export async function loadPlans() {
  const r = await api("GET", "/api/plans");
  planning.plans = (r.plans as any[]).map((p) => {
    const c = convDevices(p.conv);
    const key = convKey(me(), p.conv, !!p.group);
    const answers: Record<string, Answer> = {};
    for (const a of p.answers) {
      const answer = readAnswer(unseal(a.blob, a.device, c.of(a.user)), a.user, p.id);
      if (answer) answers[a.user] = answer;
    }
    return { id: p.id, owner: p.owner, conv: p.conv, group: p.group, at: p.at, answers, text: readPlan(unseal(p.blob, p.device, c.of(p.owner)), p.owner, key, p.at) };
  });
}

/** Creates a plan, or changes the one with `id`. */
export async function savePlan(conv: string, text: PlanText, at: number, id?: string) {
  const c = convDevices(conv);
  const copies = sealFor(planPayload(text, me(), convKey(me(), conv, c.group), at), c.devices);
  await (id ? api("PUT", "/api/plans/" + id, { at, copies }) : api("POST", "/api/plans", { ...(c.group ? { group: conv } : { to: conv }), at, copies }));
  await loadPlans();
}
export async function answerPlan(plan: Plan, answer: Answer) {
  const copies = sealFor(answerPayload(answer, me(), plan.id), convDevices(plan.conv).devices);
  await api("POST", `/api/plans/${plan.id}/answer`, { remind: answer !== "no", copies });
  await loadPlans();
}
export async function cancelPlan(id: string) {
  await api("DELETE", "/api/plans/" + id);
  await loadPlans();
}

// ---- weekly tasks ----------------------------------------------------------

const taskKey = () => "quests.task." + me();
/** the games of the person's own PCs, as the PC app shows them to their devices */
export function library(): LibraryGame[] {
  const byId = new Map<string, LibraryGame>();
  for (const pc of extras.pcs) for (const g of pc.data.games) byId.set(g.id, g);
  return [...byId.values()].sort((a, b) => (a.id < b.id ? -1 : 1));
}
export const myTask = () => pickTask(library(), me(), planning.task.week, planning.task.skip);

function loadTask() {
  const week = weekKey(Date.now());
  let kept: any = null;
  try { kept = JSON.parse(localStorage.getItem(taskKey()) ?? "null"); } catch { /* start over */ }
  planning.task = kept?.week === week ? { week, skip: Number(kept.skip) || 0, done: kept.done === true } : { week, skip: 0, done: false };
}

export async function loadCircles() {
  loadTask();
  const r = await api("GET", "/api/quests");
  planning.circles = (r.circles as any[]).map((c) => ({
    id: c.id, owner: c.owner, joined: c.joined,
    people: (c.people as any[]).map((p) => ({
      id: p.id, name: p.name, joined: p.joined, devices: p.devices,
      share: readQuest(unseal(p.blob, p.device, p.devices), p.id, planning.task.week),
    })),
  }));
}
export async function openQuests() {
  await loadPcs().catch(() => {});
  await loadCircles();
  await shareTask();
}

/** tells the circles one is in which kind of task and whether it is done: never which game */
async function shareTask() {
  const mine = { week: planning.task.week, kind: myTask().kind, done: planning.task.done };
  for (const c of planning.circles.filter((x) => x.joined)) {
    const have = c.people.find((p) => p.id === me())?.share;
    if (have && have.kind === mine.kind && have.done === mine.done) continue;
    const devices = c.people.filter((p) => p.joined).flatMap((p) => p.devices);
    if (!devices.length) continue;
    await api("PUT", `/api/quests/${c.id}/state`, { copies: sealFor(questPayload(mine, me()), devices) });
    const self = c.people.find((p) => p.id === me());
    if (self) self.share = mine;
  }
}
export async function setTask(change: { done?: boolean; skip?: number }) {
  planning.task = { ...planning.task, ...change };
  localStorage.setItem(taskKey(), JSON.stringify(planning.task));
  await shareTask();
}
export async function inviteQuest(invite: string[]) { await api("POST", "/api/quests", { invite }); await openQuests(); }
export async function joinQuest(id: string) { await api("POST", `/api/quests/${id}/join`, {}); await openQuests(); }
export async function leaveQuest(id: string) { await api("POST", `/api/quests/${id}/leave`, {}); await loadCircles(); }
export async function setQuests(on: boolean) {
  if (!on) {
    await loadCircles();
    for (const c of planning.circles) await api("POST", `/api/quests/${c.id}/leave`, {});
    planning.circles = [];
    localStorage.removeItem(taskKey());
  }
  localStorage.setItem("quests", on ? "on" : "off");
  planning.questsOn = on;
  if (on) await openQuests();
}

// ---- favourite trophies ----------------------------------------------------

export async function myShowcase(): Promise<{ on: boolean; picked: Trophy[]; list: Trophy[] }> {
  const r = await api("GET", "/api/showcase");
  return {
    on: r.on,
    picked: r.pick ? readShowcase(unseal(r.pick.blob, r.pick.device, ownDevices()), me()) : [],
    list: r.list ? readTrophyList(unseal(r.list.blob, r.list.device, ownDevices())) : [],
  };
}
/** sealed anew for every friend's and own device; also after friends or devices changed */
export async function publishShowcase(items: Trophy[]) {
  const devices = [...ownDevices(), ...app.friends.filter((f) => !f.blocked).flatMap((f) => f.devices as Dev[])].slice(0, 200);
  await api("PUT", "/api/showcase", { copies: sealFor(showcasePayload(cleanTrophies(items, FAVOURITES), me()), devices) });
}
export const removeShowcase = () => api("DELETE", "/api/showcase");
export async function friendShowcase(friend: string): Promise<Trophy[]> {
  const r = await api("GET", "/api/showcase/" + friend);
  return r.showcase ? readShowcase(unseal(r.showcase.blob, r.showcase.device, devicesOfUser(friend)), friend) : [];
}

/** a game night, as a banner: the group's name, or the person's */
const note = (conv: string, from: string, line: string) =>
  banner({ kind: "plan", key: "plan:" + conv, who: conv, group: !!groupOf(conv), title: groupOf(conv)?.name ?? nameOf(from), line, href: "#/chats/" + conv });

onPush((m) => {
  if (m.type === "plans" || m.type === "plan-remind") {
    loadPlans().then(() => {
      // the page is in front: it says so itself, the service worker stays quiet then
      if (m.type === "plan-remind") {
        const p = planning.plans.find((x) => x.id === m.id);
        if (p) note(p.conv, p.conv, t("plan.soon"));
      } else if (m.invite && m.from !== me()) note(m.invite, m.from, t("plan.proposed", { name: nameOf(m.from) }));
    }).catch(() => {});
  }
  if (m.type === "quests" && planning.questsOn) loadCircles().catch(() => {});
});
