// Calls and voice parties in the app. The logic is the website's own (web/call/, copied verbatim); this file
// connects it: pushes from Rust, friends and devices, the family rules, the chosen microphone and loudspeaker,
// and the push-to-talk key. The microphone opens only when the person presses a call or party button, and it is
// closed when the call ends, the profile changes or calls get locked. Quitting takes the page and with it the mic.
import { untrack } from 'svelte'
import { native } from '../api'
import { endsCall } from './guard'
import { dndActive } from '../dnd.svelte'
import { raw, tf, tr } from '../lang.svelte'
import { app, hasOv, openOv } from '../state.svelte'
import { on } from '../online.svelte'
import { call } from './web/call/call.svelte'
import { party } from './web/call/party.svelte'
import { noiseOn } from './noise.svelte'
import { voiceChoice } from './voicefxstate.svelte'
import { declineCall, hangup, leaveParty, loadParties, muteParty, toggleMute as muteCall } from './act'
import { greetings, needsEngine, remote, send, stopEngine } from './remote.svelte'
import { app as me, nameOf, onRefresh, push, type Friend } from './web/call/state.svelte'
import { quietBanners } from './web/call/banner.svelte'

/** calls need WebRTC and a microphone API (WebKitGTK on many Linux systems has neither) */
export const callsWork = () => remote.on || (typeof RTCPeerConnection !== 'undefined' && !!navigator.mediaDevices?.getUserMedia)

export const prefs = $state({ mic: stored('mic'), speaker: stored('speaker'), ptt: stored('ptt'), volume: {} as Record<string, number>, overGame: stored('overgame') === '1' })
function stored(k: string) { try { return localStorage.getItem('obsydyn.call.' + k) ?? '' } catch { return '' } }
export function setPref(k: 'mic' | 'speaker' | 'ptt', v: string) {
  prefs[k] = v
  localStorage.setItem('obsydyn.call.' + k, v)
}

export function setOverGame(v: boolean) {
  prefs.overGame = v
  localStorage.setItem('obsydyn.call.overgame', v ? '1' : '0')
}

export const busy = () => call.phase !== 'idle' || !!party.id

async function invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const core = await import('@tauri-apps/api/core')
  return core.invoke<T>(cmd, args)
}

export const mutedFriend = (id: string) => !!on.v?.friends.some(f => f.id === id && f.muted != null)
/** say it only quietly: Do Not Disturb, a muted friend, or a game in front without the player's yes */
export const quietNow = (id: string) => dndActive() || mutedFriend(id) || (!prefs.overGame && app.running.length > 0 && !document.hasFocus())

/** Outside the window: the system's notification (Rust shows it only while Obsydyn is not in front). */
const notify = (title: string, party: boolean) => void invoke('call_notify', { title, button: tr('Answer'), party }).catch(() => {})
const unnotify = () => void invoke('call_unnotify').catch(() => {})

/** Ask Rust who we are and whom we can ring; a lock or switched-off chat ends everything. */
export async function refresh(): Promise<boolean> {
  try {
    const v = await invoke<{ user: NonNullable<typeof me.user>; device: string; friends: (Omit<Friend, 'devices'> & { devices: { id: string }[] })[] }>('call_me')
    me.user = v.user
    me.deviceId = v.device
    me.friends = v.friends.map(f => ({ ...f, devices: f.devices.map(d => ({ id: d.id, pub: d.id })) }))
    return true
  } catch (e) {
    if (!endsCall(String(e))) return !!me.user // busy or unreachable: a running call stays
    await endAll()
    await stopEngine()
    return false
  }
}

export async function endAll() {
  // both started at once: each closes its microphone and camera right away, then says goodbye
  await Promise.all([
    call.phase === 'in' ? declineCall().catch(() => {}) : call.phase !== 'idle' ? hangup().catch(() => {}) : null,
    party.id ? leaveParty().catch(() => {}) : null,
  ])
}

/** Before a profile switch, unlink or quitting: goodbye, but never waiting longer than 1.5 s. A call that is
 *  only ringing is left alone, so it can still be answered on another device. */
export async function endCallsNow() {
  // the engine goes too (a transfer belongs to the profile that is leaving)
  if (!party.id && (call.phase === 'idle' || call.phase === 'in')) return stopEngine()
  const bye = Promise.all([
    call.phase !== 'idle' && call.phase !== 'in' ? hangup().catch(() => {}) : null,
    party.id ? leaveParty().catch(() => {}) : null,
  ])
  await Promise.race([bye, new Promise(r => setTimeout(r, 1500))])
  await stopEngine()
}

let started = false
export async function startCalls() {
  if (!native || started) return
  started = true
  await needsEngine()
  if (!callsWork()) return void (started = false)
  if (remote.on) engineNeeds()
  else chooseMic()
  talkKey()
  onRefresh(async () => { await refresh() })
  const { listen } = await import('@tauri-apps/api/event')
  quietBanners(quietNow)
  await listen('call-goodbye', async () => {
    await endCallsNow()
    await invoke('call_state', { active: false }).catch(() => {})
  })
  await listen<boolean>('call-answer', ({ payload: isParty }) => {
    if (isParty) openOv('talk')
    else call.mini = false
  })
  /** the party invitation a notification is about, and whether the list has shown it yet */
  let invited = $state('')
  let line: Promise<unknown> = Promise.resolve()
  await listen<{ profile: number; push: { type: string; from?: string } }>('online-call', ({ payload }) => {
    if (payload.profile !== on.v?.profile) return
    const m = payload.push
    // one after the other: a description must not be handled before the invite it belongs to
    line = line.then(async () => {
      if (m.type === 'hello' || !me.user || (m.from && !me.friends.some(f => f.id === m.from))) await refresh()
      if (!remote.on) push(m)
      // the engine is only woken by somebody ringing; the party list the page can read by itself
      else if (remote.running || rings(m)) void send('push', { push: m })
      else if (m.type === 'party') await loadParties()
      const invite = (m as { invite?: string }).invite
      if (m.type === 'party' && invite && invite !== party.id && m.from && !quietNow(m.from)) {
        invited = invite
        notify(tf('{0} invites you to a party', raw(nameOf(m.from))), true)
      }
    }).catch(() => {})
  })
  let profile = on.v?.profile
  $effect.root(() => {
    // somebody rings: taken back as soon as it is answered, declined or gone (also answered elsewhere)
    $effect(() => {
      if (call.phase !== 'in') return
      untrack(() => {
        if (!quietNow(call.peerId)) notify(tf(call.video ? '{0} is video calling' : '{0} is calling', raw(nameOf(call.peerId))), false)
      })
      return unnotify
    })
    let listed = false
    $effect(() => {
      if (!invited) return
      const there = party.rooms.some(r => r.id === invited)
      if (party.id === invited || (listed && !there)) { invited = ''; listed = false; unnotify() } else if (there) listed = true
    })
    // Rust asks for a goodbye before the app goes only while there is something to say goodbye to
    $effect(() => {
      const active = !!party.id || (call.phase !== 'idle' && call.phase !== 'in')
      void invoke('call_state', { active }).catch(() => {})
    })
    $effect(() => {
      // another profile, chat switched off, or unlinked: hang up, close the microphone
      const gone = on.v && (on.v.profile !== profile || !on.v.chat || !on.v.linked)
      if (!gone) return
      profile = on.v!.profile
      me.user = null
      void endAll()
    })
    // while something is running, ask now and then whether it is still allowed (parents' lock)
    $effect(() => {
      if (!busy()) return
      const t = setInterval(() => void refresh(), 15_000)
      return () => clearInterval(t)
    })
  })
  // the app's own "something changed" (a lock, chat switched off) is checked at once
  await listen('online', () => { if (busy()) void refresh() })
  if (await refresh()) await loadParties().catch(() => {})
}

/** an invitation to a call, meant for this PC */
function rings(m: { type: string; toDevice?: string; blob?: string }) {
  try { return m.type === 'signal' && m.toDevice === me.deviceId && JSON.parse(m.blob!).k === 'invite' } catch { return false }
}

/** what a fresh engine must be told, and kept told */
function engineNeeds() {
  const rules = () => ({
    chat: !!on.v?.chat,
    friends: (on.v?.friends ?? []).map(f => ({ id: f.id, blocked: !!f.blocked })),
    groups: (on.v?.groups ?? []).map(g => ({ id: g.id, members: g.members.map(m => m.id) })),
  })
  const own = () => $state.snapshot({ mic: prefs.mic, speaker: prefs.speaker, volume: prefs.volume, noise: noiseOn(), voice: voiceChoice() })
  const view = () => ({ open: (call.phase !== 'idle' && !call.mini) || hasOv('talk') })
  greetings.push(() => ['rules', rules()], () => ['prefs', own()], () => ['view', view()])
  $effect.root(() => {
    for (const [name, make] of [['rules', rules], ['prefs', own], ['view', view]] as const) {
      $effect(() => {
        const data = make()
        untrack(() => { if (remote.running) void send(name, data) })
      })
    }
  })
}

/** The website's code asks for "the microphone"; this hands it the chosen one. */
function chooseMic() {
  const media = navigator.mediaDevices
  const ask = media.getUserMedia.bind(media)
  media.getUserMedia = (c?: MediaStreamConstraints) => {
    if (!c?.audio || !prefs.mic) return ask(c)
    // "exact": a mere wish is often ignored in favour of the default. Unplugged since: the default after all
    return ask({ ...c, audio: { ...(typeof c.audio === 'object' ? c.audio : {}), deviceId: { exact: prefs.mic } } })
      .catch(e => { if (e?.name === 'OverconstrainedError' || e?.name === 'NotFoundError') return ask(c); throw e })
  }
}

/** push to talk: muted until the key is held */
function mute(muted: boolean) {
  if (party.id && party.muted !== muted) muteParty()
  if (call.phase === 'active' && call.muted !== muted) muteCall()
}
function talkKey() {
  const typing = (t: EventTarget | null) => t instanceof HTMLElement && !!t.closest('input, textarea, [contenteditable="true"]')
  addEventListener('keydown', e => { if (prefs.ptt && e.code === prefs.ptt && !e.repeat && busy() && !typing(e.target)) mute(false) }, true)
  addEventListener('keyup', e => { if (prefs.ptt && e.code === prefs.ptt && busy()) mute(true) }, true)
  addEventListener('blur', () => { if (prefs.ptt && busy()) mute(true) })
  $effect.root(() => {
    // joining with push to talk on starts muted
    let was = false
    $effect(() => {
      const is = busy() && (!!party.local || call.phase === 'active')
      if (is && !was && prefs.ptt) queueMicrotask(() => mute(true))
      was = is
    })
  })
}
