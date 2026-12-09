// Calm background music, generated live with Web Audio so no tracks are bundled.
// Slow pad chords that crossfade into each other, a soft reverb, and a few sparse bell notes.
export const MUSIC_PACKS = [
  ['aurora', 'Aurora'], ['deep', 'Deep'], ['glass', 'Glass'], ['off', 'Off'],
] as const
type Pack = { chords: number[][]; wave: OscillatorType; cutoff: number; len: number; bells: number[]; bellEvery: number; padGain: number }
const n = (m: number) => 440 * Math.pow(2, (m - 69) / 12)
const PACKS: Record<string, Pack> = {
  aurora: { chords: [[48, 55, 59, 64, 67], [45, 52, 59, 64, 67], [41, 48, 57, 64, 69], [43, 50, 59, 62, 66]].map(c => c.map(n)), wave: 'triangle', cutoff: 1100, len: 14, bells: [72, 74, 76, 79, 81, 84].map(n), bellEvery: 6, padGain: 0.2 },
  deep: { chords: [[38, 45, 50, 53], [34, 41, 46, 50], [36, 43, 48, 52], [31, 38, 43, 46]].map(c => c.map(n)), wave: 'sawtooth', cutoff: 420, len: 18, bells: [62, 65, 69].map(n), bellEvery: 14, padGain: 0.13 },
  glass: { chords: [[52, 59, 64, 71], [50, 57, 64, 69], [48, 55, 62, 67], [47, 54, 61, 66]].map(c => c.map(n)), wave: 'sine', cutoff: 2400, len: 12, bells: [76, 79, 81, 83, 86, 88].map(n), bellEvery: 2.6, padGain: 0.14 },
}

let ctx: AudioContext | null = null
let master: GainNode, verb: ConvolverNode, dry: GainNode
let timer: ReturnType<typeof setInterval> | undefined
let packName = 'off', want = 0, playing = false
let nextChord = 0, nextBell = 0, chordIdx = 0

function impulse(c: AudioContext, secs = 4.2) {
  const len = c.sampleRate * secs, b = c.createBuffer(2, len, c.sampleRate)
  for (let ch = 0; ch < 2; ch++) { const d = b.getChannelData(ch); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.6) }
  return b
}
function boot() {
  if (ctx) return ctx
  ctx = new AudioContext()
  master = ctx.createGain(); master.gain.value = 0
  const comp = ctx.createDynamicsCompressor()
  verb = ctx.createConvolver(); verb.buffer = impulse(ctx)
  const wet = ctx.createGain(); wet.gain.value = 0.7
  dry = ctx.createGain(); dry.gain.value = 0.55
  dry.connect(master); verb.connect(wet); wet.connect(master); master.connect(comp); comp.connect(ctx.destination)
  return ctx
}

function chord(p: Pack, at: number) {
  const c = ctx!, f = p.chords[chordIdx++ % p.chords.length]
  const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = p.cutoff; lp.Q.value = 0.4
  lp.frequency.setValueAtTime(p.cutoff * 0.6, at); lp.frequency.linearRampToValueAtTime(p.cutoff, at + p.len * 0.5); lp.frequency.linearRampToValueAtTime(p.cutoff * 0.6, at + p.len + 3)
  const g = c.createGain(); g.gain.setValueAtTime(0, at)
  g.gain.linearRampToValueAtTime(p.padGain, at + p.len * 0.38); g.gain.setValueAtTime(p.padGain, at + p.len * 0.62); g.gain.linearRampToValueAtTime(0, at + p.len + 3)
  lp.connect(g); g.connect(dry); g.connect(verb)
  for (const hz of f) for (const det of [-6, 6]) {
    const o = c.createOscillator(); o.type = p.wave; o.frequency.value = hz; o.detune.value = det
    const og = c.createGain(); og.gain.value = 1 / f.length
    o.connect(og); og.connect(lp); o.start(at); o.stop(at + p.len + 3.2)
  }
}
function bell(p: Pack, at: number) {
  const c = ctx!, hz = p.bells[Math.floor(Math.random() * p.bells.length)]
  const g = c.createGain(); g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(0.1, at + 0.02); g.gain.exponentialRampToValueAtTime(0.0008, at + 5)
  g.connect(dry); g.connect(verb)
  for (const [m, a] of [[1, 1], [2.01, 0.25], [3.99, 0.08]]) {
    const o = c.createOscillator(); o.type = 'sine'; o.frequency.value = hz * m
    const og = c.createGain(); og.gain.value = a; o.connect(og); og.connect(g); o.start(at); o.stop(at + 5.2)
  }
}
function tick() {
  if (!ctx || !playing) return
  const p = PACKS[packName]; if (!p) return
  const now = ctx.currentTime
  while (nextChord < now + 2) { chord(p, nextChord); nextChord += p.len * 0.72 }
  while (nextBell < now + 2) { bell(p, nextBell); nextBell += p.bellEvery * (0.6 + Math.random() * 0.9) }
}

/** Set what should be heard. `volume` is 0..1. Starts the audio on the first call after a user gesture. */
export function setMusic(pack: string, volume: number, allowed: boolean) {
  want = allowed && pack !== 'off' && PACKS[pack] ? volume : 0
  if (want <= 0) {
    if (ctx && playing) { master.gain.cancelScheduledValues(ctx.currentTime); master.gain.setTargetAtTime(0, ctx.currentTime, 0.5); setTimeout(() => { if (want <= 0) { playing = false; clearInterval(timer) } }, 2500) }
    return
  }
  const c = boot()
  if (c.state === 'suspended') c.resume().catch(() => {})
  if (pack !== packName) { packName = pack; chordIdx = 0; nextChord = c.currentTime + 0.1; nextBell = c.currentTime + 3 }
  if (!playing) { playing = true; nextChord = Math.max(nextChord, c.currentTime + 0.1); nextBell = Math.max(nextBell, c.currentTime + 3); clearInterval(timer); timer = setInterval(tick, 400); tick() }
  master.gain.cancelScheduledValues(c.currentTime)
  master.gain.setTargetAtTime(want * 0.9, c.currentTime, 1.2)
}
export const musicReady = () => !!ctx && ctx.state === 'running'
