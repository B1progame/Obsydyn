// Routines: kept per profile, run through the same commands the menus use.
import { app, pv, setP, pid, toast, openOv, playGame } from './state.svelte'
import { api } from './api'
import { tr, tf, raw } from './lang.svelte'
import { skipTonight } from './night.svelte'
import { openSite } from './web.svelte'
import { launchApp } from './pcapps.svelte'
import { parse, run, words, type Routine, type Step } from './ablaufcalc'

export const routineUi = $state({ preview: '' as string })
export const routines = () => parse(pv('routines', '[]'))
export const saveRoutines = (l: Routine[]) => setP('routines', JSON.stringify(l))
export const stepText = (s: Step) => { const [key, parts] = words(s); return tf(key, ...parts.map(raw)) }
export const openRoutines = (preview = '') => { routineUi.preview = preview; openOv('ablauf') }
/** Routines stand first in the phone's list of games, marked, so the phone page needs no change. */
export const PHONE_MARK = '· Routine'
export const phoneRoutines = () => routines().filter(r => r.steps.length).map(r => ({ id: 'routine:' + r.id, title: `${r.name} ${PHONE_MARK}` }))

async function exec(s: Step) {
  switch (s.k) {
    case 'output': {
      const a = await api.audioInfo()
      if (!a.outputs.some(o => o[0] === s.id)) throw new Error('This sound output is not connected.')
      return api.setAudioOutput(s.id)
    }
    case 'volume': return api.setVolume(s.v / 100)
    case 'night': await setP('night', String(s.on)); if (s.on) await skipTonight(false); return
    case 'hdr': return api.perfSetHdr(s.on)
    case 'tv': await api.cecTest(s.on); return
    case 'game': {
      const g = app.games.find(x => x.id === s.id)
      if (!g?.installed) throw new Error('This game was not found on disk.')
      return playGame(g)
    }
    case 'app': { const why = await launchApp(s.id); if (why) throw new Error(why); return }
    case 'media': if (!(await openSite(s.url, s.name))) throw new Error('The page did not open.')
  }
}

let running = false
export async function runRoutine(r: Routine) {
  if (running || !r.steps.length) return
  running = true
  const who = pid()
  try {
    const failed = await run(r.steps, exec)
    // the profile may have changed while a game started
    if (who === pid() && !r.seen) await saveRoutines(routines().map(x => (x.id === r.id ? { ...x, seen: true } : x)))
    if (!failed.length) toast(tf('{0} is ready.', raw(r.name)), 4000)
    else toast(tf('{0}: did not work: {1}', raw(r.name), raw(failed.map(f => `${f.at + 1}. ${stepText(r.steps[f.at])} (${tr(f.why)})`).join(', '))), 9000)
  } finally { running = false }
}

/** From the phone: a routine nobody has seen yet shows its preview on the TV first. */
export function startRoutine(id: string) {
  const r = routines().find(x => x.id === id)
  if (!r) return
  if (r.seen) void runRoutine(r)
  else openRoutines(r.id)
}
