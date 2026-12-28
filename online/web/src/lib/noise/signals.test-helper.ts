// Synthetic sound for the offline measurements: speech-like syllables, fan noise, keyboard clicks. Seeded.
export const RATE = 48000;
export function rng(seed = 1) { return () => ((seed = (Math.imul(seed, 1664525) + 1013904223) | 0) >>> 0) / 4294967296; }

/** harmonics of a gliding voice pitch, shaped by three formants, in syllables with pauses; int16-free, -1..1 */
export function speech(seconds: number): Float32Array {
  const out = new Float32Array(Math.round(seconds * RATE));
  const vowels = [[730, 1090, 2440], [270, 2290, 3010], [300, 870, 2240], [530, 1840, 2480], [570, 840, 2410]];
  let phase = 0;
  for (let i = 0; i < out.length; i++) {
    const t = i / RATE;
    if (t < 1 || t % 3 > 2.2) continue; // noise alone first, and a pause in every 3 s
    const syl = Math.floor(t * 4), inSyl = t * 4 - syl;
    const f0 = 115 + 25 * Math.sin(t * 2.1) + 12 * Math.sin(t * 7.3);
    phase += (2 * Math.PI * f0) / RATE;
    const env = Math.sin(Math.PI * Math.min(1, inSyl / 0.85)) ** 2;
    const [a, b, c] = vowels[syl % vowels.length];
    let v = 0;
    for (let h = 1; h * f0 < 4000; h++) {
      const f = h * f0;
      const gain = 1 / (1 + ((f - a) / 90) ** 2) + 0.5 / (1 + ((f - b) / 110) ** 2) + 0.25 / (1 + ((f - c) / 160) ** 2) + 0.01;
      v += gain * Math.sin(h * phase);
    }
    out[i] = v * env * 0.18;
  }
  return out;
}

export function fan(length: number): Float32Array {
  const r = rng(7), out = new Float32Array(length);
  let low = 0;
  for (let i = 0; i < length; i++) {
    low += 0.12 * ((r() * 2 - 1) - low);
    out[i] = low * 0.22 + 0.012 * Math.sin((2 * Math.PI * 100 * i) / RATE) + (r() * 2 - 1) * 0.006;
  }
  return out;
}

export function keyboard(length: number): Float32Array {
  const r = rng(23), out = new Float32Array(length);
  for (let at = 2000; at < length; at += Math.round(RATE * (0.11 + r() * 0.22)))
    for (let k = 0; k < 600 && at + k < length; k++) out[at + k] += (r() * 2 - 1) * 0.35 * Math.exp(-k / 90);
  return out;
}

/** the delay (samples) at which `out` follows `ref` best, and the signal-to-everything-else ratio there */
export function snr(ref: Float32Array, out: Float32Array, maxDelay = 2400): { db: number; delay: number } {
  let best = 0, delay = 0;
  const from = RATE, to = ref.length - maxDelay;
  for (let d = 0; d <= maxDelay; d++) {
    let xy = 0;
    for (let i = from; i < to; i += 3) xy += ref[i] * out[i + d];
    if (xy > best) { best = xy; delay = d; }
  }
  let xy = 0, xx = 0, yy = 0;
  for (let i = from; i < to; i++) { const x = ref[i], y = out[i + delay]; xy += x * y; xx += x * x; yy += y * y; }
  const wanted = (xy * xy) / xx;
  return { db: 10 * Math.log10(wanted / Math.max(yy - wanted, 1e-12)), delay };
}

export const rms = (x: Float32Array, from: number, to: number) => {
  let s = 0;
  for (let i = from; i < to; i++) s += x[i] * x[i];
  return Math.sqrt(s / (to - from));
};
