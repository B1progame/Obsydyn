// What the chat can do beside sending, as on the website: the typing sign, "delivered" marks, clearing a chat,
// groups, reports and game nights. Rust does the work (app/src-tauri/src/socialx.rs and crates/obsydyn-online).
import { on, call, errorText, refresh } from '../online.svelte'
import { app, toast, profile } from '../state.svelte'
import { tr, tf, raw } from '../lang.svelte'

export type Answer = 'yes' | 'maybe' | 'no'
export type PlanText = { title: string; games: string[]; note: string }
export type Plan = { id: string; owner: string; conv: string; group: boolean; at: number; answers: Record<string, Answer>; text: PlanText | null }

/** a child or guest profile: may answer, report and leave; starts no group and proposes no game night here */
export const child = () => !!on.v?.restricted

export const social = $state({
  /** user id -> writing until (ms) */
  typing: {} as Record<string, number>,
  /** own messages the other side has got */
  got: {} as Record<string, true>,
  plans: [] as Plan[],
  typingOn: read() !== 'off',
})

function read(): string | null { try { return localStorage.getItem('obs-typing') } catch { return null } }
/** like the website's switch: off means nothing is sent and nothing is shown */
export function setTyping(value: boolean) {
  social.typingOn = value
  try { localStorage.setItem('obs-typing', value ? 'on' : 'off') } catch {}
}

let said = 0, saidTo = ''
export function sayTyping(conv: string) {
  if (!social.typingOn || !on.v?.friends.some(f => f.id === conv && !f.blocked)) return
  if (conv === saidTo && Date.now() - said < 3000) return
  said = Date.now(); saidTo = conv
  void call('online_typing', { user: conv }).catch(() => {})
}

/** a notice of a game night: never over a running game, unless "While a game runs" was switched off */
function notice(text: string) {
  if (app.running.length && app.ps['dnd_game'] !== 'false') { app.notes.unshift({ text, at: Date.now() }); return }
  toast(text, 6000)
}

const act = <T,>(what: string, args: Record<string, unknown> = {}) => call<T>('chat_social', { what, args })
/** true when it worked; otherwise the reason is shown */
export async function attempt(what: string, args: Record<string, unknown> = {}): Promise<boolean> {
  try { on.error = ''; await act(what, args); return true } catch (e) { on.error = errorText(e); return false }
}

export async function loadPlans() {
  if (!on.v?.linked || !on.v.chat) return
  try { social.plans = await act<Plan[]>('plans') } catch { /* the old list stays */ }
}
export async function savePlan(conv: string, group: boolean, text: PlanText, at: number, id?: string) {
  const ok = await attempt('plan_save', { conv, group, at, id: id ?? '', ...text })
  if (ok) await loadPlans()
  return ok
}
export async function answerPlan(p: Plan, answer: Answer) {
  if (await attempt('plan_answer', { id: p.id, conv: p.conv, group: p.group, answer })) await loadPlans()
}
export async function cancelPlan(id: string) {
  if (await attempt('plan_cancel', { id })) await loadPlans()
}

export async function clearChat(conv: string) {
  if (!await attempt('clear', { conv })) return false
  if (on.chat === conv) {
    const ids = on.messages.flatMap(m => m.media?.map(i => i.id) ?? [])
    on.messages = []
    if (ids.length) void import('./engine.svelte').then(c => c.dropMedia(ids))
  }
  await refresh()
  return true
}

export async function createGroup(name: string, members: string[]): Promise<string> {
  try { on.error = ''; const id = await act<string>('group_create', { name, members }); await refresh(); return id } catch (e) { on.error = errorText(e); return '' }
}
export async function leaveGroup(conv: string) {
  if (!await attempt('group_leave', { conv })) return false
  if (on.chat === conv) { on.chat = ''; on.messages = [] }
  await refresh()
  return true
}

export const reportPeople = () => act<{ people: { id: string; username: string; displayName: string }[] }>('report_people')

const stops: Record<string, ReturnType<typeof setTimeout>> = {}
function stopTyping(user: string) { clearTimeout(stops[user]); delete social.typing[user] }

type Listen = typeof import('@tauri-apps/api/event').listen
export async function listenSocial(listen: Listen) {
  await listen<{ profile: number; from: string }>('online-typing', ({ payload: p }) => {
    if (p.profile !== profile()?.id || !social.typingOn) return
    stopTyping(p.from)
    social.typing[p.from] = Date.now() + 5000
    stops[p.from] = setTimeout(() => stopTyping(p.from), 5000)
  })
  await listen<{ message: { from?: string; mine: boolean } }>('online-message', ({ payload: p }) => { if (!p.message.mine && p.message.from) stopTyping(p.message.from) })
  await listen<{ profile: number; ids: string[] }>('online-delivered', ({ payload: p }) => {
    if (p.profile !== profile()?.id) return
    for (const id of p.ids) social.got[id] = true
  })
  await listen<{ profile: number; from?: string; invite?: string; remind?: string }>('online-plans', ({ payload: p }) => {
    if (p.profile !== profile()?.id) return
    if (p.remind) notice(tr('Game night starts soon'))
    else if (p.invite) {
      const name = on.v?.friends.find(f => f.id === p.from)?.name ?? on.v?.groups?.find(g => g.id === p.invite)?.name ?? ''
      notice(tf('{0} proposes a game night', raw(name)))
    }
    void loadPlans()
  })
}
