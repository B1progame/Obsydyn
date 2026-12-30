// Calm background music, generated live with Web Audio so no tracks are bundled.
// Slow pad chords that crossfade into each other, a soft reverb, and a few sparse bell notes.
// The season packs carry a light hint of their time of year (a cold wind, waves, birds far away), nothing festive.
export const MUSIC_PACKS = [
  ['theme', 'Matches the theme'], ['winter', 'Winter'], ['spring', 'Spring'], ['summer', 'Summer'], ['autumn', 'Autumn'],
  ['aurora', 'Aurora'], ['deep', 'Deep'], ['glass', 'Glass'], ['off', 'Off'],
] as const
type Amb = 'wind' | 'surf' | 'birds' | 'none'
type Pack = { chords: number[][]; midi?: number[][]; wave: OscillatorType; cutoff: number; len: number; bells: number[]; bellEvery: number; padGain: number; amb?: Amb; ambGain?: number; melody?: number[]; melEvery?: number }
const n = (m: number) => 440 * Math.pow(2, (m - 69) / 12)
const RAW: Record<string, Pack> = {
  aurora: { chords: [[48, 55, 59, 64, 67], [45, 52, 59, 64, 67], [41, 48, 57, 64, 69], [43, 50, 59, 62, 66]].map(c => c.map(n)), wave: 'triangle', cutoff: 1100, len: 14, bells: [72, 74, 76, 79, 81, 84].map(n), bellEvery: 6, padGain: 0.2 },
  deep: { chords: [[38, 45, 50, 53], [34, 41, 46, 50], [36, 43, 48, 52], [31, 38, 43, 46]].map(c => c.map(n)), wave: 'sawtooth', cutoff: 420, len: 18, bells: [62, 65, 69].map(n), bellEvery: 14, padGain: 0.13 },
  winter: { chords: [[52, 59, 63, 66, 71], [49, 56, 61, 64, 68], [45, 52, 59, 64, 66], [47, 54, 59, 63, 68]].map(c => c.map(n)), wave: 'sine', cutoff: 1900, len: 15, bells: [76, 78, 80, 83, 85, 88].map(n), bellEvery: 5, padGain: 0.16, amb: 'wind', ambGain: 0.05, melody: [71, 73, 75, 78, 80, 83].map(n), melEvery: 22 },
  spring: { chords: [[53, 60, 64, 67, 71], [50, 57, 62, 65, 69], [55, 62, 67, 71, 74], [48, 55, 64, 67, 72]].map(c => c.map(n)), wave: 'triangle', cutoff: 1500, len: 13, bells: [72, 74, 76, 79, 81].map(n), bellEvery: 7, padGain: 0.16, amb: 'birds', ambGain: 0.025, melody: [65, 67, 69, 71, 72, 74, 76].map(n), melEvery: 16 },
  summer: { chords: [[50, 57, 62, 66, 69], [47, 54, 59, 62, 66], [43, 50, 59, 62, 67], [45, 52, 57, 61, 64]].map(c => c.map(n)), wave: 'triangle', cutoff: 1250, len: 16, bells: [74, 76, 78, 81, 83].map(n), bellEvery: 9, padGain: 0.17, amb: 'surf', ambGain: 0.06, melody: [62, 64, 66, 69, 71, 74].map(n), melEvery: 20 },
  autumn: { chords: [[45, 52, 57, 60, 64], [43, 50, 55, 59, 62], [41, 48, 53, 57, 64], [40, 47, 52, 55, 62]].map(c => c.map(n)), wave: 'sawtooth', cutoff: 620, len: 17, bells: [69, 72, 74, 76].map(n), bellEvery: 11, padGain: 0.12, amb: 'wind', ambGain: 0.035, melody: [57, 60, 62, 64, 67, 69].map(n), melEvery: 24 },
  glass: { chords: [[52, 59, 64, 71], [50, 57, 64, 69], [48, 55, 62, 67], [47, 54, 61, 66]].map(c => c.map(n)), wave: 'sine', cutoff: 2400, len: 12, bells: [76, 79, 81, 83, 86, 88].map(n), bellEvery: 2.6, padGain: 0.14 },
}

// chords are written in MIDI notes; the sound uses Hz, the bells and melody pick from the chord itself
const PACKS: Record<string, Pack> = Object.fromEntries(Object.entries(RAW).map(([k, p]) => [k, { ...p, midi: p.chords.map(c => c.map(f => Math.round(69 + 12 * Math.log2(f / 440)))) }]))
// glass rang a bell every 2.6 s, which was busy
PACKS.glass.bellEvery = 4.5

let ctx: AudioContext | null = null
let cur: number[] = []
let master: GainNode, verb: ConvolverNode, dry: GainNode
let timer: ReturnType<typeof setInterval> | undefined
let packName = 'off', want = 0, playing = false
let nextChord = 0, nextBell = 0, chordIdx = 0, nextMel = 0, nextBird = 0
// the first chord out of silence swells in quickly: the slow rise is for crossfades
let quick = false
let amb: { stop(): void } | null = null, noise: AudioBuffer | null = null

/** The pack to play for a setting: "theme" picks the one that suits the theme. */
export function resolvePack(pack: string, theme: string): string {
  if (pack !== 'theme') return pack
  return ({ winter: 'winter', spring: 'spring', summer: 'summer', autumn: 'autumn', aurora: 'aurora', neon: 'glass', obsidian: 'deep' } as Record<string, string>)[theme] ?? 'aurora'
}

// the room's tail is soft noise. A convolver only takes a buffer at its context's own sample rate, so it
// is built at that rate; the fade is worked out every 32 samples, a fraction of the first start's work
export function impulse(c: BaseAudioContext, secs = 4.2) {
  const rate = c.sampleRate, len = Math.round(rate * secs), b = c.createBuffer(2, len, rate)
  for (let ch = 0; ch < 2; ch++) {
    const d = b.getChannelData(ch); let env = 1
    for (let i = 0; i < len; i++) { if ((i & 31) === 0) env = Math.pow(1 - i / len, 2.6); d[i] = (Math.random() * 2 - 1) * env }
  }
  return b
}
/** Set once the sound engine refused to start or play: the music then stays off instead of failing over and over. */
let broken = false
function fail(e: unknown) {
  broken = true; playing = false; clearInterval(timer)
  console.warn('Menu music is off:', e)
}
function boot(): AudioContext {
  if (ctx) return ctx
  // `ctx` is set only when every node is there, so a half-built room is never used
  // calm chords need no quick answer: larger pieces at a time cost far less
  const c = new AudioContext({ latencyHint: 'playback' })
  master = c.createGain(); master.gain.value = 0
  const comp = c.createDynamicsCompressor()
  // gentle: pads breathing through the old default (-24 dB, fast) made the level pump
  comp.threshold.value = -16; comp.ratio.value = 2.5; comp.knee.value = 18; comp.attack.value = 0.08; comp.release.value = 0.6
  verb = c.createConvolver()
  // without the reverb the music still plays, only drier
  try { verb.buffer = impulse(c) } catch (e) { console.warn('No reverb:', e) }
  const wet = c.createGain(); wet.gain.value = 0.55
  dry = c.createGain(); dry.gain.value = 0.6
  dry.connect(master); verb.connect(wet); wet.connect(master); master.connect(comp); comp.connect(c.destination)
  ctx = c
  return c
}

function chord(p: Pack, at: number) {
  const swell = quick ? 0.8 : p.len * 0.3
  quick = false
  const c = ctx!, k = chordIdx++ % p.chords.length, f = p.chords[k]
  cur = p.midi![k]
  // each chord rises, holds and fades out while the next one rises: a crossfade, not two chords at once
  const end = at + p.len
  const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 0.4
  lp.frequency.setValueAtTime(p.cutoff * 0.6, at); lp.frequency.linearRampToValueAtTime(p.cutoff, at + p.len * 0.5); lp.frequency.linearRampToValueAtTime(p.cutoff * 0.6, end)
  const g = c.createGain(); g.gain.setValueAtTime(0, at)
  g.gain.linearRampToValueAtTime(p.padGain, at + swell); g.gain.setValueAtTime(p.padGain, at + p.len * 0.72); g.gain.linearRampToValueAtTime(0, end)
  lp.connect(g); g.connect(dry); g.connect(verb)
  // two slightly detuned voices per note, together as loud as one
  for (const hz of f) for (const det of [-4, 4]) {
    const o = c.createOscillator(); o.type = p.wave; o.frequency.value = hz; o.detune.value = det
    const og = c.createGain(); og.gain.value = 0.5 / f.length
    o.connect(og); og.connect(lp); o.start(at); o.stop(end + 0.1)
  }
  // a soft sine an octave under the root, for warmth
  const sub = c.createOscillator(), sg = c.createGain(); sub.type = 'sine'; sub.frequency.value = f[0] / 2
  sg.gain.setValueAtTime(0, at); sg.gain.linearRampToValueAtTime(p.padGain * 0.35, at + Math.min(swell + p.len * 0.05, p.len * 0.35)); sg.gain.setValueAtTime(p.padGain * 0.35, at + p.len * 0.7); sg.gain.linearRampToValueAtTime(0, end)
  sub.connect(sg); sg.connect(dry); sub.start(at); sub.stop(end + 0.1)
}
/** notes that belong to the chord now playing, within a range (MIDI), as Hz */
function fromChord(lo: number, hi: number): number[] {
  const pcs = new Set(cur.map(m => m % 12))
  const out: number[] = []
  for (let m = lo; m <= hi; m++) if (pcs.has(m % 12)) out.push(m)
  return out
}
function bell(p: Pack, at: number) {
  const lo = Math.round(69 + 12 * Math.log2(Math.min(...p.bells) / 440)), hi = Math.round(69 + 12 * Math.log2(Math.max(...p.bells) / 440))
  const pool = cur.length ? fromChord(lo, hi) : []
  const c = ctx!, hz = pool.length ? n(pool[Math.floor(Math.random() * pool.length)]) : p.bells[Math.floor(Math.random() * p.bells.length)]
  const g = c.createGain(); g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(0.075, at + 0.02); g.gain.exponentialRampToValueAtTime(0.0008, at + 5)
  g.connect(dry); g.connect(verb)
  for (const [m, a] of [[1, 1], [2, 0.22], [3, 0.06]]) {
    const o = c.createOscillator(); o.type = 'sine'; o.frequency.value = hz * m
    const og = c.createGain(); og.gain.value = a; o.connect(og); og.connect(g); o.start(at); o.stop(at + 5.2)
  }
}
// soft noise shaped into wind or waves, under the music
function startAmb(p: Pack) {
  amb?.stop(); amb = null
  const c = ctx!
  if (!p.amb || p.amb === 'none' || p.amb === 'birds') return
  if (!noise) { noise = c.createBuffer(2, c.sampleRate * 6, c.sampleRate); for (let ch = 0; ch < 2; ch++) { const d = noise.getChannelData(ch); let last = 0; for (let i = 0; i < d.length; i++) { last = last * 0.97 + (Math.random() * 2 - 1) * 0.03; d[i] = last * 6 } } }
  const src = c.createBufferSource(); src.buffer = noise; src.loop = true
  const f = c.createBiquadFilter(), g = c.createGain(), lfo = c.createOscillator(), lg = c.createGain(), lfo2 = c.createOscillator(), lg2 = c.createGain()
  const base = p.ambGain ?? 0.04
  if (p.amb === 'wind') { f.type = 'bandpass'; f.frequency.value = 420; f.Q.value = 0.7; lfo.frequency.value = 0.06; lg.gain.value = 260; lfo.connect(lg); lg.connect(f.frequency) }
  else { f.type = 'lowpass'; f.frequency.value = 900; lfo.frequency.value = 0.09; lg.gain.value = 500; lfo.connect(lg); lg.connect(f.frequency) }
  // the level breathes: gusts, or waves coming in
  g.gain.value = base * 0.6; lfo2.frequency.value = p.amb === 'surf' ? 0.1 : 0.035; lg2.gain.value = base * 0.5; lfo2.connect(lg2); lg2.connect(g.gain)
  g.gain.setValueAtTime(0, c.currentTime); g.gain.linearRampToValueAtTime(base * 0.6, c.currentTime + 4)
  src.connect(f); f.connect(g); g.connect(dry); g.connect(verb)
  src.start(); lfo.start(); lfo2.start()
  amb = { stop() { const t = c.currentTime; g.gain.cancelScheduledValues(t); g.gain.setTargetAtTime(0, t, 0.6); setTimeout(() => { try { src.stop(); lfo.stop(); lfo2.stop() } catch {} }, 3000) } }
}
function bird(at: number, gain: number) {
  const c = ctx!, notes = 2 + Math.floor(Math.random() * 3), base = 2600 + Math.random() * 1400
  for (let i = 0; i < notes; i++) {
    const t = at + i * (0.11 + Math.random() * 0.05), o = c.createOscillator(), g = c.createGain()
    o.type = 'sine'; o.frequency.setValueAtTime(base, t); o.frequency.exponentialRampToValueAtTime(base * (1.15 + Math.random() * 0.25), t + 0.07)
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + 0.015); g.gain.exponentialRampToValueAtTime(0.0005, t + 0.09)
    o.connect(g); g.connect(verb); o.start(t); o.stop(t + 0.1)
  }
}
// a short, quiet phrase on a soft plucked voice: notes of the chord now playing, rising then
// falling back, on an even pulse, so it sits with the music instead of wandering over it
function phrase(p: Pack, at: number) {
  const c = ctx!
  const lo = Math.round(69 + 12 * Math.log2(Math.min(...p.melody!) / 440)), hi = Math.round(69 + 12 * Math.log2(Math.max(...p.melody!) / 440))
  const sc = cur.length ? fromChord(lo, hi) : p.melody!.map(f => Math.round(69 + 12 * Math.log2(f / 440)))
  if (!sc.length) return
  const len = 3 + Math.floor(Math.random() * 3), beat = 0.62
  let k = Math.floor(Math.random() * Math.max(1, sc.length - 2)), t = at
  for (let i = 0; i < len; i++) {
    const up = i < Math.ceil(len / 2)
    k = Math.max(0, Math.min(sc.length - 1, k + (up ? 1 : -1) * (Math.random() < 0.75 ? 1 : 2)))
    const last = i === len - 1
    const g = c.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(last ? 0.04 : 0.05, t + 0.03); g.gain.exponentialRampToValueAtTime(0.0006, t + (last ? 4 : 2.6))
    g.connect(dry); g.connect(verb)
    for (const [m, w, a] of [[1, 'triangle', 1], [2, 'sine', 0.18]] as [number, OscillatorType, number][]) { const o = c.createOscillator(); o.type = w; o.frequency.value = n(sc[k]) * m; const og = c.createGain(); og.gain.value = a; o.connect(og); og.connect(g); o.start(t); o.stop(t + 4.1) }
    t += beat * (Math.random() < 0.25 ? 2 : 1)
  }
}
function tick() {
  try { schedule() } catch (e) { fail(e) }
}
function schedule() {
  if (!ctx || !playing) return
  const p = PACKS[packName]; if (!p) return
  const now = ctx.currentTime
  while (nextChord < now + 2) { chord(p, nextChord); nextChord += p.len * 0.72 }
  while (nextBell < now + 2) { bell(p, nextBell); nextBell += p.bellEvery * (0.6 + Math.random() * 0.9) }
  if (p.melody) while (nextMel < now + 2) { phrase(p, nextMel); nextMel += (p.melEvery ?? 20) * (0.7 + Math.random() * 0.7) }
  if (p.amb === 'birds') while (nextBird < now + 2) { bird(nextBird, p.ambGain ?? 0.02); nextBird += 6 + Math.random() * 12 }
}

/** Set what should be heard. `volume` is 0..1. Starts at once where sound is allowed. */
export function setMusic(pack: string, volume: number, allowed: boolean) {
  want = allowed && pack !== 'off' && PACKS[pack] ? volume : 0
  if (want <= 0) {
    if (ctx && playing) { master.gain.cancelScheduledValues(ctx.currentTime); master.gain.setTargetAtTime(0, ctx.currentTime, 0.5); setTimeout(() => { if (want <= 0) { playing = false; clearInterval(timer); amb?.stop(); amb = null; ctx?.suspend().catch(() => {}) } }, 2500) } // asleep, or the reverb goes on working out silence, also behind a game
    return
  }
  if (broken) return
  try { start(pack) } catch (e) { fail(e) }
}
function start(pack: string) {
  const c = boot()
  if (c.state === 'suspended') c.resume().catch(() => {})
  const changed = pack !== packName || !playing
  if (pack !== packName) { quick = true; packName = pack; chordIdx = 0; nextChord = c.currentTime + 0.1; nextBell = c.currentTime + 3; nextMel = c.currentTime + 8; nextBird = c.currentTime + 5 }
  if (changed) startAmb(PACKS[pack])
  if (!playing) { playing = true; nextChord = Math.max(nextChord, c.currentTime + 0.1); nextBell = Math.max(nextBell, c.currentTime + 3); clearInterval(timer); timer = setInterval(tick, 400); tick() }
  master.gain.cancelScheduledValues(c.currentTime)
  // coming out of silence the level is there in about a second; a volume change stays soft
  master.gain.setTargetAtTime(want * 0.9, c.currentTime, changed ? 0.4 : 1.2)
}
/** Music that should play but is held back (no key pressed yet, or the PC slept) goes on. */
export function wakeMusic() { if (playing && ctx && ctx.state !== 'running') ctx.resume().catch(() => {}) }
export const musicReady = () => !!ctx && ctx.state === 'running'
