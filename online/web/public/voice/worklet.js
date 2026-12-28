// Voice effects in the audio thread, all of it on the person's own device. Own code; no library and no voice of
// a real person. Pitch is moved with PSOLA: whole periods of the voice are placed closer together or further
// apart, so the formants (what makes a word a word) stay where they are. Whenever something is wrong the input is
// passed on as it is: never silence.
const TINY = 1e-15;

/** overlap-add of pitch periods: ratio moves the pitch, formant the size of the "body", fixed makes it one note */
class Shifter {
  constructor(rate, { ratio = 1, formant = 1, fixed = 0, wobble = 0, wobbleHz = 0 }) {
    this.o = { ratio, formant, fixed, wobble, wobbleHz };
    this.rate = rate;
    this.longest = Math.round(rate / 80); // the deepest voice followed
    this.shortest = Math.round(rate / 500);
    this.delay = Math.round(rate * 0.032); // what this adds: 32 ms
    this.input = new Float32Array(8192);
    this.sum = new Float32Array(8192);
    this.weight = new Float32Array(8192);
    this.written = 0;
    this.period = Math.round(rate / 160);
    this.voiced = false;
    this.marks = [];
    this.at = 0; // next place in the output where a period goes
    this.since = 0;
    this.low = new Float32Array(Math.ceil((this.longest * 3) / 4) + 4);
  }

  x(i) { return i < 0 ? 0 : this.input[i & 8191]; }

  /** how long one period of the voice is just now, and whether there is a voice at all */
  estimate() {
    const low = this.low, n = low.length, start = this.written - n * 4;
    for (let i = 0; i < n; i++) low[i] = (this.x(start + i * 4) + this.x(start + i * 4 + 1) + this.x(start + i * 4 + 2) + this.x(start + i * 4 + 3)) / 4;
    const min = this.shortest >> 2, max = this.longest >> 2, window = n - max - 1;
    const scores = [];
    let best = 0;
    for (let lag = min; lag <= max; lag++) {
      let cross = 0, a = 0, b = 0;
      for (let i = n - window; i < n; i++) { cross += low[i] * low[i - lag]; a += low[i] * low[i]; b += low[i - lag] * low[i - lag]; }
      const r = a > 1e-6 && b > 1e-6 ? cross / Math.sqrt(a * b) : 0;
      scores[lag] = r;
      if (r > best) best = r;
    }
    this.voiced = best > 0.5;
    if (!this.voiced) return;
    // the shortest lag that is nearly as good: not twice the period
    for (let lag = min + 1; lag < max; lag++) {
      if (scores[lag] >= best * 0.88 && scores[lag] >= scores[lag - 1] && scores[lag] >= scores[lag + 1]) { this.period = lag * 4; return; }
    }
  }

  /** how far from here the most energy of one period sits */
  loudest(centre, p) {
    let best = -1, at = 0;
    for (let d = -(p >> 1); d < p >> 1; d += 4) {
      let e = 0;
      for (let k = -24; k <= 24; k += 3) { const v = this.x(centre + d + k); e += v * v * (30 - Math.abs(k)); }
      if (e > best) { best = e; at = d; }
    }
    return at;
  }

  /** where the periods of the input begin: each one is fitted to the one before */
  mark() {
    for (;;) {
      const last = this.marks.length ? this.marks[this.marks.length - 1] : null;
      const p = this.period;
      const guess = last ? last.at + p : this.written - this.delay;
      const reach = this.voiced && last ? p >> 2 : 0;
      if (guess + reach + p > this.written) return;
      let shift = 0;
      if (reach) {
        let best = -Infinity;
        for (let d = -reach; d <= reach; d += 2) {
          let cross = 0, energy = TINY;
          for (let k = -(p >> 1); k < p >> 1; k += 3) { const v = this.x(guess + d + k); cross += v * this.x(last.at + k); energy += v * v; }
          const score = cross / Math.sqrt(energy);
          if (score > best) { best = score; shift = d; }
        }
      }
      if (this.voiced) {
        // a period is cut around its loudest place (where the vocal cords close): cut anywhere else, vowels blur
        const peak = this.loudest(guess, p);
        shift = last && last.voiced ? shift + Math.max(-(p >> 5), Math.min(p >> 5, peak - shift)) : peak;
      }
      this.marks.push({ at: guess + shift, period: p, voiced: this.voiced });
      if (this.marks.length > 48) this.marks.shift();
    }
  }

  process(input, out) {
    const from = this.written - this.delay, n = input.length;
    for (let i = 0; i < n; i++) this.input[(this.written + i) & 8191] = input[i];
    this.written += n;
    if ((this.since += n) >= 384) { this.since = 0; this.estimate(); }
    this.mark();
    const { ratio, formant, fixed, wobble, wobbleHz } = this.o, to = from + n;
    if (this.at < from) this.at = from;
    while (this.at < to + this.longest && this.marks.length) {
      let m = this.marks[this.marks.length - 1];
      for (let i = this.marks.length - 1; i >= 0; i--) {
        if (Math.abs(this.marks[i].at - this.at) > Math.abs(m.at - this.at)) break;
        m = this.marks[i];
      }
      const move = wobble ? ratio * (1 + wobble * Math.sin((2 * Math.PI * wobbleHz * this.at) / this.rate)) : ratio;
      // what has no pitch (s, f, t) is left as it is
      const step = fixed ? this.rate / fixed : m.voiced ? m.period / move : m.period;
      const half = Math.round(Math.min(this.longest, Math.max(m.period / Math.max(1, formant), step * 0.75)));
      const centre = Math.round(this.at), f = m.voiced || fixed ? formant : 1;
      for (let k = -half; k < half; k++) {
        const place = centre + k;
        if (place < from || place < 0) continue;
        const w = 0.5 + 0.5 * Math.cos((Math.PI * k) / half);
        const s = m.at + k * f, i = Math.floor(s), frac = s - i;
        const v = i + 1 < this.written ? this.x(i) * (1 - frac) + this.x(i + 1) * frac : 0;
        this.sum[place & 8191] += w * v;
        this.weight[place & 8191] += w;
      }
      this.at += step;
    }
    for (let i = 0; i < n; i++) {
      const j = (from + i) & 8191;
      if (from + i < 0) { out[i] = 0; continue; }
      out[i] = this.sum[j] / Math.max(1, this.weight[j]);
      this.sum[j] = 0;
      this.weight[j] = 0;
    }
  }
}

class Biquad {
  constructor(rate, type, hz, q) {
    const w = (2 * Math.PI * hz) / rate, c = Math.cos(w), a = Math.sin(w) / (2 * q), a0 = 1 + a;
    const b = type === "low" ? [(1 - c) / 2, 1 - c, (1 - c) / 2] : type === "high" ? [(1 + c) / 2, -(1 + c), (1 + c) / 2] : [a, 0, -a];
    this.b0 = b[0] / a0; this.b1 = b[1] / a0; this.b2 = b[2] / a0;
    this.a1 = (-2 * c) / a0; this.a2 = (1 - a) / a0;
    this.s1 = this.s2 = 0;
  }
  run(x) {
    const y = this.b0 * x + this.s1;
    this.s1 = this.b1 * x - this.a1 * y + this.s2;
    this.s2 = this.b2 * x - this.a2 * y;
    if (Math.abs(this.s1) < TINY) this.s1 = 0;
    if (Math.abs(this.s2) < TINY) this.s2 = 0;
    return y;
  }
}

/** an old walkie-talkie: only the middle of the voice, pushed a little */
class Radio {
  constructor(rate) {
    this.delay = 0;
    this.f = [new Biquad(rate, "high", 450, 0.7), new Biquad(rate, "high", 450, 0.9), new Biquad(rate, "low", 2800, 0.7), new Biquad(rate, "low", 2800, 1.1)];
  }
  process(input, out) {
    for (let i = 0; i < input.length; i++) {
      let v = input[i];
      for (const f of this.f) v = f.run(v);
      out[i] = Math.tanh(v * 5) * 0.3;
    }
  }
}

/** a cave: four walls at different distances, each echo a little duller than the one before */
class Cave {
  constructor(rate) {
    this.delay = 0;
    this.lines = [0.089, 0.127, 0.173, 0.241].map((s) => ({ b: new Float32Array(Math.round(s * rate)), i: 0, soft: 0 }));
  }
  process(input, out) {
    for (let n = 0; n < input.length; n++) {
      let echo = 0;
      for (const l of this.lines) {
        const v = l.b[l.i];
        echo += v;
        l.soft += 0.45 * (v - l.soft);
        const back = input[n] + l.soft * 0.45;
        l.b[l.i] = Math.abs(back) < 1e-6 ? 0 : back;
        l.i = l.i + 1 === l.b.length ? 0 : l.i + 1;
      }
      out[n] = input[n] * 0.8 + echo * 0.22;
    }
  }
}

/** a whisper: the shape of the voice (18 bands) put on noise instead of on the vocal cords */
class Whisper {
  constructor(rate) {
    this.delay = 0;
    this.seed = 9;
    this.up = 1 - Math.exp(-1 / (0.003 * rate));
    this.down = 1 - Math.exp(-1 / (0.016 * rate));
    this.bands = [];
    for (let k = 0; k < 18; k++) {
      const hz = 250 * Math.pow(7500 / 250, k / 17);
      this.bands.push({ hear: new Biquad(rate, "band", hz, 5), say: new Biquad(rate, "band", hz, 5), env: 0, lift: Math.min(2.2, Math.max(0.6, hz / 1400)) });
    }
  }
  process(input, out) {
    for (let n = 0; n < input.length; n++) {
      this.seed = (Math.imul(this.seed, 1664525) + 1013904223) | 0;
      const noise = this.seed / 2147483648;
      let v = 0;
      for (const b of this.bands) {
        const a = Math.abs(b.hear.run(input[n]));
        b.env += (a > b.env ? this.up : this.down) * (a - b.env);
        if (b.env < 1e-7) b.env = 0;
        v += b.say.run(noise) * b.env * b.lift;
      }
      out[n] = v * 6;
    }
  }
}

/** a metal voice: one note, and a short tube around it */
class Robot extends Shifter {
  constructor(rate) {
    super(rate, { fixed: 115 });
    this.tube = new Float32Array(Math.round(rate * 0.0065));
    this.i = 0;
  }
  process(input, out) {
    super.process(input, out);
    for (let n = 0; n < out.length; n++) {
      const v = out[n] + this.tube[this.i] * 0.45;
      this.tube[this.i] = Math.abs(v) < 1e-6 ? 0 : v;
      this.i = this.i + 1 === this.tube.length ? 0 : this.i + 1;
      out[n] = v * 0.7;
    }
  }
}

const EFFECTS = {
  deep: (rate) => new Shifter(rate, { ratio: 0.76, formant: 0.93 }),
  high: (rate) => new Shifter(rate, { ratio: 1.45, formant: 1.1 }),
  giant: (rate) => new Shifter(rate, { ratio: 0.64, formant: 0.8 }),
  robot: (rate) => new Robot(rate),
  alien: (rate) => new Shifter(rate, { ratio: 1.22, formant: 1.18, wobble: 0.11, wobbleHz: 7 }),
  radio: (rate) => new Radio(rate),
  cave: (rate) => new Cave(rate),
  whisper: (rate) => new Whisper(rate),
};

/** the effect that is on, the change to another one without a gap, the same loudness as before, never loud */
class Voice {
  constructor(rate, id) {
    this.rate = rate;
    this.now = EFFECTS[id](rate);
    this.next = null;
    this.warm = 0;
    this.faded = 0;
    this.a = new Float32Array(128);
    this.b = new Float32Array(128);
    this.heard = 0; this.made = 0; // loudness in and out, slowly
    this.gain = 1; this.wanted = 1; this.peak = 0;
  }

  set(id) {
    if (!EFFECTS[id]) return;
    this.next = EFFECTS[id](this.rate);
    this.warm = Math.round(this.rate * 0.045);
    this.faded = 0;
  }

  process(input, out) {
    const n = input.length;
    if (this.a.length !== n) { this.a = new Float32Array(n); this.b = new Float32Array(n); }
    this.now.process(input, this.a);
    if (this.next) {
      this.next.process(input, this.b);
      if (this.warm > 0) this.warm -= n;
      else {
        const long = this.rate * 0.03;
        for (let i = 0; i < n; i++) { const t = Math.min(1, ++this.faded / long); this.a[i] += t * (this.b[i] - this.a[i]); }
        if (this.faded >= long) { this.now = this.next; this.next = null; }
      }
    }
    let x = 0, y = 0;
    for (let i = 0; i < n; i++) { x += input[i] * input[i]; y += this.a[i] * this.a[i]; }
    x /= n; y /= n;
    if (x > 2e-5) { // only while someone speaks
      const k = n / (this.rate * 0.4);
      this.heard += k * (x - this.heard);
      this.made += k * (y - this.made);
      if (this.made > 1e-7) this.wanted = Math.min(3, Math.max(0.4, Math.sqrt(this.heard / this.made)));
    }
    const fall = Math.exp(-1 / (0.12 * this.rate));
    for (let i = 0; i < n; i++) {
      this.gain += (this.wanted - this.gain) * 0.0004;
      let v = this.a[i] * this.gain;
      if (v !== v) throw new Error("not a number");
      this.peak = Math.max(Math.abs(v), this.peak * fall);
      if (this.peak > 0.85) v *= 0.85 / this.peak;
      out[i] = v;
    }
  }
}

class VoiceProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super();
    const o = options.processorOptions;
    this.stopped = false;
    this.voice = null;
    this.alive = !!o.alive;
    this.since = 0; this.second = 0; this.spent = 0;
    this.heard = false;
    this.port.onmessage = ({ data }) => {
      if (data === "stop") this.stopped = true;
      else if (data && data.effect) this.voice?.set(data.effect);
    };
    try {
      this.voice = new Voice(sampleRate, o.effect);
      this.port.postMessage({ type: "ready" });
    } catch (e) { this.fail("failed", e); }
  }

  fail(type, e) {
    this.voice = null;
    this.port.postMessage({ type, message: String((e && e.message) || e || "") });
  }

  process(inputs, outputs) {
    if (this.stopped) return false;
    const out = outputs[0][0], input = inputs[0][0];
    if (this.alive) this.sign(input, out.length);
    if (!this.voice) { if (input) out.set(input); return true; } // bypass
    const start = Date.now();
    try { this.voice.process(input || (this.empty ??= new Float32Array(out.length)), out); } catch (e) {
      this.fail("failed", e);
      if (input) out.set(input);
      return true;
    }
    this.spent += Date.now() - start;
    if ((this.second += out.length) >= sampleRate) {
      this.second = 0;
      this.port.postMessage({ type: "beat", ms: this.spent });
      if (this.spent > 500) this.fail("overload");
      this.spent = 0;
    }
    return true;
  }

  sign(input, length) {
    if (!this.heard && input) for (let k = 0; k < input.length; k++) if (input[k] !== 0) { this.heard = true; break; }
    if ((this.since += length) < 4800) return;
    this.since = 0;
    this.port.postMessage({ type: "alive", heard: this.heard });
    this.heard = false;
  }
}
registerProcessor("voice", VoiceProcessor);
