// Things that run quietly while Obsydyn is open: the price watch, the wish list lines for the phone page,
// the PC's volume and brightness at night, and switching to a remembered room when its screen is there.
import { api, type Screen } from './api'
import { app, pv, pbool, gs, setG, setP, toast, pid, openOv } from './state.svelte'
import { night } from './night.svelte'
import { tf, tr } from './lang.svelte'
import { readLog, watchDue, isChild } from './pricewatch'
import { extra } from './b28yapi'
import { readRooms, saveRoom, forgetRoom, findRoom, roomChanges, onScreen, type Room, type Now } from './rooms'

export const living = $state({ screen: null as Screen | null })

export const rooms = () => readRooms(gs('rooms', '[]'))
const seen = () => gs('screens_seen', '').split('\n').filter(Boolean)

/** What a room would remember, read from how things are right now. */
export async function current(): Promise<Now> {
  const [audio, perf] = await Promise.all([api.audioInfo().catch(() => null), api.perfInfo().catch(() => null)])
  return {
    text: pv('text_scale', '1'),
    safe: parseInt(gs('safe_area', '0'), 10) || 0,
    out: audio?.outputs.find(o => o[2])?.[0] ?? '',
    hdr: perf?.hdr?.supported ? (perf.hdr.enabled ? 'on' : 'off') : '',
    night: pbool('night'),
  }
}

export async function rememberScreen(name: string) {
  const s = living.screen
  if (!s) return
  await setG('rooms', JSON.stringify(saveRoom(rooms(), { key: s.key, name, ...(await current()) })))
  toast(tf('{0} is remembered', tr(name)))
}
export const updateRoom = async (key: string, patch: Partial<Room>) => {
  const r = findRoom(rooms(), key)
  if (r) await setG('rooms', JSON.stringify(saveRoom(rooms(), { ...r, ...patch })))
}
export const forget = (key: string) => setG('rooms', JSON.stringify(forgetRoom(rooms(), key)))

export async function applyRoom(room: Room) {
  const c = roomChanges(room, await current())
  if (!Object.keys(c).length) return
  if (c.text !== undefined) await setP('text_scale', c.text)
  if (c.safe !== undefined) await setG('safe_area', String(c.safe))
  if (c.out) await api.setAudioOutput(c.out).catch(() => {})
  if (c.hdr) await api.perfSetHdr(c.hdr === 'on').catch(() => {})
  if (c.night !== undefined) await setP('night', String(c.night))
  toast(tf('{0}: settings for this screen are on', tr(room.name)), 6000)
}

let lastKey = ''
export async function lookAtScreen() {
  const s = await api.screenNow().catch(() => null)
  if (JSON.stringify(s) !== JSON.stringify(living.screen)) living.screen = s
  // never in the middle of a game: the same screen is looked at again once it has ended
  if (!s || !pid() || app.running.length || s.key === lastKey) return
  // a question has to wait for a quiet moment: Home with nothing open
  const what = onScreen(rooms(), seen(), s.key)
  if (what === 'offer' && app.ov.length) return
  lastKey = s.key
  if (what === 'none') return
  if (what === 'apply') { await applyRoom(findRoom(rooms(), s.key)!); return }
  await setG('screens_seen', [...seen(), s.key].slice(-20).join('\n'))
  if (what === 'offer') openOv('room')
}

/** The wish list's last news for the profile at the PC, so a phone joined with it can show them. */
export function sharePrices() {
  const child = isChild(pv('child'), pv('age', 'all'))
  const list = readLog(pv('wish_log', '[]')).filter(n => !child || (n.kind !== 'cheaper' && n.kind !== 'target'))
  api.phonePrices(pid() ?? null, list.slice(0, 5).map(n => ({ title: n.title, price: n.price }))).catch(() => {})
}

/** Lowers the PC's volume or screen brightness while it is night, and puts them back otherwise. */
export function nightPc() {
  const on = night()
  const vol = on && pbool('night_pcvol') ? parseFloat(pv('night_pcvol_to', '0.25')) : null
  const bright = on && pbool('night_pcbright') ? parseFloat(pv('night_pcbright_to', '0.4')) : null
  api.nightPc(vol, bright).catch(() => {})
}

export function initLiving() {
  if (!app.native) return () => {}
  const screens = setInterval(() => { if (!document.hidden) lookAtScreen() }, 20_000)
  const watch = setInterval(async () => {
    if (app.offline || app.running.length || !watchDue(gs('wish_watch', 'false') === 'true', parseInt(gs('store_wish_at', '0'), 10), Date.now())) return
    ;(await import('./storedata.svelte')).wishAlerts()
  }, 15 * 60_000)
  setTimeout(lookAtScreen, 4000)
  // plugged in or changed: look at once; several events come together, so one short wait
  let soon = 0, gone = false, stop = () => {}
  extra.onScreens(() => { clearTimeout(soon); soon = window.setTimeout(lookAtScreen, 700) }).then(f => { if (gone) f(); else stop = f }).catch(() => {})
  return () => { clearInterval(screens); clearInterval(watch); clearTimeout(soon); gone = true; stop() }
}
