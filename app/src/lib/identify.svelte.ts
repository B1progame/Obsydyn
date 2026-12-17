// "Which game is this?": a game found under a file name (legoindy2.exe) gets its real name, and with it
// its pictures and everything else the app looks up by name. The finding is in the Rust part (ident.rs);
// this file starts it in the background, applies a result to the games on screen, and refreshes pictures.
import { api, type IdentHit, type IdentRec } from './api'
import { app, byId, decorate, gs, identOf, setG, toast, enrichArt } from './state.svelte'
import { tf } from './lang.svelte'
import type { Game } from './types'

/** Games a person added or a folder scan found: the ones whose name came from a file name. */
const eligible = (g: Game) => g.id.startsWith('native:custom:') || g.id.startsWith('native:folder:')
const MONTH = 30 * 86400

/** Takes the new settled name into the games on screen and the cached record into the settings. */
async function refresh(id: string, title: string | null) {
  const rec = await api.identInfo(id).catch(() => null)
  app.g['ident:' + id] = rec ? JSON.stringify(rec) : ''
  for (const list of [app.all, app.games]) for (const g of list) if (g.id === id) { if (title) g.title = title; g.img = decorate(g).img }
  if (app.detailFor?.id === id) { if (title) app.detailFor.title = title; app.detailFor.img = decorate(app.detailFor).img }
}

/** The pictures found for the old name do not belong to the new one: look again. */
async function freshArt(id: string) {
  await Promise.all([setG('art:' + id, ''), setG('artweb:' + id, '')])
  await enrichArt().catch(() => 0)
}

/** Once in the background after a scan: every game that has no settled name yet is looked at by itself. A clear
 *  answer is applied; a doubtful or missing one is remembered, and is only tried again after about a month. */
export async function identAuto() {
  if (!(window as any).__TAURI_INTERNALS__) return 0
  const now = Math.floor(Date.now() / 1000)
  const todo = app.all.filter(eligible).filter(g => {
    const r = identOf(g.id)
    return !r || ((r.by === 'none' || r.by === 'maybe') && now - r.at > MONTH)
  })
  const done: string[] = []
  for (const g of todo) {
    try {
      const r = await api.identGuess(g.id, !app.offline)
      if (r.status === 'applied') { await refresh(g.id, r.title); await freshArt(g.id); done.push(r.title) }
      else if (r.status !== 'unavailable') await refresh(g.id, null)
    } catch { /* one game must not stop the others */ }
  }
  if (done.length === 1) toast(tf('Recognised {0}', done[0]))
  else if (done.length > 1) toast(tf('Recognised {0} games by name', done.length))
  return done.length
}

/** The person chose which game this is: the name, the pictures and the Steam link follow. */
export async function identChoose(g: Game, hit: IdentHit) {
  await api.identApply(g.id, hit.title, hit.steam, hit.gog, hit.sgdb)
  await refresh(g.id, hit.title)
  // a cover the person set themselves stays; everything found automatically is found again
  await Promise.all([setG('art:' + g.id, ''), setG('artweb:' + g.id, '')])
  const key = gs('sgdb_key', '')
  if (hit.sgdb && key && !app.offline) {
    try {
      const a = await api.sgdbArtId(key, hit.sgdb)
      const keep = Object.fromEntries(Object.entries(a).filter(([, v]) => v)) as NonNullable<Game['img']>
      if (Object.keys(keep).length) await setG('art:' + g.id, JSON.stringify(keep))
    } catch { /* the usual lookup below finds them by name */ }
  }
  await refresh(g.id, hit.title)
  await enrichArt().catch(() => 0)
  const fresh = byId(g.id)
  if (fresh) { fresh.img = decorate(fresh).img }
}

/** Back to the name the game had before; it is not looked at by itself again. */
export async function identReset(g: Game) {
  const t = await api.identReset(g.id)
  await refresh(g.id, t)
  await Promise.all([setG('art:' + g.id, ''), setG('artweb:' + g.id, '')])
  await enrichArt().catch(() => 0)
}

export type { IdentRec }
