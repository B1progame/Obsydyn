// The call engine's page. It has no screen of its own: it runs the calls, the party and the file transfers,
// plays the sound, and tells the app what is going on. The app's interface stays the only one.
import { host, invoke } from './host'
import { endsCall } from '../src/lib/chat/guard'
import { frameGate } from '../src/lib/chat/enginelink'
import { call, startCall, acceptCall, declineCall, hangup, toggleMute, toggleCamera, toggleShare } from '../src/lib/chat/web/call/call.svelte'
import { party, createParty, joinParty, leaveParty, declineParty, inviteMore, loadParties,
  toggleMute as muteParty, toggleCamera as partyCamera, toggleShare as partyShare } from '../src/lib/chat/web/call/party.svelte'
import { app as me, onRefresh, push, type Friend } from '../src/lib/chat/web/call/state.svelte'
import { speaking, listen } from '../src/lib/chat/web/call/speaking.svelte'
import { noiseState, noiseWanted, setNoise, setNoiseAccount, setNoiseLoader, setVoice, setVoiceFile, voiceBroken, voiceEffect, voiceLive, voiceSupported, type Effect } from '../src/lib/chat/web/call/noise/noise'
import voiceWorklet from '../public/voice/worklet.js?url&no-inline'
import noiseWorklet from '../public/noise/worklet.js?url&no-inline'
import noiseWasm from 'virtual:noise-wasm'
import { createMediaStore, type Backend } from '../src/lib/chat/web/media/store'
import { createTransfers, type Peer } from '../src/lib/chat/web/media/transfer'

// ---- family rules and who we are ----
async function refresh(): Promise<boolean> {
  try {
    const v = await invoke<{ user: NonNullable<typeof me.user>; device: string; friends: (Omit<Friend, 'devices'> & { devices: { id: string }[] })[] }>('call_me')
    me.user = v.user
    me.deviceId = v.device
    me.friends = v.friends.map(f => ({ ...f, devices: f.devices.map(d => ({ id: d.id, pub: d.id })) }))
    return true
  } catch (e) {
    if (!endsCall(String(e))) return !!me.user // busy or unreachable: a running call stays
    await endAll()
    return false
  }
}
onRefresh(async () => { await refresh() })
const endAll = () => Promise.all([
  call.phase === 'in' ? declineCall().catch(() => {}) : call.phase !== 'idle' ? hangup().catch(() => {}) : null,
  party.id ? leaveParty().catch(() => {}) : null,
])
const busy = () => call.phase !== 'idle' || !!party.id
// asked here too, so a lock ends a call even if the app's page does nothing
setInterval(() => { if (busy()) void refresh() }, 10_000)

// ---- microphone, loudspeaker, volume ----
const prefs = { mic: '', speaker: '', volume: {} as Record<string, number>, noise: false, voice: '' as Effect }
// Noise removal: the app keeps each account's choice and sends it with the prefs. This page may not fetch
// anything, so the module travels inside the script.
setNoiseAccount(() => 'engine')
setVoiceFile(voiceWorklet)
setNoiseLoader(async () => ({ worklet: noiseWorklet, wasm: Uint8Array.from(atob(noiseWasm), c => c.charCodeAt(0)).buffer }))
const media = navigator.mediaDevices
const ask = media.getUserMedia.bind(media)
media.getUserMedia = async (c?: MediaStreamConstraints) => {
  const got = !c?.audio || !prefs.mic ? ask(c)
    : ask({ ...c, audio: { ...(typeof c.audio === 'object' ? c.audio : {}), deviceId: { exact: prefs.mic } } })
      .catch(e => { if (e?.name === 'OverconstrainedError' || e?.name === 'NotFoundError') return ask(c); throw e })
  const s = await got
  void listDevices()
  return s
}
let devices: { kind: string; deviceId: string; label: string }[] = []
async function listDevices() {
  devices = (await media.enumerateDevices().catch(() => [])).map(d => ({ kind: d.kind, deviceId: d.deviceId, label: d.label }))
}
media.addEventListener('devicechange', () => void listDevices())
void listDevices()

// ---- sound and speaking rings ----
const playing = new Map<string, { el: HTMLAudioElement; user: string; stop: () => void }>()
let own: { stream: MediaStream; stop: () => void } | null = null
function sounds() {
  const now = [
    ...call.remote.filter(s => s.getAudioTracks().length).map(stream => ({ stream, user: call.peerId })),
    ...Object.entries(party.streams).flatMap(([user, list]) => list.filter(s => s.getAudioTracks().length).map(stream => ({ stream, user }))),
  ]
  for (const [id, p] of playing) if (!now.some(n => n.stream.id === id)) { p.el.srcObject = null; p.stop(); playing.delete(id) }
  for (const { stream, user } of now) {
    let p = playing.get(stream.id)
    if (!p) {
      const el = new Audio()
      el.srcObject = stream
      void el.play().catch(() => {})
      playing.set(stream.id, p = { el, user, stop: listen(user, stream) })
    }
    p.el.volume = prefs.volume[user] ?? 1
    const sink = p.el as HTMLAudioElement & { setSinkId?: (id: string) => Promise<void>; sinkId?: string }
    if (sink.sinkId !== prefs.speaker) sink.setSinkId?.(prefs.speaker).catch(() => {})
  }
  const local = party.local && !party.muted && me.user ? party.local : null
  if (own?.stream !== local) {
    own?.stop()
    own = local ? { stream: local, stop: listen(me.user!.id, local) } : null
  }
}

// ---- pictures: frames for the app's page, only while it shows them ----
let view = false
// the app says when a picture is on screen; until then newer ones are dropped
const gate = frameGate(2000)
const reading = new Map<string, () => void>()
function pictures() {
  const all = view ? [...call.remote, call.local, ...Object.values(party.streams).flat(), party.local] : []
  const now = all.filter((s): s is MediaStream => !!s?.getVideoTracks().length)
  const key = (s: MediaStream) => s.id + ' ' + s.getVideoTracks()[0].id
  for (const [k, stop] of reading) if (!now.some(s => key(s) === k)) { stop(); reading.delete(k) }
  for (const s of now) if (!reading.has(key(s))) reading.set(key(s), read(s.id, s.getVideoTracks()[0]))
}
function read(id: string, track: MediaStreamTrack) {
  const Processor = (window as any).MediaStreamTrackProcessor
  // a clone: ending the reading must not end the camera
  const clone = track.clone()
  const reader = new Processor({ track: clone }).readable.getReader()
  const canvas = new OffscreenCanvas(2, 2)
  let last = 0, encoding = false, over = false
  void (async () => {
    for (;;) {
      const { value: frame, done } = await reader.read()
      if (done || over) { frame?.close(); break }
      if (encoding || performance.now() - last < 66 || !gate.take(id, performance.now())) { frame.close(); continue }
      last = performance.now()
      const scale = Math.min(1, 960 / frame.displayWidth)
      canvas.width = Math.max(2, Math.round(frame.displayWidth * scale))
      canvas.height = Math.max(2, Math.round(frame.displayHeight * scale))
      canvas.getContext('2d')!.drawImage(frame, 0, 0, canvas.width, canvas.height)
      frame.close()
      encoding = true
      void canvas.convertToBlob({ type: 'image/jpeg', quality: 0.7 }).then(blob => new Promise<void>(res => {
        const r = new FileReader()
        r.onload = () => { if (!over) host.emit('frame', { id, url: r.result }); res() }
        r.readAsDataURL(blob)
      })).finally(() => { encoding = false })
    }
  })().catch(() => {})
  return () => { over = true; clone.stop(); void reader.cancel().catch(() => {}) }
}

// ---- file transfer ----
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
  clear: async () => {},
}
const store = createMediaStore(disk)

let rules = { chat: false, friends: [] as { id: string; blocked?: boolean }[], groups: [] as { id: string; members: string[] }[] }
let mine: Peer | null = null
let locked = false
let ice: RTCIceServer[] = []
let asked = 0
let moved = 0
async function peersOf(conv: string) {
  try { const p = await invoke<{ me: Peer }>('chat_peers', { conv }); mine = p.me; locked = false }
  catch (e) { locked = String(e) === 'locked' || String(e) === 'chatoff' }
  if (Date.now() - asked > 3600_000) {
    asked = Date.now()
    try { const urls = await invoke<string[]>('chat_stun'); ice = urls.length ? [{ urls }] : [] } catch { asked = 0 }
  }
}
const transfers = createTransfers({
  me: () => mine,
  store,
  allowed(conv, user) {
    if (!rules.chat || rules.friends.some(f => f.id === user && f.blocked)) return false
    const g = rules.groups.find(x => x.id === conv)
    return g ? g.members.includes(user) : conv === user && rules.friends.some(f => f.id === user)
  },
  locked: () => locked || !rules.chat,
  ice: () => ice,
  async send(to, conv, signal) {
    moved = Date.now()
    return invoke<boolean>('chat_signal', { conv, device: to, signal })
  },
  changed(id, p) { moved = Date.now(); host.emit('progress', { id, p }) },
  delivered(id, peer) { host.emit('delivered', { id, device: peer.device }) },
})
// a long upload reports nothing by itself: every piece sent counts as work
const send = RTCDataChannel.prototype.send
RTCDataChannel.prototype.send = function (this: RTCDataChannel, data: any) { moved = Date.now(); send.call(this, data) }

async function transfer(d: any) {
  moved = Date.now()
  if (d.conv) await peersOf(d.conv)
  if (d.fn === 'want') await transfers.want(d.item, d.conv, d.sources, d.by)
  else if (d.fn === 'signal') await transfers.signal(d.from, d.conv, d.signal)
  else if (d.fn === 'pause') transfers.pause(d.id)
  else if (d.fn === 'drop') await transfers.drop(d.id)
  else if (d.fn === 'stop') transfers.stop()
  else if (d.fn === 'retry') { await Promise.all((d.convs as string[]).map(peersOf)); transfers.retry(); await transfers.announce() }
}

// ---- the app's wishes ----
const ACTS: Record<string, (...a: any[]) => unknown> = {
  startCall, acceptCall, declineCall, hangup, toggleMute, toggleCamera, toggleShare,
  createParty, joinParty, leaveParty, declineParty, inviteMore, loadParties, muteParty, partyCamera, partyShare,
}
const booted = (async () => { if (await refresh()) await loadParties().catch(() => {}) })()
let line: Promise<unknown> = booted
let transferLine: Promise<unknown> = Promise.resolve()

host.on((name, d) => {
  if (name === 'act') {
    // not in line: hanging up must never wait behind a call that is still being set up
    void booted.then(async () => {
      try {
        if (!me.user && !(await refresh())) throw new Error('locked')
        await ACTS[d.fn]?.(...d.args)
      } finally { host.emit('done', { seq: d.seq }) }
    }).catch(() => {})
  } else if (name === 'push') {
    // one after the other: a description must not be handled before the invite it belongs to
    line = line.then(async () => {
      const m = d.push
      if (m.type === 'hello' || !me.user || (m.from && !me.friends.some(f => f.id === m.from))) await refresh()
      push(m)
    }).catch(() => {})
  } else if (name === 'prefs') {
    Object.assign(prefs, d)
    if (prefs.noise !== noiseWanted()) void setNoise(prefs.noise)
  }
  else if (name === 'rules') rules = d
  else if (name === 'view') view = !!d.open
  else if (name === 'shown') gate.shown(d.id)
  else if (name === 'refresh') void refresh()
  else if (name === 'transfer') transferLine = transferLine.then(() => transfer(d)).catch(() => {})
})

// ---- telling the app ----
const stream = (s: MediaStream) => ({ id: s.id, video: s.getVideoTracks().length > 0 })
let said = ''
let quiet = Date.now()
let told = false
setInterval(() => {
  sounds()
  pictures()
  // the choice lives in the app; a call that ended here took the effect off, so it is put back while the app keeps it
  if (voiceSupported() && prefs.voice !== voiceEffect()) void setVoice(prefs.voice)
  const state = {
    call: { ...call, local: call.local && stream(call.local), remote: call.remote.map(stream), mini: undefined },
    party: { ...party, local: party.local && stream(party.local), streams: Object.fromEntries(Object.entries(party.streams).map(([u, l]) => [u, l.map(stream)])) },
    speaking: { ...speaking },
    devices,
    noise: noiseState(),
    voiceLive: voiceLive(),
    voiceFailed: voiceBroken(),
  }
  const json = JSON.stringify(state)
  if (json !== said) {
    said = json
    host.emit('state', JSON.parse(json))   // plain data: the reactive wrappers cannot be sent
    call.notice = ''
  }
  // nothing to do any more: the app ends the engine. A transfer gets a minute of silence first.
  if (busy()) { quiet = Date.now(); told = false }
  else if (!told && Date.now() - Math.max(quiet, moved ? moved + 52_000 : 0) > 8000) { told = true; host.emit('idle') }
  if (moved && Date.now() - moved < 1000) told = false
}, 100)
host.emit('ready')
