// The Store's memory: the wishlist and recently viewed games (per profile), the network cache that lets
// the Store open at once and keep working offline, and the wishlist alerts. See docs/design/store.md.
import { api, type FreeGame, type Offer, type Rich, type StoreSection } from './api'
import { app, gs, pv, setG, setP, toast, storeCc, openStoreItem } from './state.svelte'
import type { Card } from './catalog'
import type { Scene } from './types'
import { tr } from './lang.svelte'
import { notice } from './playing.svelte'

// ---------- network cache ----------

const PFX = 'obsydyn.store.v1:'
type Hit<T> = { t: number; d: T }
function readCache<T>(k: string): Hit<T> | null {
  try { const r = localStorage.getItem(PFX + k); return r ? (JSON.parse(r) as Hit<T>) : null } catch { return null }
}
function writeCache(k: string, d: unknown) {
  try { localStorage.setItem(PFX + k, JSON.stringify({ t: Date.now(), d })) } catch {
    // full: drop the oldest half of the Store's entries and try once more
    try {
      const keys = Object.keys(localStorage).filter(x => x.startsWith(PFX))
      keys.map(x => [x, readCache<unknown>(x.slice(PFX.length))?.t ?? 0] as const).sort((a, b) => a[1] - b[1]).slice(0, Math.ceil(keys.length / 2)).forEach(([x]) => localStorage.removeItem(x))
      localStorage.setItem(PFX + k, JSON.stringify({ t: Date.now(), d }))
    } catch {}
  }
}
const MIN = 60_000, HOUR = 3_600_000

/**
 * Cached data first, then fresh. `onData` gets what is stored at once and again when newer data arrived.
 * Resolves true when the data is fresh (or fresh enough), false when the network failed and the old data stays.
 */
export async function swr<T>(key: string, ttl: number, load: () => Promise<T>, onData: (d: T, fresh: boolean) => void): Promise<boolean> {
  const hit = readCache<T>(key)
  if (hit) {
    onData(hit.d, false)
    if (Date.now() - hit.t < ttl) return true
  }
  try {
    const d = await load()
    writeCache(key, d)
    onData(d, true)
    return true
  } catch { return false }
}
const nonEmpty = <T,>(l: T[]) => { if (!l.length) throw new Error('empty'); return l }

export const cc = () => storeCc()
export const loadFeed = (onData: (d: StoreSection[], fresh: boolean) => void) => swr('feed:' + cc(), 20 * MIN, () => api.storeFeed(cc()).then(nonEmpty), onData)
export const loadFree = (onData: (d: FreeGame[], fresh: boolean) => void) => swr('free', 30 * MIN, async () => {
  const [a, b] = await Promise.all([api.freeGames().catch(() => [] as FreeGame[]), api.storeFreeMore().catch(() => [] as FreeGame[])])
  const seen = new Set<string>()
  return nonEmpty([...a, ...b].filter(g => !seen.has(g.id) && seen.add(g.id)))
}, onData)
/** The best deals in the other stores (CheapShark, US dollars). */
export const loadDeals = (onData: (d: Rich[], fresh: boolean) => void) => swr('deals', HOUR, () => api.storeDeals('2,3,7,8,11,13,15,21,23,24,25,26,27,28,29,30,31,32,33,34,35', '', 'Deal Rating', -1, 40).then(nonEmpty), onData)
export const loadGenre = (g: string, onData: (d: Rich[], fresh: boolean) => void) => swr('genre:' + g + cc(), 6 * HOUR, () => api.storeGenre(g, cc()).then(nonEmpty), onData)
export const loadDetails = (appid: string, onData: Parameters<typeof swr<Awaited<ReturnType<typeof api.storeDetails>>>>[3]) => swr('det:' + appid + cc(), 6 * HOUR, () => api.storeDetails(appid, cc()), onData)
export const loadReviews = (appid: string, onData: Parameters<typeof swr<Awaited<ReturnType<typeof api.storeReviews>>>>[3]) => swr('rev:' + appid, 24 * HOUR, () => api.storeReviews(appid), onData)
export const loadCompare = (appid: string, title: string, onData: Parameters<typeof swr<Awaited<ReturnType<typeof api.storeCompare>>>>[3]) => swr('cmp:' + cc() + (appid || norm(title)), 6 * HOUR, () => api.storeCompare(appid, title, cc()), onData)
/** Instant Gaming's price for this title (read from its product page by the app); null when it has no PC key for it. */
export const loadIg = (title: string, onData: (d: Offer | null, fresh: boolean) => void) => swr('ig:' + norm(title), 3 * HOUR, () => api.storeIg(title), onData)
/** Titles on PC Game Pass, as normalised names. */
export const loadGamepass = (onData: (d: Set<string>, fresh: boolean) => void) => swr('gamepass', 3 * 24 * HOUR, () => api.storeGamepass().then(nonEmpty), (d, f) => onData(new Set(d.map(norm)), f))
export const searchCached = (term: string, onData: (d: Rich[], fresh: boolean) => void) => swr('q:' + cc() + ':' + norm(term), 15 * MIN, () => api.storeSearch(term, cc()), onData)
export const searchOthers = (term: string, stores: string, onData: (d: Rich[], fresh: boolean) => void) => swr('qd:' + stores + ':' + norm(term), 30 * MIN, () => api.storeDeals(stores, term, 'Deal Rating', -1, 30), onData)

// ---------- helpers ----------

/** What the search page opens with: a genre chosen on the Discover page, or a word from elsewhere. */
export const find = $state({ genre: '', term: '' })
export const GENRES = ['Action', 'Adventure', 'Casual', 'Early Access', 'Free to Play', 'Indie', 'Massively Multiplayer', 'RPG', 'Racing', 'Simulation', 'Sports', 'Strategy']

export const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')
const SC: Scene[] = ['dunes', 'ocean', 'forest', 'city', 'space', 'aurora']
const PAL: Card['pal'][] = [['#120804', '#5a1d0a', '#fb923c', '#fde68a'], ['#150a05', '#6b3410', '#f59e0b', '#fde68a'], ['#0a0f06', '#35511a', '#a3e635', '#fef9c3'], ['#07101a', '#1e3a5f', '#60a5fa', '#e0f2fe']]
const hash = (s: string) => { let h = 7; for (const c of s) h = (Math.imul(h, 31) + c.charCodeAt(0)) >>> 0; return h }
/** The drawn picture of a game without art, always the same for the same game. */
export const look = (id: string) => { const h = hash(id); return { scene: SC[h % 6], pal: PAL[(h >> 3) % 4], seed: 11 + (h % 90) } }

/** What every card, row and page of the Store needs to know about a game. */
export interface Pick { id: string; title: string; store?: string; sub?: string; img?: string; small?: string; hero?: string; url?: string; price?: string; was?: string; tag?: string; cents?: number; off?: number; when?: string }
export const cardOf = (p: Pick): Card => ({ id: p.id, title: p.title, sub: p.sub ?? p.store ?? '', store: p.store, img: p.img, small: p.small, url: p.url, price: p.price, was: p.was, tag: p.tag, when: p.when, ...look(p.id) })
export const openItem = (p: Pick) => openStoreItem(cardOf(p))
export const steamImg = (id: string) => `https://cdn.cloudflare.steamstatic.com/steam/apps/${id}/header.jpg`

/** The game in the person's library that this store game is, if any. */
export function owned(id: string, title: string) {
  if (id.startsWith('steam:')) return app.games.find(g => g.source === 'steam' && g.native_id === id.slice(6))
  const n = norm(title)
  return n ? app.games.find(g => g.source !== 'app' && norm(g.title) === n) : undefined
}

// ---------- wishlist ----------

export interface Wish {
  id: string; title: string; store: string; img: string; small?: string; url: string
  added: number
  /** last seen price in cents (-1 = not known), its text, and the discount */
  cents: number; price: string; off: number
  /** the highest price ever seen: a game that was paid and is now 0 is free news */
  peak: number
  soon: boolean
  /** when it came out (Unix ms) while on the list, and when it was last checked */
  rel?: number; seen?: number
  /** free right now in a store (Epic, GOG ...) */
  free?: boolean
}

function stub(id: string): Wish {
  const app_ = id.startsWith('steam:') ? id.slice(6) : ''
  const title = gs('wname:' + app_) || app.games.find(g => app_ && g.native_id === app_)?.title || 'Game'
  return { id, title, store: id.startsWith('steam:') ? 'Steam' : '', img: app_ ? steamImg(app_) : '', url: app_ ? 'https://store.steampowered.com/app/' + app_ : '', added: 0, cents: -1, price: '', off: 0, peak: 0, soon: false }
}

let memo = { raw: '\0', leg: '\0', list: [] as Wish[] }
/** The wishlist of the active profile. Reads settings, so templates update when it changes. */
export function wishlist(): Wish[] {
  const raw = pv('wish2', ''), leg = pv('wishlist', '')
  if (memo.raw === raw && memo.leg === leg) return memo.list
  let list: Wish[] = []
  try { list = raw ? (JSON.parse(raw) as Wish[]) : leg.split(',').filter(Boolean).map(stub) } catch {}
  memo = { raw, leg, list }
  return list
}
export const isWished = (id: string) => wishlist().some(w => w.id === id)
export const wishCount = () => wishlist().length

async function saveWish(list: Wish[]) {
  await setP('wish2', JSON.stringify(list))
  // the old list of ids stays in step, so older versions and the settings page still see it
  await setP('wishlist', list.map(w => w.id).join(','))
}

/** Adds the game to the wishlist or takes it off. Returns whether it is on the list now. */
export async function toggleWish(p: Pick): Promise<boolean> {
  const list = wishlist()
  const on = list.some(w => w.id === p.id)
  if (on) { await saveWish(list.filter(w => w.id !== p.id)); toast('Off your wishlist'); return false }
  const soon = p.tag === 'Soon' || p.price === 'Soon'
  const cents = soon || p.cents === undefined || p.price === undefined ? -1 : p.cents
  await saveWish([{ id: p.id, title: p.title, store: p.store ?? '', img: p.img ?? '', small: p.small, url: p.url ?? '', added: Date.now(), cents, price: soon ? '' : p.price ?? '', off: p.off ?? 0, peak: Math.max(0, cents), soon, seen: Date.now() }, ...list])
  toast('On your wishlist')
  return true
}

export type Badge = { kind: 'free' | 'sale' | 'new' | 'soon'; text: string }
/** What is new about a wishlisted game: free, just out, on sale, or still to come. */
export function badgeOf(w: Wish): Badge | null {
  if (w.free || (w.peak > 0 && w.cents === 0 && !w.soon)) return { kind: 'free', text: 'Free' }
  if (w.rel && Date.now() - w.rel < 14 * 86400000) return { kind: 'new', text: 'Out now' }
  if (w.off > 0 && w.cents > 0) return { kind: 'sale', text: '-' + w.off + '%' }
  if (w.soon) return { kind: 'soon', text: 'Soon' }
  return null
}
/** How many wishlisted games have good news (free, out, on sale). */
export const wishNews = () => wishlist().filter(w => { const b = badgeOf(w); return b && b.kind !== 'soon' }).length

// ---------- recently viewed ----------

export function recent(): Pick[] {
  try { return JSON.parse(pv('store_recent', '[]')) as Pick[] } catch { return [] }
}
export function viewed(p: Pick) {
  const slim: Pick = { id: p.id, title: p.title, store: p.store, img: p.img, small: p.small, url: p.url, price: p.price, was: p.was, tag: p.tag, cents: p.cents, off: p.off }
  const l = [slim, ...recent().filter(x => x.id !== p.id)].slice(0, 20)
  setP('store_recent', JSON.stringify(l))
}
export const clearRecent = () => setP('store_recent', '[]')

// ---------- alerts ----------

const say = (title: string, desc: string) => { toast(tr(title) + (desc ? '. ' + tr(desc) : ''), 9000); if (app.running.length) notice(title, desc) }
export type WishEvent = { w: Wish; kind: 'cheaper' | 'free' | 'released' }

/** The text of one alert, for the toast. */
export function eventText(e: WishEvent): [string, string] {
  if (e.kind === 'free') return [`${e.w.title} is free now`, e.w.store ? 'On ' + e.w.store : '']
  if (e.kind === 'released') return [`${e.w.title} is out now`, e.w.price ? 'Price: ' + e.w.price : '']
  return [`${e.w.title} is cheaper: ${e.w.price}`, e.w.off ? e.w.off + '% off' : 'Lower than before']
}

let busy = false
/**
 * Looks at the wishlist once: new prices, new releases, games free in other stores. Remembers what it saw, so
 * the next look only reports what changed since. Returns what changed.
 */
export async function refreshWishlist(free: FreeGame[] = []): Promise<WishEvent[]> {
  const list = wishlist()
  if (!list.length || busy) return []
  busy = true
  const events: WishEvent[] = []
  try {
    const steam = list.filter(w => w.id.startsWith('steam:'))
    const now = steam.length ? await api.storeWishCheck(steam.map(w => ({ id: w.id, cents: w.cents, soon: w.soon })), cc()).catch(() => []) : []
    const next = list.map(w => {
      let n = { ...w, seen: Date.now() }
      const r = now.find(x => x.id === w.id)
      if (r) {
        n = { ...n, cents: r.cents, off: r.off, soon: r.soon, price: r.cents === 0 ? tr('Free') : r.soon ? '' : r.text || w.price, peak: Math.max(w.peak, r.cents, r.was) }
        if (r.alert === 'released') n.rel = Date.now()
        if (r.alert) events.push({ w: n, kind: r.alert })
      }
      // free right now in another store: a free game with the same name
      const f = free.find(g => g.when !== 'soon' && norm(g.title) === norm(w.title))
      if (f && !n.free) { n.free = true; if (!(r && r.alert === 'free')) events.push({ w: n, kind: 'free' }) }
      else if (!f && n.free && !(r && r.cents === 0)) n.free = false
      return n
    })
    await saveWish(next)
  } finally { busy = false }
  return events
}

/** At startup, at most every 6 hours: look at the wishlist and say what got cheaper, free or released. */
export async function wishAlerts() {
  if (gs('wish_alert', 'true') !== 'true' || !wishlist().length) return
  if (Date.now() - parseInt(gs('store_wish_at', '0')) < 6 * HOUR) return
  await setG('store_wish_at', String(Date.now()))
  let free: FreeGame[] = []
  await loadFree(d => (free = d))
  const ev = await refreshWishlist(free)
  if (!ev.length) return
  if (ev.length === 1) say(...eventText(ev[0]))
  else say(`${ev.length} games on your wishlist have news`, ev.map(e => e.w.title).slice(0, 3).join(', '))
}
