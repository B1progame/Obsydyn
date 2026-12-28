// The optional online account in the interface (app/src-tauri/src/onlinex.rs does the work): its state, the
// linking code, chats and the calm "new message" note. Nothing here contacts a server by itself.
import { native } from './api'
import { onlineMock } from './onlinemock'
import { askParent } from './parent.svelte'
import { toast, hasOv, openOv, profile } from './state.svelte'
import { tr, tf, raw } from './lang.svelte'
import { take } from './chat/rules'
import { dndActive } from './dnd.svelte'
import type { StickerId } from './chat/web/stickers/ids'
import type { Fx } from './chat/web/effects/model'
import type { MediaItem } from './chat/web/media/types'

export type Person = { id: string; username: string; name: string; online: boolean; unread: number; blocked?: boolean; muted?: number | null }
export type View = {
  available: boolean; linked: boolean; restricted: boolean; approved: boolean; chat: boolean; parentPin: boolean
  account: string; connected: boolean; latencyMs: number | null; shortCheck: string; profile: number
  me: Person | null; friends: Person[]; incoming: Person[]; outgoing: Person[]; unread: number
  groups?: Group[]
  /** the website's address */
  web?: string
  pcShow?: boolean; pcStart?: boolean; trophies?: boolean
}
export type Trophies = { earned: number; total: number; games: number; showcase: { name: string; game: string }[]; latest: { name: string; game: string; at: number }[] }
export type Group = { id: string; name: string; owner?: string; members: { id: string; username: string; name: string }[]; unread: number; muted?: number | null }
export type Message = {
  id: string; conv: string; from?: string; mine: boolean; at: number; text: string | null
  // what the website sends next to the text (checked in Rust; see chat/)
  sticker?: StickerId; pg?: import('./chat/playgame').PlayGame; fx?: Fx; media?: MediaItem[]; del?: { id: string; at: number }; re?: { id: string; r: string }; dev?: string
  rx?: Record<string, string>; gone?: boolean
  /** one's own only */
  status?: 'sent' | 'delivered'
}
export type Offer = { userCode: string; shortCheck: string; verifyUrl: string; qr: string; expiresIn: number; interval: number }

export const on = $state({
  v: null as View | null,
  /** the linking code on screen, and how it ended */
  offer: null as Offer | null, left: 0, result: '' as '' | 'declined' | 'expired', busy: false, error: '',
  /** the friends page: the open chat and what was loaded of it */
  chat: '', messages: [] as Message[], loading: false, safety: '',
  /** what the friend of the open chat shares, if anything */
  friendTrophies: null as Trophies | null,
})

export async function call<T>(cmd: string, args: Record<string, unknown> = {}): Promise<T> {
  if (!native) return onlineMock(cmd, args) as T
  const { invoke } = await import('@tauri-apps/api/core')
  try { return await invoke<T>(cmd, args) } catch (e) {
    // a compared safety number has changed: the person decides before the message is sealed (chat/trust.svelte.ts)
    if (String(e) !== 'held' || (cmd !== 'chat_send' && cmd !== 'online_send')) throw e
    if (!await (await import('./chat/trust.svelte')).askHeld(String(args.user))) throw e
    return call<T>(cmd, args)
  }
}

/** What an error code of onlinex.rs means, in words. */
export function errorText(e: unknown): string {
  const code = String(e)
  const known: Record<string, string> = {
    unavailable: 'Online is not available yet.',
    store: 'This PC has no secure place to keep the sign-in, so the account is not linked.',
    nopin: 'A parent needs a PIN first. Set one in Settings, Profiles.',
    locked: 'Locked right now, talk to your parents',
    calls_locked: 'Calls and parties are locked right now.',
    friends_locked: 'New friends are locked right now.',
    groups_locked: 'Groups are locked right now.',
    adult: 'Only a child profile can be managed.',
    managed: 'This account is managed already. The owner of the server can remove that.',
    owner_account: 'The account of the server owner cannot be managed.',
    not_managed: 'This account is not managed any more.',
    parent: 'That needs the PIN of a parent.',
    notlinked: 'This profile has no account linked.',
    network: 'The server cannot be reached. Check the internet connection and try again.',
    waiting: 'The account is still waiting for approval.',
    blocked: 'This account is blocked.',
    signedout: 'This PC is no longer signed in. Link the account again.',
    rate: 'Too many tries. Wait a little and try again.',
    held: 'Not sent.',
    daily_limit: 'This account has reached its daily limit. It works again tomorrow.',
    notfriend: 'You are no longer friends.',
    chatoff: 'Chat is turned off for this profile.',
    full: 'There is no room left for more photos and videos. Clear them first.',
    message: 'This message is too long to send.',
    blocked_by_you: 'You blocked this person.',
    user_not_found: 'There is no account with this name.',
    already_friends: 'You are friends already.',
    friend_limit: 'The friend list is full.',
    child: 'A child profile cannot do that here.',
    not_friends: 'You are no longer friends.',
    bad_name: 'That name does not work.',
    plan_limit: 'There are too many game nights already.',
    devices_changed: 'A device list has just changed. Try again.',
    cannot_friend_self: 'That is your own name.',
  }
  return tr(known[code] ?? 'That did not work. Try again in a moment.')
}

export async function refresh() {
  try { on.v = await call<View>('online_state') } catch { on.v = null }
  // back online: the note about the unreachable server no longer applies
  if (on.v?.connected && on.error === errorText('network')) on.error = ''
}

let listening = false
/** Called at start and whenever another profile signs in: connects only when that profile is linked. */
export async function startOnline() {
  cancelLink()
  on.chat = ''; on.messages = []; on.safety = ''; on.error = ''; on.result = ''
  if (native && !listening) {
    listening = true
    const { listen } = await import('@tauri-apps/api/event')
    await listen('online', () => refresh())
    await (await import('./chat/social.svelte')).listenSocial(listen)
    await listen<{ profile: number; name: string; message: Message; quiet?: boolean }>('online-message', e => arrived(e.payload))
    await listen<{ title: string }>('online-started', e => toast(tf('Started from the website: {0}', e.payload.title), 6000))
    await listen<{ title: string }>('online-start-refused', e => toast(tf('The website asked to start {0}, but it could not be started.', e.payload.title), 6000))
    setInterval(publishTrophies, 10 * 60_000)
    setInterval(publishWrapped, 10 * 60_000)
  }
  try { await call('online_connect') } catch {}
  await refresh()
  if (native && on.v?.linked) { void engine().then(c => c.startChat(on.v!.profile)); void import('./chat/calls.svelte').then(c => c.startCalls()); void import('./chat/transfer.svelte').then(c => c.startTransfer()) }
  setTimeout(publishTrophies, 15_000)
  setTimeout(publishWrapped, 30_000)
}

// ---- My PC and achievements for friends: both off until switched on ----
export async function setSharing(show: boolean, start: boolean, trophies: boolean) {
  const v = on.v
  const more = (show && !v?.pcShow) || (start && !v?.pcStart) || (trophies && !v?.trophies)
  const pin = more ? await parentPin('A parent allows sharing online') : ''
  if (pin === null) return
  await run(() => call('online_sharing_set', { show, start, trophies, pin: pin || null }))
  if (trophies) await publishTrophies()
  if (show) await publishWrapped()
}

/** Names only: counts, the pinned ones and the latest ones. Rust checks the switch again before sending. */
export async function publishTrophies() {
  if (!on.v?.trophies) return
  try {
    const m = await import('./trophies.svelte')
    await m.loadTrophies()
    const list = m.tro.list
    if (!list) return
    const entry = (x: ReturnType<typeof m.showcase>[number]) => ({ name: x.t.name, game: m.titleOf(x.g), at: (x.t.earned ?? 0) < 1e12 ? (x.t.earned ?? 0) * 1000 : x.t.earned })
    const all = list.flatMap(g => g.list)
    await call('online_trophies_publish', { data: {
      earned: all.filter(t => t.earned !== null).length, total: all.length, games: list.filter(g => g.list.some(t => t.earned !== null)).length,
      showcase: m.showcase().slice(0, 6).map(entry), latest: m.recentTrophies(6).map(entry),
      // every earned one, for choosing favourites on the website; only this person's devices can open it
      list: list.flatMap(g => g.list.filter(t => t.earned !== null).map(t => entry({ g, t } as Parameters<typeof entry>[0]))).sort((a, b) => (b.at ?? 0) - (a.at ?? 0)).slice(0, 400),
    } })
  } catch { /* tried again later */ }
}

/** The Wrapped for the person's own devices; works out nothing unless "My PC" is shared (wrapshare.svelte.ts). */
async function publishWrapped() {
  if (!on.v?.pcShow) return
  try { await (await import('./wrapshare.svelte')).publishWrapped() } catch { /* tried again later */ }
}

// ---- mute and block ----
export async function mute(conv: string, hours: 0 | 1 | 8 | null) { await run(() => call('online_mute', { conv, hours })) }
export async function block(user: string, value: boolean) { await run(() => call('online_block', { user, on: value })) }

/** the parts for files are only loaded when the chat is used */
const engine = () => import('./chat/engine.svelte')
function add(m: Message) {
  const gone = take(on.messages, m)
  if (gone.length) void engine().then(c => c.dropMedia(gone.map(i => i.id)))
}
/** a message that was just sent from here (sticker, media, reaction, delete) */
export function arrivedHere(m: Message) { if (on.chat === m.conv) { add(m); markRead() } }

function arrived(p: { profile: number; name: string; message: Message; quiet?: boolean }) {
  if (p.profile !== profile()?.id) return
  const open = hasOv('friends') && on.chat === p.message.conv
  if (on.chat === p.message.conv) add(p.message)
  if (p.message.del || p.message.media) void engine().then(c => c.live(p.message))
  // a reaction or a taking back is no news
  if (p.message.del || p.message.re) return
  if (open) markRead()
  // only inside Obsydyn, and without the words of the message
  else if (!p.message.mine && !p.quiet && !dndActive()) toast(tf('New message from {0}', raw(p.name)), 4200)
}

// ---- linking ----
let timer: ReturnType<typeof setInterval> | undefined
let asked = 0

export async function startLink() {
  on.error = ''; on.result = ''
  let pin: string | null = ''
  if (on.v?.restricted) {
    if (!on.v.parentPin) { on.error = errorText('nopin'); return }
    pin = await askParent('A parent links the account', on.v.profile)
    if (pin === null) return
  }
  on.busy = true
  try {
    on.offer = await call<Offer>('online_link_start', { pin: pin || null })
    on.left = on.offer.expiresIn; asked = 0
    clearInterval(timer)
    timer = setInterval(tick, 1000)
  } catch (e) { on.error = errorText(e) }
  on.busy = false
}

let polling = false
async function tick() {
  if (!on.offer) { clearInterval(timer); return }
  on.left = Math.max(0, on.left - 1)
  if (++asked < on.offer.interval || polling) return
  asked = 0; polling = true
  try {
    const s = await call<string>('online_link_poll')
    if (s !== 'pending') {
      clearInterval(timer); on.offer = null
      if (s === 'declined' || s === 'expired') on.result = s
      if (s === 'linked') toast('Account linked')
      await refresh()
    }
    on.error = ''
  } catch (e) { on.error = errorText(e) }
  polling = false
}

export function cancelLink() {
  clearInterval(timer)
  if (on.offer) call('online_link_cancel').catch(() => {})
  on.offer = null
}

export async function unlink() {
  on.busy = true; on.error = ''
  try {
    await Promise.race([(await import('./chat/engine.svelte')).flushDelete(), new Promise(ok => setTimeout(ok, 4000))])
    await (await import('./chat/calls.svelte')).endCallsNow()
    const r = await call<string>('online_unlink')
    if (r === 'local') on.error = tr('Unlinked here. The server could not be reached: remove this PC on the website too.')
    on.chat = ''; on.messages = []
  } catch (e) { on.error = errorText(e) }
  await refresh()
  on.busy = false
}

/** A parent's PIN for a child or guest profile; '' for everybody else, null when cancelled. */
async function parentPin(title: string): Promise<string | null> {
  if (!on.v?.restricted) return ''
  if (!on.v.parentPin) { on.error = errorText('nopin'); return null }
  return askParent(title, on.v.profile)
}

async function run(f: () => Promise<unknown>) {
  on.error = ''
  try { await f() } catch (e) { on.error = errorText(e) }
  await refresh()
}

export async function approveLink() {
  const pin = await parentPin('A parent allows online')
  if (pin) await run(() => call('online_approve', { pin }))
}
export async function allowChat(allow: boolean) {
  const pin = await parentPin(allow ? 'A parent turns chat on' : 'A parent turns chat off')
  if (pin === null) return
  await run(() => call('online_chat_allow', { on: allow, pin: pin || null }))
  if (!allow) { on.chat = ''; on.messages = [] }
}
export async function request(username: string) {
  const name = username.trim()
  if (!name) return
  const pin = await parentPin('A parent allows the friend request')
  if (pin === null) return
  await run(async () => toast(await call<string>('online_request', { username: name, pin: pin || null }) === 'accepted' ? 'You are friends now' : 'Friend request sent'))
}
export async function respond(user: string, accept: boolean) {
  const pin = accept ? await parentPin('A parent allows the friend') : ''
  if (pin === null) return
  await run(() => call('online_respond', { user, accept, pin: pin || null }))
}
export async function removeFriend(user: string) {
  await run(() => call('online_remove', { user }))
  if (on.chat === user) { on.chat = ''; on.messages = [] }
}
// ---- the server address (typed by the person; none is built in) ----
export const serverErrors: Record<string, string> = {
  address: 'That is not a usable address. It has to start with https:// (http:// only for localhost).',
  network: 'Nothing answered at that address.',
  notobsydyn: 'That address is not an Obsydyn Online site.',
  appold: 'That site needs a newer Obsydyn. Update the app.',
  serverold: 'That site is too old for this Obsydyn. It has to be updated.',
}
export const serverGet = () => call<{ url: string; name: string; restricted: boolean }>('online_server_get')
export const serverCheck = (address: string) => call<{ url: string; name: string }>('online_server_check', { address })
/** Saves or removes ('') the server; false when cancelled or refused (on.error says why). */
export async function serverSet(address: string): Promise<boolean> {
  const pin = await parentPin('A parent changes the server')
  if (pin === null) return false
  on.error = ''
  let ok = true
  try { await call('online_server_set', { address, pin: pin || null }) } catch (e) { ok = false; on.error = serverErrors[String(e)] ? tr(serverErrors[String(e)]) : errorText(e) }
  await refresh()
  return ok
}

export const reload = () => run(() => call('online_refresh'))
export const openWeb = (page: 'call' | 'groups' | 'home', user?: string) => run(() => call('online_open', { page, user: user ?? null }))

// ---- chat ----
export function openFriends(chat = '') {
  openOv('friends')
  if (chat) openChat(chat)
}
export async function openChat(user: string) {
  on.chat = user; on.messages = []; on.safety = ''; on.error = ''; on.friendTrophies = null
  if (on.v?.friends.some(f => f.id === user && !f.blocked)) call<Trophies | null>('online_friend_trophies', { user }).then(t => { if (on.chat === user) on.friendTrophies = t }, () => {})
  if (!on.v?.chat) return
  on.loading = true
  try {
    const list = await call<Message[]>('online_history', { user, before: null })
    if (on.chat === user) { for (const m of list) add(m); markRead() }
  } catch (e) { on.error = errorText(e) }
  on.loading = false
}
function markRead() {
  const last = on.messages[on.messages.length - 1]
  if (on.chat && last) call('online_read', { user: on.chat, upto: last.at }).then(refresh, () => {})
}
export async function send(text: string): Promise<boolean> {
  const user = on.chat, t = text.trim()
  if (!user || !t) return false
  on.error = ''
  try {
    const m = await call<Message>('online_send', { user, text: t })
    if (on.chat === user) { add(m); markRead() }
    return true
  } catch (e) { on.error = errorText(e); return false }
}
export async function safety() {
  if (on.safety) { on.safety = ''; return }
  try { on.safety = await call<string>('online_safety', { user: on.chat }) } catch (e) { on.error = errorText(e) }
}
