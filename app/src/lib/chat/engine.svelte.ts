// The chat's workings beyond text (the website's media.svelte.ts, on the app's terms): one transfer engine for
// the whole app, files kept encrypted in the profile's data folder (Rust, chatx.rs), sending, reactions and
// the delete that can still be undone. Signals are sealed and opened in Rust; no key of this PC is here.
import { native } from '../api'
import { on, call, errorText, arrivedHere } from '../online.svelte'
import { toast, app } from '../state.svelte'
import { later } from './guard'
import { tr, tf } from '../lang.svelte'
import { seal, unseal } from './web/media/files'
import { createMediaStore, memoryBackend, type Backend } from './web/media/store'
import { createTransfers, type Peer, type Progress, type Signal } from './web/media/transfer'
import { bytesOf, previewSide, type MediaItem } from './web/media/types'
import { wire, fallbackText, type Extras, type Reaction } from './web/media/payload'
import { STICKERS, type StickerId } from './web/stickers/ids'
import type { PlayGame } from './playgame'
import type { Prepared } from './web/media/prepare'
import type { Message } from '../online.svelte'
import { take } from './rules'
import { needsEngine, remote, send, transferEvents } from './remote.svelte'

/** WebKitGTK (Linux) may come without direct connections: files then stay on the website. */
export const directWorks = () => remote.on || typeof RTCPeerConnection === 'function' && typeof RTCPeerConnection.prototype.createDataChannel === 'function'

async function invoke<T>(cmd: string, args?: unknown, options?: { headers: Record<string, string> }): Promise<T> {
  const core = await import('@tauri-apps/api/core')
  return core.invoke<T>(cmd, args as Record<string, unknown>, options)
}

const disk: Backend = {
  async get(key) {
    const bytes = await invoke<ArrayBuffer>('chat_store_get', { key })
    if (!bytes.byteLength) return undefined
    return key.startsWith('f:') ? JSON.parse(new TextDecoder().decode(bytes)) : bytes
  },
  async put(key, value) {
    const bytes = value instanceof ArrayBuffer ? new Uint8Array(value) : new TextEncoder().encode(JSON.stringify(value))
    await invoke('chat_store_put', bytes, { headers: { key } })
  },
  del: key => invoke('chat_store_del', { key }),
  keys: prefix => invoke('chat_store_keys', { prefix }),
  clear: () => invoke('chat_store_clear'),
}
export const mediaStore = createMediaStore(native ? disk : memoryBackend())

export const chat = $state({
  states: {} as Record<string, Progress | undefined>,
  urls: {} as Record<string, string | undefined>,
  /** own files: the devices that have not fetched them yet */
  pending: {} as Record<string, string[] | undefined>,
  /** the delete that can still be undone */
  deleting: null as { conv: string; id: string; all: boolean } | null,
})

type Peers = { me: Peer; others: Peer[] }
let me: Peer | null = null
const peers = new Map<string, Peer[]>()
let locked = false
async function loadPeers(conv: string): Promise<Peer[]> {
  if (!native) return []
  try {
    const p = await call<Peers>('chat_peers', { conv })
    me = p.me; locked = false; peers.set(conv, p.others)
  } catch (e) { locked = String(e) === 'locked' || String(e) === 'chatoff'; peers.delete(conv) }
  return peers.get(conv) ?? []
}

function allowed(conv: string, user: string): boolean {
  const v = on.v
  if (!v?.chat || v.friends.some(f => f.id === user && f.blocked)) return false
  const g = v.groups?.find(x => x.id === conv)
  return g ? g.members.some(m => m.id === user) : conv === user && v.friends.some(f => f.id === user)
}

let ice: RTCIceServer[] = []
let asked = 0
async function addresses() {
  if (!native || Date.now() - asked < 3600_000) return
  asked = Date.now()
  // no relay is ever asked for: files only go the direct way
  try { const urls = await call<string[]>('chat_stun'); ice = urls.length ? [{ urls }] : [] } catch { asked = 0 }
}

const own = createTransfers({
  me: () => me,
  store: mediaStore,
  allowed,
  locked: () => locked || !on.v?.chat,
  ice: () => ice,
  async send(to, conv, signal) {
    if (!native) return false
    await addresses()
    return call<boolean>('chat_signal', { conv, device: to, signal })
  },
  changed(id, p) {
    chat.states[id] = p
    if (p.phase === 'done') void showKnown(id)
  },
  delivered(id, peer) { chat.pending[id] = (chat.pending[id] ?? []).filter(d => d !== peer.device) },
})

// Linux: the same transfers, inside the call engine, on the same stored files
transferEvents.progress = (id, p) => {
  chat.states[id] = p
  if (p.phase === 'done') void showKnown(id)
}
transferEvents.delivered = (id, device) => { chat.pending[id] = (chat.pending[id] ?? []).filter(d => d !== device) }
const tell = async (fn: string, more: Record<string, unknown> = {}) => { await send('transfer', $state.snapshot({ fn, ...more })) }
const there: Pick<typeof own, 'want' | 'signal' | 'pause' | 'drop' | 'stop' | 'retry' | 'announce'> = {
  want: (item, conv, sources, by = 'auto') => tell('want', { item, conv, sources, by }),
  signal: (from, conv, signal) => tell('signal', { from, conv, signal }),
  pause: id => void tell('pause', { id }),
  drop: async id => { if (remote.running) await tell('drop', { id }); else await mediaStore.remove(id) },
  stop: () => { if (remote.running) void tell('stop') },
  retry: () => {},
  // the engine is only started for this when a file of mine is still waiting for somebody
  announce: async () => {
    const convs = [...new Set((await mediaStore.all()).filter(r => r.dir === 'out' && r.pending?.length).map(r => r.conv))]
    if (convs.length) await tell('retry', { convs })
  },
}
const transfers = new Proxy(own, { get: (_, k: keyof typeof there) => (remote.on ? there[k] : own[k]) })

// ---- showing ----
/** the items the open chat has asked for: only those are decrypted into memory */
const wanted = new Map<string, MediaItem>()
const making = new Set<string>()
async function showKnown(id: string) {
  const item = wanted.get(id)
  if (!item || chat.urls[id] || making.has(id)) return
  making.add(id)
  try {
    const blob = await unseal(mediaStore, item)
    if (wanted.has(id)) chat.urls[id] = URL.createObjectURL(blob)
  } catch (e) {
    // only a damaged copy goes; a store that did not answer just now keeps it
    const err = e as Error
    if (err.name === 'OperationError' || err.message === 'incomplete' || err.message === 'wrong_hash') await mediaStore.remove(id).catch(() => {})
    chat.states[id] = undefined
  } finally { making.delete(id) }
}

/** whom to ask, the sending device first, then that person's other devices and my own */
function sources(m: Message): Peer[] {
  const all = peers.get(m.conv) ?? []
  const rank = (p: Peer) => (p.device === m.dev ? 0 : p.user === m.from ? 1 : p.user === me?.user ? 2 : 9)
  return all.filter(p => rank(p) < 9).sort((a, b) => rank(a) - rank(b)).slice(0, 6)
}

/** which files a message brought, so that a delete for everyone removes them even from a closed chat */
const brought = new Map<string, string[]>()

async function fetchItem(m: Message, item: MediaItem, by: 'auto' | 'user') {
  const rec = await mediaStore.get(item.id)
  if (rec?.done) {
    chat.states[item.id] = { phase: 'done', got: item.size, size: item.size }
    if (rec.pending) chat.pending[item.id] = rec.pending
    return showKnown(item.id)
  }
  // videos are always asked for by hand, as on the website
  if (!native || !directWorks() || (by === 'auto' && item.kind === 'video')) return
  if (!peers.has(m.conv)) await loadPeers(m.conv)
  await addresses()
  await transfers.want(item, m.conv, sources(m), by)
}

/** what the open chat renders: files that are here get an address, missing photos are asked for */
export function show(msgs: Message[]) {
  for (const m of msgs) {
    if (m.media) brought.set(m.id, m.media.map(i => i.id))
    for (const item of m.media ?? []) {
      if (wanted.has(item.id)) continue
      wanted.set(item.id, item)
      void fetchItem(m, item, 'auto').catch(() => {})
    }
  }
}
/** the chat was left: the decrypted copies in memory go */
export function hideAll() {
  wanted.clear()
  for (const [id, url] of Object.entries(chat.urls)) if (url) { URL.revokeObjectURL(url); delete chat.urls[id] }
}
export const load = (m: Message, item: MediaItem) => { wanted.set(item.id, item); void fetchItem(m, item, 'user').catch(() => {}) }
export const pause = (item: MediaItem) => transfers.pause(item.id)
export const blobOf = (item: MediaItem) => unseal(mediaStore, item)

export async function dropMedia(ids: string[]) {
  for (const id of ids) {
    wanted.delete(id)
    if (chat.urls[id]) { URL.revokeObjectURL(chat.urls[id]!); delete chat.urls[id] }
    delete chat.states[id]; delete chat.pending[id]
    await transfers.drop(id).catch(() => {})
  }
}

export async function clearMedia() {
  transfers.stop(); hideAll()
  chat.states = {}; chat.pending = {}
  await mediaStore.wipe()
}

/** A live message of any chat (also while another page is open). */
export function live(m: Message) {
  if (m.del) { void dropMedia(brought.get(m.del.id) ?? []); return }
  if (!m.media) return
  brought.set(m.id, m.media.map(i => i.id))
  if (!m.mine) for (const item of m.media) void fetchItem(m, item, 'auto').catch(() => {})
}

// ---- sending ----
const isGroup = (conv: string) => !!on.v?.groups?.some(g => g.id === conv)

/** `words` is the message's text, or what an older app shows when there is none. */
async function post(conv: string, words: string, extras: Extras, pg?: PlayGame): Promise<Message> {
  const payload = { ...wire(words, extras, {}), ...(pg ? { pg } : {}) }
  const m = await call<Message>('chat_send', { user: conv, payload })
  arrivedHere(m)
  return m
}
const attempt = async (f: () => Promise<unknown>) => {
  on.error = ''
  try { await f(); return true } catch (e) { on.error = errorText(e); return false }
}

export const sendSticker = (conv: string, id: StickerId) => attempt(() => post(conv, STICKERS[id][1], { sticker: id, nc: true }))
export const sendGame = (conv: string, pg: PlayGame) => attempt(() => post(conv, tf('{0}. Playing too?', pg.n), { nc: true }, pg))
export const sendWithEffects = (conv: string, text: string, fx: Extras['fx']) => attempt(() => post(conv, text, { fx }))

export async function react(m: Message, r: Reaction) {
  const mine = me?.user ?? on.v?.me?.id ?? ''
  const next = m.rx?.[mine] === r ? '' : r
  return attempt(() => post(m.conv, next ? `Reaction: ${next}` : 'Reaction removed', { re: { id: m.id, r: next } }))
}

export async function sendMedia(conv: string, list: Prepared[], caption: string): Promise<boolean> {
  return attempt(async () => {
    const others = await loadPeers(conv)
    if (!me && native) throw locked ? 'locked' : 'server'
    const mine = me ?? { user: on.v?.me?.id ?? 'me', device: 'this' }
    const pending = others.filter(p => p.user !== mine.user).map(p => p.device)
    const side = previewSide(list.length, bytesOf(JSON.stringify(caption)))
    const items: MediaItem[] = []
    try {
      for (const p of list) {
        const sealed = await seal(mediaStore, p.file)
        await mediaStore.put({ id: sealed.id, owner: mine.user, conv, dir: 'out', size: sealed.size, have: Number.MAX_SAFE_INTEGER, done: true, at: Date.now(), pending })
        const preview = p.preview(side)
        const item: MediaItem = { ...sealed, kind: p.kind, mime: p.mime, w: p.w, h: p.h, ...(p.dur !== undefined ? { dur: Math.round(p.dur) } : {}), ...(preview ? { preview } : {}) }
        items.push(item)
        chat.pending[item.id] = pending
        chat.states[item.id] = { phase: 'done', got: item.size, size: item.size }
        wanted.set(item.id, item)
        chat.urls[item.id] = URL.createObjectURL(p.file)
      }
      await post(conv, caption || fallbackText(items, { photo: 'Photo', video: 'Video', gif: 'GIF', photos: 'photos' }), { media: items, ...(caption ? {} : { nc: true }) })
    } catch (e) {
      await dropMedia(items.map(i => i.id))
      throw String(e).includes('full') ? 'full' : e
    }
  })
}

// ---- delete, with a few seconds to think again ----
const waiting = later(() => app.profiles[app.prof]?.id, 5000)
/** A waiting delete is done now: awaited before the profile changes or is unlinked. */
export const flushDelete = () => waiting.flush()
export function deleteSoon(m: Message, all: boolean) {
  const conv = m.conv, id = m.id, at = m.at, files = m.media?.map(i => i.id) ?? []
  waiting.soon(async mine => {
    try {
      // the others are told first (sealed), then every copy of the message leaves the server
      if (all && mine()) await post(conv, 'Message deleted', { del: { id, at } })
      if (mine()) {
        await call('chat_delete', { id, all })
        if (!all && on.chat === conv) on.messages = on.messages.filter(x => x.id !== id)
        await dropMedia(files)
      }
    } catch (e) { toast(errorText(e) || tr('That did not work. Try again in a moment.')) }
    if (chat.deleting?.id === id) chat.deleting = null
  })
  chat.deleting = { conv, id, all }
}
export function undoDelete() {
  waiting.undo()
  chat.deleting = null
}

// ---- the app's events ----
let listening = false
let tidied = ''
let announced = 0
async function back() {
  if (!native || !on.v?.chat || !directWorks() || Date.now() - announced < 20_000) return
  announced = Date.now()
  await addresses()
  // my own files that somebody still lacks: their chats are asked who is there
  const mine = (await mediaStore.all()).filter(r => r.dir === 'out' && r.pending?.length)
  for (const conv of new Set(mine.map(r => r.conv))) await loadPeers(conv)
  transfers.retry()
  await transfers.announce()
}

export async function startChat(profile: number) {
  if (!native) return
  await needsEngine()
  if (!listening) {
    listening = true
    const { listen } = await import('@tauri-apps/api/event')
    await listen<{ profile: number; from: string; device: string; conv: string; signal: Signal }>('online-p2p', async ({ payload: p }) => {
      if (p.profile !== on.v?.profile || !directWorks()) return
      await loadPeers(p.conv)
      await addresses()
      await transfers.signal({ user: p.from, device: p.device }, p.conv, p.signal).catch(() => {})
    })
    await listen('online', () => void back().catch(() => {}))
  }
  transfers.stop(); hideAll(); peers.clear(); me = null; announced = 0
  chat.states = {}; chat.pending = {}
  const v = on.v
  if (!v?.linked || !v.chat || !v.me || tidied === `${profile}:${v.me.id}`) return
  tidied = `${profile}:${v.me.id}`
  await mediaStore.tidy(v.me.id, 30).catch(() => {})
}

export const isGroupChat = isGroup
export const myId = () => me?.user ?? on.v?.me?.id ?? ''
