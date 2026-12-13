// Once a day, quietly: new free games on Epic and Steam, and wishlist games that got cheaper.
import { api } from './api'
import { app, gs, setG, toast } from './state.svelte'
import { tr } from './lang.svelte'
import { notice } from './playing.svelte'

const say = (title: string, desc: string) => { toast(tr(title) + '. ' + tr(desc), 9000); if (app.running.length) notice(title, desc) }

async function freeCheck() {
  if (gs('free_alert', 'true') !== 'true') return
  const f = await api.freeGames().catch(() => [])
  const now = f.filter(g => g.when !== 'soon')
  if (!now.length) return
  const seen = new Set(gs('free_seen', '').split('\n').filter(Boolean))
  const fresh = now.filter(g => !seen.has(g.id))
  await setG('free_seen', [...new Set([...seen, ...now.map(g => g.id)])].slice(-200).join('\n'))
  // the very first check only remembers what is free, so nothing old is announced
  if (!seen.size || !fresh.length) return
  say(fresh.length === 1 ? `Free now on ${fresh[0].store}: ${fresh[0].title}` : `${fresh.length} new free games`, fresh.length === 1 ? 'Claim it in the Store' : fresh.map(g => g.title).slice(0, 3).join(', '))
}

// The wishlist check lives with the Store (storedata.svelte.ts): it also sees releases and free games.
async function wishCheck() { await (await import('./storedata.svelte')).wishAlerts() }

/** Once per day, a minute after start. */
export function dailyAlerts() {
  // the wishlist is looked at soon after start (at most every 6 hours), the free games once a day
  setTimeout(() => { if (app.native && !app.offline) wishCheck() }, 25000)
  setTimeout(async () => {
    if (!app.native || app.offline) return
    if (Date.now() - parseInt(gs('alerts_at', '0')) < 20 * 3600000) return
    await setG('alerts_at', String(Date.now()))
    await freeCheck(); await wishCheck()
    ;(await import('./playing.svelte')).learnCouch()
  }, 75000)
}
