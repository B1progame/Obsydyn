// Sound made on the spot with WebAudio. Every pitch is fixed; the flow adds voices, never randomness.
export type Audio = ReturnType<typeof createAudio>;
const STEPS = [440, 493.88, 554.37, 659.25, 739.99, 880, 987.77, 1108.73, 1318.51, 1479.98]; // A major pentatonic
const PAD = [[110, "sine", 0.05], [164.81, "sine", 0.035], [220, "triangle", 0.02], [277.18, "sine", 0.018], [329.63, "triangle", 0.012], [659.25, "sine", 0.008]] as const;

export function createAudio() {
  let ctx: AudioContext | null = null, master: GainNode, pad: GainNode[] = [], wind: GainNode, windTone: BiquadFilterNode, noise: AudioBuffer;
  let enabled = false;

  function open() {
    ctx = new AudioContext();
    master = ctx.createGain(); master.gain.value = 0.9;
    const comp = ctx.createDynamicsCompressor();
    master.connect(comp).connect(ctx.destination);
    pad = PAD.map(([f, type]) => {
      const o = ctx!.createOscillator(), g = ctx!.createGain();
      o.type = type; o.frequency.value = f; g.gain.value = 0;
      o.connect(g).connect(master); o.start();
      return g;
    });
    noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const data = noise.getChannelData(0);
    for (let i = 0, s = 22222; i < data.length; i++) { s = (s * 16807) % 2147483647; data[i] = (s / 2147483647) * 2 - 1; }
    const src = ctx.createBufferSource(); src.buffer = noise; src.loop = true;
    windTone = ctx.createBiquadFilter(); windTone.type = "lowpass"; windTone.frequency.value = 300;
    wind = ctx.createGain(); wind.gain.value = 0;
    src.connect(windTone).connect(wind).connect(master); src.start();
  }
  const live = () => (enabled && ctx && ctx.state === "running" ? ctx : null);

  function tone(f: number, at: number, peak: number, length: number, type: OscillatorType = "sine") {
    const c = live(); if (!c) return;
    const o = c.createOscillator(), g = c.createGain(), t = c.currentTime + at;
    o.type = type; o.frequency.value = f;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + length);
    o.connect(g).connect(master); o.start(t); o.stop(t + length + 0.05);
  }
  function burst(from: number, to: number, peak: number, length: number) {
    const c = live(); if (!c) return;
    const src = c.createBufferSource(), band = c.createBiquadFilter(), g = c.createGain(), t = c.currentTime;
    src.buffer = noise; band.type = "bandpass"; band.Q.value = 1.2;
    band.frequency.setValueAtTime(from, t); band.frequency.exponentialRampToValueAtTime(to, t + length);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + length * 0.25); g.gain.exponentialRampToValueAtTime(0.0001, t + length);
    src.connect(band).connect(g).connect(master); src.start(t); src.stop(t + length + 0.05);
  }

  return {
    /** call from a tap or key, as browsers ask */
    wake(on: boolean) {
      enabled = on;
      if (!on) { ctx?.suspend().catch(() => {}); return; }
      if (!ctx) open();
      ctx!.resume().catch(() => {});
    },
    /** the bed under the game: more voices with more flow, more air with more speed */
    bed(level: number, speed: number, playing: boolean) {
      const c = live(); if (!c) return;
      const t = c.currentTime;
      pad.forEach((g, i) => g.gain.setTargetAtTime(playing && i <= level ? PAD[i][2] : i === 0 ? 0.02 : 0, t, 0.5));
      wind.gain.setTargetAtTime(playing ? 0.012 + speed * 0.03 : 0, t, 0.2);
      windTone.frequency.setTargetAtTime(250 + speed * 1400, t, 0.3);
    },
    gate(flow: number, pure: boolean) {
      const f = STEPS[Math.min(STEPS.length - 1, (flow - 1) % STEPS.length)];
      tone(f, 0, 0.11, 0.45);
      tone(f * 2, 0.012, 0.035, 0.3);
      if (pure) tone(f * 1.5, 0.07, 0.06, 0.55);
    },
    near() { burst(700, 3200, 0.16, 0.32); },
    miss() { tone(220, 0, 0.05, 0.25, "triangle"); },
    stage() { [440, 554.37, 659.25, 880].forEach((f, i) => tone(f, i * 0.09, 0.05, 1.1)); },
    crash() {
      burst(2600, 120, 0.4, 0.7);
      tone(110, 0, 0.18, 0.7, "triangle");
      [1318.51, 987.77, 1479.98, 739.99].forEach((f, i) => tone(f, 0.02 + i * 0.045, 0.035, 0.35));
    },
    sleep() { ctx?.suspend().catch(() => {}); },
    close() { ctx?.close().catch(() => {}); ctx = null; },
  };
}
