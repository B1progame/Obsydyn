// Hands the website the Wrapped of the active profile: once a day, when the choice of hidden games changes, and when
// Wrapped is opened in the app. Only with "Show my library online" switched on; Rust checks that again.
import { app, byId, pid } from './state.svelte'
import { hidden } from './libmeta.svelte'
import { on, call } from './online.svelte'
import { api } from './api'
import { gather, wrappedYears, loadWrappedData } from './wrapdata.svelte'
import { calcWrapped, readiness } from './wrapcalc'
import { MAX_YEARS, toRecord, without, type SharedWrap } from './wrapshare'

/** Hidden by the person, by the age limit, or another profile's game that is not free for everyone. */
export function leftOut(): Set<string> {
  const skip = hidden()
  const shown = new Set(app.games.map(g => g.id))
  for (const g of app.all) if (!shown.has(g.id) || (g.owner != null && g.owner !== pid() && g.share !== 'always_allow')) skip.add(g.id)
  return skip
}

export function sharedYears(skip = leftOut()): SharedWrap[] {
  const now = new Date()
  const years = [...new Set([now.getFullYear(), ...wrappedYears()])].sort((a, b) => b - a)
  const out: SharedWrap[] = []
  for (const y of years) {
    if (out.length >= MAX_YEARS) break
    const w = calcWrapped(without(gather(y), skip))
    if (!w || readiness(w, y, now, true).state !== 'ready') continue
    const r = toRecord(w, id => byId(id)?.title ?? '')
    if (r) out.push(r)
  }
  return out
}

/** A small copy of a game's cover as a data address; nothing when it cannot be read. */
async function smallCover(id: string): Promise<string | undefined> {
  try {
    const src = byId(id)?.img?.tile
    if (!src) return
    const url = /^https:\/\//i.test(src) ? await api.artData(src) : src
    if (!url) return
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.src = url
    await img.decode()
    const cv = document.createElement('canvas'); cv.width = 180; cv.height = 240
    const scale = Math.max(cv.width / img.naturalWidth, cv.height / img.naturalHeight)
    const w = img.naturalWidth * scale, h = img.naturalHeight * scale
    cv.getContext('2d')!.drawImage(img, (cv.width - w) / 2, (cv.height - h) / 2, w, h)
    const data = cv.toDataURL('image/jpeg', 0.72)
    return data.length <= 16000 ? data : undefined
  } catch { return }
}

let done = ''
let busy = false
export async function publishWrapped(force = false) {
  const who = pid()
  if (busy || !on.v?.pcShow || !app.games.length || app.secsMergedFor !== who) return
  const skip = leftOut()
  const key = [who, new Date().toDateString(), ...[...skip].sort()].join('|')
  if (!force && key === done) return
  busy = true
  try {
    await loadWrappedData()
    const years = sharedYears(skip)
    const first = years[0]?.top[0]
    if (first) { const c = await smallCover(first.id); if (c) years[0].cover = c }
    if (who !== pid()) return
    await call('online_wrapped_publish', { data: { years } })
    done = key
  } catch { /* tried again later */ }
  finally { busy = false }
}
