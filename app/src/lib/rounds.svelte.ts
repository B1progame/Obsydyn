// The rounds this player said yes to: remembered per profile, with one timer for the next one. Five minutes
// before, a card offers to start the game. Nothing polls.
import { app, pid, pv, setP, toast, openOv, byId } from './state.svelte'
import { api } from './api'
import { tf, raw } from './lang.svelte'
import { keep, gameIn, LEAD, type Round } from './rounds'

export const rounds = $state({ due: null as Round | null })
const shown = new Set<string>()
let timer: ReturnType<typeof setTimeout> | undefined

const list = (): Round[] => { try { return JSON.parse(pv('rounds', '[]')) } catch { return [] } }
export const roundGame = (title: string) => gameIn(title, app.games.filter(g => g.installed))

export async function addRound(r: Round) {
  await setP('rounds', JSON.stringify(keep(list(), Date.now(), r)))
  arm()
}
/** Sets the one timer. Called when a profile starts and when a round is added. */
export function arm() {
  clearTimeout(timer)
  const next = keep(list(), Date.now()).find(r => !shown.has(r.at + r.title))
  if (!next) return
  timer = setTimeout(() => fire(next), Math.max(0, Math.min(next.at - LEAD - Date.now(), 2 ** 31 - 1)))
}
function fire(r: Round) {
  if (!list().some(x => x.at === r.at && x.title === r.title)) return arm()
  shown.add(r.at + r.title)
  // a phone joined with this player gets the reminder too
  api.phoneRound(pid() ?? null, r.title, r.at)?.catch(() => {})
  const mins = Math.max(0, Math.round((r.at - Date.now()) / 60000))
  // over a running game only a short note; otherwise the card with the start button
  if (app.running.length) toast(tf('Game round soon: {0}', raw(r.title)), 8000)
  else { rounds.due = r; openOv('round') }
  if (mins > 0) toast(tf('{0} starts in {1} minutes', raw(r.title), mins), 8000)
  arm()
}
export const dueGame = () => { const g = rounds.due ? roundGame(rounds.due.title) : undefined; return g ? byId(g.id) : undefined }
