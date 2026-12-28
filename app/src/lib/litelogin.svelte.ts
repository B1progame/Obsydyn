// "Use this account?": Obsydyn Lite on this PC is signed in, this profile is not (app/src-tauri/src/litex.rs
// does the work). Nothing is signed in before the person chooses.
import { native } from './api'
import { call, errorText, refresh } from './online.svelte'
import { askParent } from './parent.svelte'
import { app, openOv, closeOv, toast, pid } from './state.svelte'
import { tr, tf, raw } from './lang.svelte'

export type Found = { id: string; username: string; name: string; picture: string | null; server: string; matches: 'same' | 'none' | 'other'; later: boolean }

export const lite = $state({
  found: null as Found | null,
  step: 'ask' as 'ask' | 'profile' | 'wait',
  code: '', note: '', busy: false,
  /** the profile the person picked on the sheet and has to sign in to first */
  want: null as number | null,
})

const WORDS: Record<string, string> = {
  litegone: 'Obsydyn Lite cannot be reached. Start it, or sign in with the code or QR code instead.',
  litenobody: 'Nobody is signed in to Obsydyn Lite.',
  literefused: 'Obsydyn Lite did not allow it.',
  liteexpired: 'That took too long. Please try again.',
  literate: 'Too many tries. Wait a few minutes.',
  litechanged: 'The account in Obsydyn Lite has changed. Please try again.',
  liteserver: 'Obsydyn Lite uses another server. Both have to use the same one.',
}
export const liteError = (e: unknown) => {
  const code = String(e)
  if (WORDS[code]) return tr(WORDS[code])
  return code.startsWith('lite') ? tr('That did not work. Sign in with the code or QR code instead.') : errorText(e)
}

const offered = new Set<number>()
const enabled = () => native || (typeof localStorage !== 'undefined' && !!localStorage.getItem('obsydyn.online.mock.lite'))

/** By itself, once per profile and start, when nothing else is on screen. */
export function offerSoon() {
  const who = pid()
  if (who == null || !enabled() || (offered.has(who) && lite.want !== who)) return
  setTimeout(() => {
    if (pid() !== who || app.ov.length || app.running.length || app.intro) return
    offered.add(who)
    void offerLite(false)
  }, 1500)
}

/** `asked`: the person pressed the button, so "not now" from before does not count and errors are said. */
export async function offerLite(asked = true) {
  lite.note = ''; lite.code = ''; lite.busy = false; lite.step = 'ask'
  const wanted = lite.want === pid()
  let found: Found | null = null
  try { found = await call<Found | null>('online_lite_find') } catch (e) { if (asked) lite.note = liteError(e); return }
  if (!found) return
  if (!asked && !wanted && (found.later || found.matches === 'other')) return
  lite.want = null
  lite.found = found
  openOv('litelogin')
}

export function notNow() {
  const f = lite.found
  if (f) void call('online_lite_later', { user: f.id }).catch(() => {})
  closeOv('litelogin')
}

export function another() {
  closeOv('litelogin')
  app.settingsCat = 'accounts'
  openOv('settings')
}

/** The account was chosen: with several profiles, first say whose it is. */
export function chooseAccount() {
  if (app.profiles.filter(p => p.kind.kind !== 'guest').length > 1) lite.step = 'profile'
  else void link()
}

/** Another profile than the signed-in one: the person signs in there first (with its PIN, as always). */
export function chooseFor(id: number) {
  if (id === pid()) { void link(); return }
  lite.want = id
  closeOv('litelogin')
  openOv('who')
}

export async function link() {
  const f = lite.found
  if (!f || lite.busy) return
  lite.note = ''
  if (f.matches === 'other') { lite.note = liteError('liteserver'); return }
  lite.busy = true
  try {
    const v = await call<{ restricted: boolean; parentPin: boolean; profile: number }>('online_state')
    let pin: string | null = ''
    if (v.restricted) {
      if (!v.parentPin) throw 'nopin'
      pin = await askParent('A parent links the account', v.profile)
      if (pin === null) return
    }
    lite.code = await call<string>('online_lite_start', { user: f.id, server: f.server, pin: pin || null })
    lite.step = 'wait'
    await call('online_lite_approve')
    closeOv('litelogin')
    toast(tf('Signed in as {0}', raw(f.name)))
    await refresh()
  } catch (e) {
    lite.note = liteError(e)
    lite.step = 'ask'
  } finally { lite.busy = false }
}

