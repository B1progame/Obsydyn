// Once a day, quietly: new free games on Epic and Steam, and wishlist games that got cheaper.
import { api } from './api'
import { app, gs, pv, setG, toast, storeCc } from './state.svelte'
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

async function wishCheck() {
  if (gs('wish_alert', 'true') !== 'true') return
  const ids = pv('wishlist', '').split(',').filter(x => x.startsWith('steam:')).map(x => x.slice(6))
  if (!ids.length) return
  const prices = await api.steamPrices(ids, storeCc()).catch(() => [])
  for (const p of prices) {
    const k = 'wprice:' + p.appid
    const before = parseInt(gs(k, '0'))
    await setG(k, String(p.cents))
    if (before && p.cents < before) {
      const title = gs('wname:' + p.appid) || app.games.find(g => g.native_id === p.appid)?.title || 'A game on your wishlist'
      say(`${title} is cheaper: ${p.text}`, p.off ? `${p.off}% off` : 'Lower than before')
    }
  }
}

/** Once per day, a minute after start. */
export function dailyAlerts() {
  setTimeout(async () => {
    if (!app.native || app.offline) return
    if (Date.now() - parseInt(gs('alerts_at', '0')) < 20 * 3600000) return
    await setG('alerts_at', String(Date.now()))
    await freeCheck(); await wishCheck()
    ;(await import('./playing.svelte')).learnCouch()
  }, 75000)
}
