// Sound made on the spot with WebAudio. Every caught star plays a note of the running harmony; a longer
// chain adds voices. Every pitch is fixed, nothing is random.
export type Audio = ReturnType<typeof createAudio>;
// four chords that lead into one another: Am9, Fmaj7, Cmaj7, G6
const CHORDS = [[220, 261.63, 329.63, 493.88], [174.61, 261.63, 329.63, 440], [261.63, 329.63, 392, 493.88], [196, 246.94, 329.63, 392]];

export function createAudio() {
  let ctx: AudioContext | null = null, master: GainNode, bed: GainNode, pad: OscillatorNode[] = [], noise: AudioBuffer, on = false, note = 0;

  function open() {
    ctx = new AudioContext();
    master = ctx.createGain(); master.gain.value = 0.8;
    master.connect(ctx.createDynamicsCompressor()).connect(ctx.destination);
    bed = ctx.createGain(); bed.gain.value = 0; bed.connect(master);
    pad = CHORDS[0].map((f, i) => {
      const o = ctx!.createOscillator(), g = ctx!.createGain();
      o.type = i ? "sine" : "triangle"; o.frequency.value = f / 2; g.gain.value = [0.045, 0.026, 0.02, 0.012][i];
      o.connect(g).connect(bed); o.start();
      return o;
    });
    noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const data = noise.getChannelData(0);
    for (let i = 0, s = 54321; i < data.length; i++) { s = (s * 16807) % 2147483647; data[i] = (s / 2147483647) * 2 - 1; }
  }
  const live = () => (on && ctx && ctx.state === "running" ? ctx : null);
  function tone(f: number, at: number, peak: number, length: number, type: OscillatorType = "sine") {
    const c = live(); if (!c) return;
    const o = c.createOscillator(), g = c.createGain(), t = c.currentTime + at;
    o.type = type; o.frequency.value = f;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + length);
    o.connect(g).connect(master); o.start(t); o.stop(t + length + 0.05);
  }
  function air(from: number, to: number, peak: number, length: number) {
    const c = live(); if (!c) return;
    const src = c.createBufferSource(), band = c.createBiquadFilter(), g = c.createGain(), t = c.currentTime;
    src.buffer = noise; band.type = "bandpass"; band.Q.value = 0.8;
    band.frequency.setValueAtTime(from, t); band.frequency.exponentialRampToValueAtTime(to, t + length);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + length * 0.3); g.gain.exponentialRampToValueAtTime(0.0001, t + length);
    src.connect(band).connect(g).connect(master); src.start(t); src.stop(t + length + 0.05);
  }
  const chordOf = (stars: number) => CHORDS[Math.floor(stars / 4) % CHORDS.length];
  return {
    /** call from a tap or key, as browsers ask. Off: nothing is ever opened, so a party keeps its sound. */
    wake(v: boolean) {
      on = v;
      if (!v) { ctx?.suspend().catch(() => {}); return; }
      if (!ctx) open();
      ctx!.resume().catch(() => {});
      bed.gain.setTargetAtTime(1, ctx!.currentTime, 1);
    },
    catch(stars: number, chain: number) {
      const chord = chordOf(stars), f = chord[note++ % chord.length] * 2, c = live();
      if (c) chord.forEach((v, i) => pad[i].frequency.setTargetAtTime(v / 2, c.currentTime, 0.35));
      tone(f, 0, 0.1 + chain * 0.006, 0.9); tone(f / 2, 0, 0.05, 0.6, "triangle");
      if (chain >= 3) tone(f * 1.5, 0.05, 0.035, 0.8);
      if (chain >= 5) tone(f * 2, 0.1, 0.028, 0.9);
      if (chain >= 7) tone(f * 3, 0.15, 0.012, 0.8);
    },
    release(perfect: boolean, chain: number) {
      air(500, 1600, 0.05, 0.3);
      if (perfect) { const f = [880, 987.77, 1046.5, 1174.66, 1318.51, 1567.98, 1760, 2093][Math.min(8, chain) - 1]; tone(f, 0.02, 0.05, 0.5); tone(f * 1.5, 0.07, 0.022, 0.4); }
    },
    ring(golden: boolean) { tone(1318.51, 0, 0.05, 0.6); tone(1975.53, 0.07, 0.035, 0.7); if (golden) [1567.98, 1975.53, 2637].forEach((f, i) => tone(f, 0.15 + i * 0.09, 0.03, 0.9)); },
    close() { air(900, 2600, 0.08, 0.25); },
    /** a pad sings a note of the running chord, the strong one two */
    pad(kind: number) { const c = CHORDS[0]; tone(c[1] * 2, 0, 0.09, 0.7, "triangle"); tone(c[2] * 2, 0.07, 0.06, 0.8); if (kind) tone(c[3] * 2, 0.14, 0.05, 0.9); if (kind > 1) tone(c[0] * 4, 0.21, 0.04, 1); air(400, 2400, 0.06, 0.4); },
    glass() { [2093, 2637, 3135.96].forEach((f, i) => tone(f, i * 0.035, 0.028, 0.35)); air(3000, 900, 0.07, 0.3); },
    net() { tone(130.81, 0, 0.14, 0.5, "triangle"); tone(261.63, 0.03, 0.05, 0.4); },
    best() { [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone(f, i * 0.1, 0.06, 1.2)); },
    dead() { air(1200, 90, 0.14, 1.1); [220, 174.61, 130.81].forEach((f, i) => tone(f, i * 0.14, 0.09, 1.2, "triangle")); },
    /** the storm behind: a low roll of thunder, the nearer the fuller */
    rumble(near: number) { air(160, 45, 0.05 + near * 0.09, 1.3); tone(65.41, 0, 0.04 + near * 0.07, 1.3, "triangle"); tone(98, 0.12, 0.02 + near * 0.04, 1, "triangle"); },
    /** for tests */
    state: () => ctx?.state ?? "none",
    sleep() { ctx?.suspend().catch(() => {}); },
    shut() { ctx?.close().catch(() => {}); ctx = null; },
  };
}
