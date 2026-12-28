// Right after an Epic sign-in the hours are fetched at once. Listens for the whole app, not only while the play
// time sheet is open (the sign-in can also start in Settings or on a game's trophies).
import { api } from './api'
import { app, loadPlay, pid } from './state.svelte'

export const epicHours = $state({ fetching: false })

/** Epic's server may not answer the first time: a few more tries, until its hours are there. */
export const EPIC_TRIES = [0, 3000, 8000, 20000]
let run = 0

export async function fetchEpicHours(waits: number[] = EPIC_TRIES) {
  const me = ++run, who = pid()
  epicHours.fetching = true
  try {
    for (const ms of waits) {
      await new Promise(r => setTimeout(r, ms))
      if (me !== run || who !== pid()) return
      await loadPlay().catch(() => {})
      if (Object.values(app.imported).some(i => i.from === 'Epic')) return
    }
  } finally { if (me === run) epicHours.fetching = false }
}

api.onEpic(name => { if (name !== null) fetchEpicHours() }).catch(() => {})
