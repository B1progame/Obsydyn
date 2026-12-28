// All sound is made on the spot: the engine, the wind, the guns, the lock tone and a restrained score.
// Pitches follow the flying, never chance.
export interface Heard { speed: number; boost: boolean; g: number; low: number; lock: number; warn: boolean; firing: boolean; intensity: number; storm: boolean; others: { d: number; closing: number; side: number }[] }
export type Audio = ReturnType<typeof createAudio>;

// D minor, B flat, F, C: one chord every two bars
const CHORDS = [[146.83, 174.61, 220], [116.54, 146.83, 174.61], [130.81, 174.61, 220], [130.81, 164.81, 196]];
const BEAT = 60 / 96;

export function createAudio() {
  let ctx: AudioContext | null = null, on = false;
  let master: GainNode, fx: GainNode, music: GainNode, noise: AudioBuffer;
  let engine: GainNode, whine: OscillatorNode, whine2: OscillatorNode, roarTone: BiquadFilterNode, roar: GainNode, burner: GainNode, wind: GainNode, windTone: BiquadFilterNode, rainBed: GainNode, lockGain: GainNode, lockOsc: OscillatorNode;
  let passes: { gain: GainNode; tone: BiquadFilterNode; pan: StereoPannerNode }[] = [];
  let next = 0, beat = 0, gunAt = 0, beepAt = 0;

  const loop = (to: AudioNode, type: BiquadFilterType, f: number, q = 0.7) => {
    const src = ctx!.createBufferSource(), filter = ctx!.createBiquadFilter(), gain = ctx!.createGain();
    src.buffer = noise; src.loop = true; filter.type = type; filter.frequency.value = f; filter.Q.value = q; gain.gain.value = 0;
    src.connect(filter).connect(gain).connect(to); src.start();
    return { filter, gain };
  };
  function open() {
    ctx = new AudioContext();
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16; comp.ratio.value = 6;
    master = ctx.createGain(); master.gain.value = 0.75; master.connect(comp).connect(ctx.destination);
    fx = ctx.createGain(); fx.connect(master);
    music = ctx.createGain(); music.gain.value = 0.75; music.connect(master);
    noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const data = noise.getChannelData(0);
    for (let i = 0, s = 24680; i < data.length; i++) { s = (s * 16807) % 2147483647; data[i] = (s / 2147483647) * 2 - 1; }
    engine = ctx.createGain(); engine.gain.value = 0; engine.connect(fx);
    const r = loop(engine, "lowpass", 420, 0.9); roarTone = r.filter; roar = r.gain;
    burner = loop(engine, "lowpass", 150, 2.5).gain;
    const w = loop(fx, "bandpass", 900, 0.5); wind = w.gain; windTone = w.filter;
    rainBed = loop(fx, "highpass", 3200).gain;
    const turbine = ctx.createGain(); turbine.gain.value = 0.011; turbine.connect(engine);
    whine = ctx.createOscillator(); whine2 = ctx.createOscillator();
    whine.type = "sawtooth"; whine2.type = "sine";
    const soft = ctx.createBiquadFilter(); soft.type = "lowpass"; soft.frequency.value = 2600;
    whine.connect(soft).connect(turbine); whine2.connect(turbine); whine.start(); whine2.start();
    passes = [0, 1].map(() => {
      const pan = ctx!.createStereoPanner(); pan.connect(fx);
      const l = loop(pan, "bandpass", 500, 1.1);
      return { gain: l.gain, tone: l.filter, pan };
    });
    lockGain = ctx.createGain(); lockGain.gain.value = 0; lockGain.connect(fx);
    lockOsc = ctx.createOscillator(); lockOsc.type = "sine"; lockOsc.frequency.value = 1180; lockOsc.connect(lockGain); lockOsc.start();
  }
  const live = () => (on && ctx && ctx.state === "running" ? ctx : null);
  function tone(f: number, at: number, peak: number, length: number, type: OscillatorType = "sine", to: AudioNode = fx, attack = 0.01, cut = 0) {
    const c = ctx!, o = c.createOscillator(), g = c.createGain();
    o.type = type; o.frequency.value = f;
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(peak, at + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, at + length);
    if (cut) { const l = c.createBiquadFilter(); l.type = "lowpass"; l.frequency.value = cut; o.connect(l).connect(g).connect(to); }
    else o.connect(g).connect(to);
    o.start(at); o.stop(at + length + 0.05);
  }
  function burst(at: number, from: number, to: number, peak: number, length: number, type: BiquadFilterType = "lowpass") {
    const c = ctx!, src = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    src.buffer = noise; f.type = type;
    f.frequency.setValueAtTime(from, at); f.frequency.exponentialRampToValueAtTime(to, at + length);
    g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(peak, at + Math.min(0.02, length * 0.3)); g.gain.exponentialRampToValueAtTime(0.0001, at + length);
    src.connect(f).connect(g).connect(master); src.start(at); src.stop(at + length + 0.05);
  }
  /** writes the score a little ahead: pads, a low pulse, strings that press on as the race does */
  function score(c: AudioContext, intensity: number) {
    if (next < c.currentTime) next = c.currentTime + 0.05;
    while (next < c.currentTime + 0.25) {
      const chord = CHORDS[Math.floor(beat / 8) % CHORDS.length], step = beat % 8;
      if (step === 0) {
        for (const f of chord) tone(f, next, 0.028, BEAT * 8.4, "sawtooth", music, 1.6, 700 + intensity * 900);
        tone(chord[0] / 2, next, 0.09, BEAT * 8, "triangle", music, 0.6);
      }
      if (intensity > 0.15 && (step % 2 === 0 || intensity > 0.7)) { tone(chord[0] / 2, next, 0.1 * intensity, BEAT * 0.7, "sine", music); burst(next, 180, 50, 0.07 * intensity, 0.22); }
      if (intensity > 0.35) for (let k = 0; k < 2; k++) tone(chord[[0, 2, 1, 2][(beat * 2 + k) % 4]] * 2, next + (k * BEAT) / 2, 0.026 * intensity, BEAT * 0.42, "sawtooth", music, 0.015, 1600);
      if (intensity > 0.75 && step === 4) tone(chord[2] * 2, next, 0.035, BEAT * 3.6, "triangle", music, 0.5);
      next += BEAT; beat++;
    }
  }
  return {
    wake(v: boolean) {
      on = v;
      if (!v) { ctx?.suspend().catch(() => {}); return; }
      if (!ctx) open();
      ctx!.resume().catch(() => {});
    },
    /** every frame while racing */
    update(h: Heard) {
      const c = live(); if (!c) return;
      const t = c.currentTime, fast = Math.max(0, Math.min(1.4, (h.speed - 140) / 180));
      engine.gain.setTargetAtTime(1, t, 0.3);
      roar.gain.setTargetAtTime(0.16 + fast * 0.08 + (h.boost ? 0.1 : 0), t, 0.15);
      roarTone.frequency.setTargetAtTime(260 + fast * 420 + (h.boost ? 500 : 0), t, 0.25);
      burner.gain.setTargetAtTime(h.boost ? 0.42 : 0.04, t, 0.12);
      whine.frequency.setTargetAtTime(310 + fast * 380, t, 0.3);
      whine2.frequency.setTargetAtTime((310 + fast * 380) * 2.01, t, 0.3);
      wind.gain.setTargetAtTime(0.02 + fast * 0.07 + Math.max(0, h.g - 2) * 0.03 + h.low * 0.05, t, 0.1);
      windTone.frequency.setTargetAtTime(500 + fast * 900 + h.g * 120, t, 0.2);
      rainBed.gain.setTargetAtTime(h.storm ? 0.035 : 0, t, 0.5);
      passes.forEach((p, i) => {
        const o = h.others[i], near = o ? Math.max(0, 1 - o.d / 420) : 0;
        p.gain.gain.setTargetAtTime(near * near * 0.34, t, 0.08);
        // the doppler: higher while it comes, lower once it has gone by
        if (o) { p.tone.frequency.setTargetAtTime(430 * Math.max(0.45, Math.min(2.2, 340 / Math.max(140, 340 - o.closing * 3))), t, 0.06); p.pan.pan.setTargetAtTime(Math.max(-0.8, Math.min(0.8, o.side)), t, 0.1); }
      });
      if (h.firing && t >= gunAt) { gunAt = t + 0.055; burst(t, 2600, 300, 0.16, 0.07); tone(92, t, 0.06, 0.05, "square"); }
      // the lock: beeps that close up into one held tone
      if (h.lock >= 1) lockGain.gain.setTargetAtTime(0.028, t, 0.01);
      else {
        lockGain.gain.setTargetAtTime(0, t, 0.02);
        if (h.lock > 0.02 && t >= beepAt) { beepAt = t + 0.26 - h.lock * 0.18; tone(1180, t, 0.035, 0.06); }
      }
      if (h.warn && t >= beepAt) { beepAt = t + 0.34; tone(660, t, 0.06, 0.12, "triangle"); tone(520, t + 0.13, 0.06, 0.14, "triangle"); }
      score(c, h.intensity);
    },
    /** between races: only the score, quietly */
    idle() {
      const c = live(); if (!c) return;
      const t = c.currentTime;
      for (const g of [engine.gain, wind.gain, rainBed.gain, lockGain.gain, ...passes.map((p) => p.gain.gain)]) g.setTargetAtTime(0, t, 0.4);
      score(c, 0.1);
    },
    boom(near: number) { const c = live(); if (!c || near <= 0.02) return; const t = c.currentTime; burst(t, 1800, 60, 0.5 * near, 1.3); tone(58, t, 0.3 * near, 0.8, "triangle", master); },
    missile() { const c = live(); if (c) burst(c.currentTime, 500, 4200, 0.2, 0.9, "bandpass"); },
    flare() { const c = live(); if (c) for (let i = 0; i < 3; i++) burst(c.currentTime + i * 0.07, 3200, 900, 0.09, 0.18, "bandpass"); },
    hit() { const c = live(); if (c) { burst(c.currentTime, 5000, 700, 0.3, 0.14); tone(196, c.currentTime, 0.14, 0.2, "triangle", master); } },
    gate() { const c = live(); if (!c) return; const t = c.currentTime; tone(880, t, 0.05, 0.5); tone(1318.51, t + 0.06, 0.035, 0.6); },
    miss() { const c = live(); if (!c) return; const t = c.currentTime; tone(233.08, t, 0.08, 0.35, "triangle"); tone(174.61, t + 0.12, 0.08, 0.45, "triangle"); },
    count(go: boolean) { const c = live(); if (c) tone(go ? 880 : 440, c.currentTime, 0.1, go ? 0.7 : 0.18); },
    thunder() { const c = live(); if (c) { burst(c.currentTime + 0.5, 420, 40, 0.45, 2.6); burst(c.currentTime + 0.9, 200, 35, 0.3, 2.2); } },
    finish(won: boolean) { const c = live(); if (!c) return; (won ? [293.66, 369.99, 440, 587.33] : [293.66, 349.23, 440]).forEach((f, i) => tone(f, c.currentTime + i * 0.16, 0.07, 2.2, "triangle", master, 0.05)); },
    state: () => ctx?.state ?? "none",
    sleep() { ctx?.suspend().catch(() => {}); },
    shut() { ctx?.close().catch(() => {}); ctx = null; },
  };
}
