// "Remove background noise" in calls: the switching around the worklet (with stand-ins for the browser) and
// the very files the app ships (public/noise), run without one. Ported from the website's own tests.
import { test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { readFileSync } from 'node:fs'
import { RATE, fan, keyboard, rms, snr, speech } from './noise-signals.ts'

// the app's imports carry no file ending
registerHooks({
  resolve: (s, context, next) => next(/^\.\.?\/(miclog|platform)$/.test(s) ? `${s}.ts` : s, context),
})

// ---- the switching ----
const store = new Map()
let ua, nodes, contexts, reply, rate, ids = 0, fresh = 0, n
const define = (name, value) => Object.defineProperty(globalThis, name, { value, configurable: true, writable: true })
const track = (kind = 'audio') => ({ id: 't' + ++ids, kind, readyState: 'live', enabled: true, stop() { this.readyState = 'ended' } })
class FakeNode {
  stops = 0
  port = { onmessage: null, postMessage: m => { if (m === 'stop') { this.stops++; this.stoppedAt = performance.now() } } }
  onprocessorerror = null
  constructor() { nodes.push(this); queueMicrotask(() => this.say({ type: reply })) }
  say(data) { this.port.onmessage?.({ data }) }
  connect() {}
  disconnect() {}
}
class FakeContext {
  state = 'running'; currentTime = 0; sampleRate = rate; closed = false; onstatechange = null
  audioWorklet = { addModule: async () => {} }
  constructor() { contexts.push(this) }
  async resume() {}
  async close() { this.closed = true; this.closedAt = performance.now(); this.state = 'closed' }
  createMediaStreamSource() { return { connect() {}, disconnect() {} } }
  createMediaStreamDestination() { const out = track(); return { stream: { getAudioTracks: () => [out] }, channelCount: 2 } }
}
function peer() {
  const senders = []
  return {
    signalingState: 'stable', senders, replaced: 0,
    getSenders: () => senders,
    addTrack(t) {
      const pc = this
      const s = { track: t, async replaceTrack(next) { pc.replaced++; this.track = next } }
      senders.push(s)
      return s
    },
  }
}
define('localStorage', { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: k => store.delete(k) })
define('navigator', { get userAgent() { return ua }, maxTouchPoints: 0 })
define('AudioContext', FakeContext)
define('AudioWorkletNode', FakeNode)
define('MediaStream', class { constructor(t) { this.t = t } })

beforeEach(async () => {
  store.clear(); nodes = []; contexts = []; reply = 'ready'; rate = 48000; ua = 'Windows'
  n = await import(`../src/lib/chat/web/call/noise/noise.ts?case=${++fresh}`)
  n.setNoiseLoader(async () => ({ worklet: 'w.js', wasm: new ArrayBuffer(8) }))
  n.setNoiseAccount(() => 'u1')
})
/** every case ends its connections, so no watch timer keeps the test process alive */
async function end(...pcs) {
  for (const pc of pcs) pc.signalingState = 'closed'
  await n.noiseRefresh()
}

test('off by default, and then nothing is touched', async () => {
  const pc = peer(), mic = track()
  n.noisePeer(pc)
  const sender = pc.addTrack(mic)
  await n.noiseRefresh()
  assert.equal(sender.track, mic)
  assert.equal(pc.replaced, 0)
  assert.equal(contexts.length, 0)
  await end(pc)
})

test('switched on and off during a call, on the same sender; kept per account', async () => {
  const pc = peer(), mic = track()
  n.noisePeer(pc)
  const sender = pc.addTrack(mic)
  await n.setNoise(true)
  assert.notEqual(sender.track, mic)
  assert.equal(n.rawTrack(sender.track), mic)
  assert.equal(n.noiseState(), 'active')
  n.setNoiseAccount(() => 'u2')
  assert.equal(n.noiseWanted(), false)
  n.setNoiseAccount(() => 'u1')
  await n.setNoise(false)
  assert.equal(sender.track, mic)
  assert.equal(mic.readyState, 'live')
  assert.equal(contexts[0].closed, true)
  assert.equal(pc.senders.length, 1)
  await end(pc)
})

test('20 calls, switched on and off in each: no context, graph or track stays behind', async () => {
  const outs = []
  for (let i = 0; i < 20; i++) {
    const pc = peer(), mic = track()
    const done = n.noisePeer(pc)
    pc.addTrack(mic)
    await n.setNoise(true)
    outs.push(pc.senders[0].track)
    await n.setNoise(false)
    await n.setNoise(true)
    outs.push(pc.senders[0].track)
    pc.signalingState = 'closed'
    done()
    await n.noiseRefresh()
  }
  assert.equal(contexts.filter(c => !c.closed).length, 0)
  assert.equal(outs.filter(t => t.readyState !== 'ended').length, 0)
  assert.equal(nodes.filter(x => !x.stops).length, 0)
})

test('the context is closed only after the processor could read "stop" (Chromium keeps it otherwise)', async () => {
  const pc = peer()
  n.noisePeer(pc)
  pc.addTrack(track())
  await n.setNoise(true)
  await n.setNoise(false)
  assert.ok(contexts[0].closedAt - nodes[0].stoppedAt >= 100)
  await end(pc)
})

test('one microphone to three people is one graph, and it is not added twice', async () => {
  await n.setNoise(true)
  const mic = track(), pcs = [peer(), peer(), peer()]
  for (const pc of pcs) { n.noisePeer(pc); pc.addTrack(mic) }
  await n.noiseRefresh()
  assert.equal(nodes.length, 1)
  assert.equal(pcs[0].senders[0].track, pcs[2].senders[0].track)
  assert.notEqual(pcs[0].senders[0].track, mic)
  assert.equal(pcs[0].addTrack(mic), pcs[0].senders[0])
  assert.equal(pcs[0].senders.length, 1)
  await end(...pcs)
})

for (const how of ['failed to load', 'overload', 'crashed', 'wrong sample rate']) {
  test(`goes back to the plain microphone: ${how}`, async () => {
    if (how === 'failed to load') reply = 'failed'
    if (how === 'wrong sample rate') rate = 44100
    const pc = peer(), mic = track()
    n.noisePeer(pc)
    const sender = pc.addTrack(mic)
    await n.setNoise(true)
    if (how === 'overload') nodes[0].say({ type: 'overload' })
    if (how === 'crashed') nodes[0].onprocessorerror()
    await n.noiseRefresh()
    assert.equal(sender.track, mic)
    assert.equal(n.noiseState(), 'failed')
    assert.ok(contexts.every(c => c.closed))
    await end(pc)
  })
}

test('a new microphone gets its own graph and the old one goes', async () => {
  const pc = peer(), mic = track(), next = track()
  n.noisePeer(pc)
  const sender = pc.addTrack(mic)
  await n.setNoise(true)
  await sender.replaceTrack(next)
  mic.stop()
  await n.noiseRefresh()
  assert.equal(n.rawTrack(sender.track), next)
  assert.notEqual(sender.track, next)
  assert.equal(nodes[0].stops, 1)
  await end(pc)
})

// ---- the shipped worklet and wasm ----
const file = name => new URL(`../public/noise/${name}`, import.meta.url)
const wasm = () => new Uint8Array(readFileSync(file('rnnoise.wasm'))).buffer
function load(bytes = wasm()) {
  const sent = []
  let made
  class Base { port = { postMessage: m => sent.push(m), onmessage: null } }
  new Function('AudioWorkletProcessor', 'registerProcessor', 'sampleRate', readFileSync(file('worklet.js'), 'utf8'))(Base, (_, c) => (made = c), RATE)
  return { node: new made({ processorOptions: { wasm: bytes } }), sent }
}
function run(node, input) {
  const out = new Float32Array(input.length)
  for (let i = 0; i + 128 <= input.length; i += 128) node.process([[input.subarray(i, i + 128)]], [[out.subarray(i, i + 128)]])
  return out
}

const clean = speech(12)
for (const [name, noise] of Object.entries({ fan: fan(clean.length), keys: keyboard(clean.length) })) {
  test(`takes ${name} noise out and keeps the voice`, t => {
    const mix = clean.map((v, i) => v + noise[i])
    const { node, sent } = load()
    assert.equal(sent[0].type, 'ready')
    const from = process.cpuUsage()
    const out = run(node, mix)
    const cpu = process.cpuUsage(from)
    const before = snr(clean, mix), after = snr(clean, out)
    // 0.3 s to 1 s is noise alone
    const quiet = 20 * Math.log10(rms(out, RATE * 0.3, RATE * 0.95) / rms(mix, RATE * 0.3, RATE * 0.95))
    t.diagnostic(`${name}: SNR ${before.db.toFixed(1)} -> ${after.db.toFixed(1)} dB, noise alone ${quiet.toFixed(1)} dB, delay ${((after.delay / RATE) * 1000).toFixed(1)} ms, ${((cpu.user + cpu.system) / 1e4 / 12).toFixed(1)} % of one core`)
    assert.ok(after.db > before.db)
    assert.ok(quiet < -20)
    assert.ok(after.delay <= 1500)
  })
}

test('every sample comes back exactly once, silence stays silence, and a broken module passes the microphone through', () => {
  const { node } = load()
  node.engine.frame = () => {} // the frames go through untouched: what is left is the buffering
  const ramp = new Float32Array(128 * 200).map((_, i) => (i + 1) / 65536)
  assert.deepEqual([...run(node, ramp)], [...new Float32Array(448), ...ramp.subarray(0, ramp.length - 448)])
  assert.ok(rms(run(load().node, new Float32Array(RATE)), 0, RATE) < 1e-4)
  const broken = load(new Uint8Array([1, 2, 3]).buffer)
  assert.equal(broken.sent[0].type, 'failed')
  const tone = new Float32Array(1280).map((_, i) => 0.3 * Math.sin(i / 7))
  assert.deepEqual([...run(broken.node, tone)], [...tone])
  broken.node.port.onmessage?.({ data: 'stop' })
})
