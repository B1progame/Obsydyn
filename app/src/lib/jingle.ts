import { nightGain } from './night.svelte'
// The start jingle: a soft low "do", then a resonant "dum" that opens and rings out into a warm reverb.
// About 3 seconds, made with Web Audio like the music and the interface sounds. Fixed notes and a fixed
// reverb: it sounds the same on every start, nothing random.
import { gs, pv } from './state.svelte'

/** Length of the whole thing in seconds, tail included. The music waits this long before it comes in. */
export const JINGLE_SECS = 3.4

const hz = (m: number) => 440 * Math.pow(2, (m - 69) / 12)
// D major, a rising fifth: D3 "do", A3 "dum", with E4 and A4 above the dum, a high D5 shimmer after it
const DO = 50, DUM = 57

/** A reverb tail without randomness: the same smooth noise every time. */
function tail(c: BaseAudioContext, secs = 2.8) {
  const len = Math.floor(c.sampleRate * secs), b = c.createBuffer(2, len, c.sampleRate)
  for (let ch = 0; ch < 2; ch++) {
    const d = b.getChannelData(ch); let s = 12345 + ch * 777, lp = 0
    for (let i = 0; i < len; i++) {
      s = (s * 1664525 + 1013904223) >>> 0
      lp += ((s / 2147483648 - 1) - lp) * 0.35 // a little darker than white noise
      d[i] = lp * Math.pow(1 - i / len, 2.4)
    }
  }
  return b
}

/** Builds the jingle on any audio context (live or offline) from time 0, into `out`. `level` is 0..1. */
export function buildJingle(c: BaseAudioContext, out: AudioNode, level: number, at = 0.05) {
  const master = c.createGain(); master.gain.value = level * 0.26
  const comp = c.createDynamicsCompressor(); comp.threshold.value = -18; comp.ratio.value = 2.5; comp.knee.value = 20; comp.attack.value = 0.02; comp.release.value = 0.4
  const verb = c.createConvolver(); verb.buffer = tail(c)
  const wet = c.createGain(); wet.gain.value = 0.5
  const wlp = c.createBiquadFilter(); wlp.type = 'lowpass'; wlp.frequency.value = 3200
  const dry = c.createGain(); dry.gain.value = 0.8
  dry.connect(master); verb.connect(wlp); wlp.connect(wet); wet.connect(master); master.connect(comp); comp.connect(out)

  // one voice: two slightly detuned oscillators through a low-pass that opens, with an exponential fall
  const voice = (midi: number, t: number, len: number, vol: number, wave: OscillatorType, open: [number, number], q = 0.7, rise = 0.03, det = 5) => {
    const f = c.createBiquadFilter(); f.type = 'lowpass'; f.Q.value = q
    f.frequency.setValueAtTime(open[0], t); f.frequency.exponentialRampToValueAtTime(open[1], t + Math.min(len * 0.45, 0.9))
    const g = c.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + rise); g.gain.exponentialRampToValueAtTime(0.0003, t + len)
    f.connect(g); g.connect(dry); g.connect(verb)
    for (const d of [-det, det]) { const o = c.createOscillator(); o.type = wave; o.frequency.value = hz(midi); o.detune.value = d; const og = c.createGain(); og.gain.value = 0.5; o.connect(og); og.connect(f); o.start(t); o.stop(t + len + 0.05) }
  }

  const dum = at + 0.56
  // "do": low, round and short
  voice(DO, at, 0.9, 0.5, 'triangle', [500, 900], 0.5, 0.025)
  voice(DO - 12, at, 0.7, 0.28, 'sine', [400, 400])
  // "dum": the same note family, opening up, long ring
  voice(DUM, dum, 2.5, 0.5, 'triangle', [420, 2400], 3.2, 0.05)
  voice(DUM - 12, dum, 2.2, 0.32, 'sine', [400, 400], 0.7, 0.05)
  voice(DUM + 7, dum + 0.04, 2.1, 0.17, 'sine', [900, 1800], 0.7, 0.12)
  voice(DUM + 12, dum + 0.08, 1.9, 0.1, 'sine', [900, 1800], 0.7, 0.2)
  // a small bell above, as the dum settles
  voice(DUM + 17, dum + 0.5, 1.6, 0.06, 'sine', [3000, 3000], 0.7, 0.02, 2)
}

/** Whether the start sound is switched on in Settings. */
export const startupSoundOn = () => gs('startup_sound', 'true') !== 'false'

let ctx: AudioContext | null = null
/** Plays the jingle if Settings allow it. Resolves to false when the browser still blocks sound
 *  (no key or click yet), so the caller can try again at the first input. Never throws. */
export async function playStartup(): Promise<boolean> {
  if (!startupSoundOn()) return true
  const level = parseFloat(pv('vol_ui', '0.6')) * parseFloat(pv('vol_main', '0.8')) * nightGain()
  if (!(level > 0.01)) return true // muted: nothing to wait for
  try {
    ctx ??= new AudioContext()
    if (ctx.state !== 'running') await Promise.race([ctx.resume().catch(() => {}), new Promise(r => setTimeout(r, 200))])
    if (ctx.state !== 'running') return false
    buildJingle(ctx, ctx.destination, Math.min(1, level / 0.48))
    return true
  } catch { return true }
}
