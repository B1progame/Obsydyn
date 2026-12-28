// Sound made on the spot with WebAudio, calm and quiet. Every pitch is fixed; the chain climbs a scale.
export type Audio = ReturnType<typeof createAudio>;
const SCALE = [392, 440, 523.25, 587.33, 659.25, 783.99, 880, 1046.5]; // G pentatonic, one step per light

export function createAudio() {
  let ctx: AudioContext | null = null, master: GainNode, bed: GainNode, noise: AudioBuffer, on = false;
  let wind: GainNode, windTone: BiquadFilterNode;
  function open() {
    ctx = new AudioContext();
    master = ctx.createGain(); master.gain.value = 0.8;
    master.connect(ctx.createDynamicsCompressor()).connect(ctx.destination);
    // a slow, deep chord behind the flight
    bed = ctx.createGain(); bed.gain.value = 0; bed.connect(master);
    for (const [f, level] of [[98, 0.5], [146.83, 0.3], [196.5, 0.14], [293.66, 0.08]]) {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.frequency.value = f; g.gain.value = level * 0.08;
      o.connect(g).connect(bed); o.start();
    }
    noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const data = noise.getChannelData(0);
    for (let i = 0, s = 12345; i < data.length; i++) { s = (s * 16807) % 2147483647; data[i] = (s / 2147483647) * 2 - 1; }
    const src = ctx.createBufferSource(); src.buffer = noise; src.loop = true;
    windTone = ctx.createBiquadFilter(); windTone.type = "lowpass"; windTone.frequency.value = 300;
    wind = ctx.createGain(); wind.gain.value = 0;
    src.connect(windTone).connect(wind).connect(master); src.start();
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
    src.buffer = noise; band.type = "bandpass"; band.Q.value = 0.9;
    band.frequency.setValueAtTime(from, t); band.frequency.exponentialRampToValueAtTime(to, t + length);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + length * 0.3); g.gain.exponentialRampToValueAtTime(0.0001, t + length);
    src.connect(band).connect(g).connect(master); src.start(t); src.stop(t + length + 0.05);
  }
  return {
    /** call from a tap or key, as browsers ask. Off: nothing is ever opened, so a party keeps its sound. */
    wake(v: boolean) {
      on = v;
      if (!v) { ctx?.suspend().catch(() => {}); return; }
      if (!ctx) open();
      ctx!.resume().catch(() => {});
      bed.gain.setTargetAtTime(1, ctx!.currentTime, 0.8);
    },
    /** more air with more speed, a warmer roar in the atmosphere */
    bed(speed: number, heat: number) {
      const c = live(); if (!c) return;
      const t = c.currentTime;
      wind.gain.setTargetAtTime(0.01 + speed * 0.035 + heat * 0.06, t, 0.2);
      windTone.frequency.setTargetAtTime(220 + speed * 1100 - heat * 500, t, 0.3);
    },
    /** every second light only: a slow rising line, not a rattle */
    mote(chain: number) { if (chain % 2) return; const f = SCALE[(chain / 2 - 1) % SCALE.length]; tone(f, 0, 0.045, 0.5); tone(f * 2, 0.01, 0.01, 0.3); },
    bounce() { tone(196, 0, 0.07, 0.35, "triangle"); },
    close() { air(600, 2600, 0.2, 0.35); tone(1174.66, 0.05, 0.05, 0.7); },
    gate() { air(200, 3200, 0.3, 2.2); [392, 523.25, 659.25, 783.99].forEach((f, i) => tone(f, i * 0.12, 0.07, 1.8)); },
    arrive() { [659.25, 880].forEach((f, i) => tone(f, i * 0.14, 0.05, 1.4)); },
    miss() { tone(220, 0, 0.05, 0.3, "triangle"); },
    best() { [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone(f, i * 0.1, 0.06, 1.2)); },
    dead() { air(1800, 100, 0.25, 0.8); tone(98, 0, 0.2, 0.9, "triangle"); tone(146.83, 0.05, 0.08, 0.7); },
    /** for tests */
    state: () => ctx?.state ?? "none",
    sleep() { ctx?.suspend().catch(() => {}); },
    shut() { ctx?.close().catch(() => {}); ctx = null; },
  };
}
