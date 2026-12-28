// Linux: the webview has no WebRTC, so calls, party and direct file transfer run in Obsydyn's call engine, a
// hidden second program (see src-tauri/src/enginex.rs and app/engine). This file starts and ends it, and mirrors
// what it does into the same state the call screens already read. On Windows `remote.on` stays false.
import { native } from '../api'
import { toast } from '../state.svelte'
import { tr } from '../lang.svelte'
import { engineLink } from './enginelink'
import { call } from './web/call/call.svelte'
import { party } from './web/call/party.svelte'
import { speaking } from './web/call/speaking.svelte'
import { t, errText } from './web/call/i18n.svelte'

export const remote = $state({
  on: false,
  running: false,
  /** the newest picture per stream, as a data address */
  frames: {} as Record<string, string>,
  devices: [] as { kind: string; deviceId: string; label: string }[],
  /** the engine's noise removal gave up: the plain microphone is in use */
  noiseFailed: false,
  /** the engine sends a changed voice just now; its effect gave up */
  voiceLive: false,
  voiceFailed: false,
})

/** what a fresh engine has to know before the first wish */
export const greetings: (() => [string, unknown])[] = []
export const transferEvents = { progress: (_id: string, _p: any) => {}, delivered: (_id: string, _device: string) => {} }

async function invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const core = await import('@tauri-apps/api/core')
  return core.invoke<T>(cmd, args)
}

const webrtc = () => typeof RTCPeerConnection === 'function' && !!navigator.mediaDevices?.getUserMedia
let asked: Promise<boolean> | null = null
/** asked once: is this a system that needs the engine and has it? */
export function needsEngine(): Promise<boolean> {
  return (asked ??= (async () => {
    if (!native || webrtc() || !(await invoke<boolean>('engine_available').catch(() => false))) return false
    const { listen } = await import('@tauri-apps/api/event')
    await listen<{ name: string; data: any }>('engine', ({ payload }) => hear(payload.name, payload.data))
    return (remote.on = true)
  })())
}

/** what the person reads when the engine did not start or died (Rust says "sandbox" where it knows that) */
const sorry = (why: string) =>
  why === 'sandbox' ? tr('This Linux blocks the protection the calls need. The .deb or Flatpak version of Obsydyn works.')
  : why === 'locked' || why === 'chatoff' ? errText(why)
  : tr('The calls part of Obsydyn stopped unexpectedly. Please try again.')

const link = engineLink(invoke, {
  greet: () => greetings.map(g => g()),
  gone,
  // a push or a view change nobody asked for stays quiet when it is merely not allowed
  failed: (why, during) => { if (during === 'act' || (why !== 'locked' && why !== 'chatoff')) toast(sorry(why), 9000) },
})

export function send(name: string, data: unknown = {}): Promise<boolean> {
  const done = link.send(name, data)
  remote.running = link.running
  return done
}

const waiting = new Map<number, () => void>()
let seq = 0
/** one of the call or party actions, done by the engine */
export async function act(fn: string, args: unknown[] = []): Promise<void> {
  const n = ++seq
  const done = new Promise<void>(res => {
    waiting.set(n, res)
    setTimeout(res, 30_000)
  })
  if (await send('act', { seq: n, fn, args })) await done
  waiting.delete(n)
}

/** microphone and camera are off once this returns */
export async function stopEngine() {
  await link.stop()
}

function gone() {
  remote.running = false
  remote.frames = {}
  remote.noiseFailed = false
  remote.voiceLive = remote.voiceFailed = false
  streams.clear()
  Object.assign(call, { phase: 'idle', muted: false, camera: false, sharing: false, mini: false, local: null, remote: [], seconds: 0 })
  Object.assign(party, { id: '', muted: false, camera: false, sharing: false, busy: false, local: null, streams: {}, state: {} })
  for (const k of Object.keys(speaking)) delete (speaking as Record<string, unknown>)[k]
  for (const done of waiting.values()) done()
  waiting.clear()
}

/** stands where a MediaStream would be: the sound is played by the engine, the pictures come as frames */
export type Frames = { id: string; frames: true; getVideoTracks(): unknown[]; getAudioTracks(): unknown[] }
const streams = new Map<string, Frames>()
function stream(d: { id: string; video: boolean } | null): MediaStream | null {
  if (!d) return null
  const key = d.id + d.video
  let s = streams.get(key)
  if (!s) streams.set(key, s = { id: d.id, frames: true, getVideoTracks: () => (d.video ? [1] : []), getAudioTracks: () => [] })
  return s as unknown as MediaStream
}

const words = (text: string) => text.replace(/\u0001(.*?)\u0002/g, (_, json) => {
  const { key, p } = JSON.parse(json)
  return key.startsWith('err:') ? errText(key.slice(4)) : t(key, p)
})

function hear(name: string, d: any) {
  if (name === 'gone') return link.died(d?.why ?? '')
  // a late message of an engine that was stopped
  if (!link.hearing) return
  if (name === 'state') {
    const { local, remote: others, mini: _, notice, ...c } = d.call
    Object.assign(call, c)
    call.local = stream(local)
    call.remote = others.map(stream)
    if (notice) call.notice = notice
    const { local: mine, streams: theirs, ...p } = d.party
    Object.assign(party, p)
    party.local = stream(mine)
    party.streams = Object.fromEntries(Object.entries(theirs as Record<string, { id: string; video: boolean }[]>).map(([u, l]) => [u, l.map(s => stream(s)!)]))
    for (const k of Object.keys(speaking)) if (!(k in d.speaking)) delete (speaking as Record<string, unknown>)[k]
    Object.assign(speaking, d.speaking)
    remote.devices = d.devices
    remote.noiseFailed = d.noise === 'failed'
    remote.voiceLive = !!d.voiceLive
    remote.voiceFailed = !!d.voiceFailed
  } else if (name === 'frame') {
    remote.frames[d.id] = d.url
    // answered once it is drawn: a slow or hidden window gets fewer pictures, not a queue of them
    requestAnimationFrame(() => { if (link.hearing) void send('shown', { id: d.id }) })
  }
  else if (name === 'toast') toast(words(d.text))
  else if (name === 'done') waiting.get(d.seq)?.()
  else if (name === 'progress') transferEvents.progress(d.id, d.p)
  else if (name === 'delivered') transferEvents.delivered(d.id, d.device)
  else if (name === 'idle') void stopEngine()
}
