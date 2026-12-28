// The very file the browser loads (public/voice/worklet.js), run here without a browser.
// @ts-ignore tests run in node; the page project has no node types
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { RATE, rms, speech } from "../noise/signals.test-helper";

const source = readFileSync(new URL("../../../public/voice/worklet.js", import.meta.url), "utf8");
function load(effect: string, rate = RATE, alive = false) {
  const sent: any[] = [];
  let made: any;
  class Base { port = { postMessage: (m: any) => sent.push(m), onmessage: null as any }; }
  new Function("AudioWorkletProcessor", "registerProcessor", "sampleRate", source)(Base, (_: string, c: any) => (made = c), rate);
  const node = new made({ processorOptions: { effect, alive } });
  return { node, sent };
}
function run(node: any, input: Float32Array): Float32Array {
  const out = new Float32Array(input.length - (input.length % 128));
  for (let i = 0; i < out.length; i += 128) node.process([[input.subarray(i, i + 128)]], [[out.subarray(i, i + 128)]]);
  return out;
}

/** a steady vowel: harmonics of f0 shaped by two formants */
function vowel(f0: number, seconds = 2, rate = RATE, level = 0.2): Float32Array {
  const out = new Float32Array(Math.round(seconds * rate));
  const part: [number, number][] = [];
  for (let h = 1; h * f0 < 4000; h++) part.push([h * f0, 1 / (1 + ((h * f0 - 730) / 90) ** 2) + 0.5 / (1 + ((h * f0 - 1090) / 110) ** 2) + 0.02]);
  for (let i = 0; i < out.length; i++) { let v = 0; for (const [f, g] of part) v += g * Math.sin((2 * Math.PI * f * i) / rate); out[i] = v * level; }
  return out;
}
/** the pitch of the last part, by autocorrelation */
function pitch(x: Float32Array, rate = RATE): number {
  const from = x.length - Math.round(rate * 0.6), n = Math.round(rate * 0.4), scores: number[] = [];
  const min = Math.round(rate / 450), max = Math.round(rate / 55);
  let best = 0;
  for (let lag = min; lag <= max; lag++) {
    let c = 0, a = 0, b = 0;
    for (let i = from; i < from + n; i += 2) { c += x[i] * x[i - lag]; a += x[i] ** 2; b += x[i - lag] ** 2; }
    scores[lag] = c / Math.sqrt(a * b + 1e-20);
    best = Math.max(best, scores[lag]);
  }
  for (let lag = min + 1; lag < max; lag++) if (scores[lag] > best * 0.9 && scores[lag] >= scores[lag - 1] && scores[lag] >= scores[lag + 1]) return rate / lag;
  return 0;
}
const ALL = ["deep", "high", "giant", "robot", "alien", "radio", "cave", "whisper"];
const peak = (x: Float32Array) => x.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
const db = (a: number, b: number) => 20 * Math.log10(a / b);

describe("voice effects", () => {
  for (const id of ALL) {
    it(`${id}: a clean, level matched sound; silence stays silence; nothing gets loud`, () => {
      const clean = speech(9);
      const { node, sent } = load(id);
      expect(sent[0]).toMatchObject({ type: "ready" });
      const out = run(node, clean);
      expect(out.every((v) => Number.isFinite(v))).toBe(true);
      expect(peak(out)).toBeLessThanOrEqual(0.851);
      const level = db(rms(out, RATE * 3, out.length), rms(clean, RATE * 3, out.length));
      console.log(`${id}: level ${level.toFixed(1)} dB, peak ${peak(out).toFixed(2)}`);
      expect(Math.abs(level)).toBeLessThan(4);
      // silence in, silence out (the cave rings for a moment first)
      const after = run(node, new Float32Array(RATE * 6));
      expect(peak(after.subarray(RATE * 5))).toBeLessThan(1e-4);
      expect(peak(run(load(id).node, new Float32Array(RATE)))).toBe(0);
      // shouting into it stays under the ceiling too
      const loud = run(load(id).node, vowel(140, 1, RATE, 1.5).map((v) => Math.max(-1, Math.min(1, v))));
      expect(peak(loud)).toBeLessThanOrEqual(0.851);
    });
  }

  for (const [id, ratio] of [["deep", 0.76], ["high", 1.45], ["giant", 0.64]] as const) {
    it(`${id}: the pitch moves by ${ratio}`, () => {
      for (const f0 of [110, 160, 220]) {
        const got = pitch(run(load(id).node, vowel(f0)));
        console.log(`${id} ${f0} Hz -> ${got.toFixed(1)} Hz (wanted ${(f0 * ratio).toFixed(1)})`);
        expect(Math.abs(got / (f0 * ratio) - 1)).toBeLessThan(0.04);
      }
    });
  }

  it("keeps the vowel: the formants stay near where they were", () => {
    const strongest = (x: Float32Array, f0: number) => {
      let best = 0, at = 0;
      for (let h = Math.ceil(400 / f0); h * f0 < 980; h++) {
        let re = 0, im = 0;
        for (let i = RATE; i < RATE * 1.5; i++) { re += x[i] * Math.cos((2 * Math.PI * h * f0 * i) / RATE); im += x[i] * Math.sin((2 * Math.PI * h * f0 * i) / RATE); }
        const p = Math.hypot(re, im);
        if (p > best) { best = p; at = h * f0; }
      }
      return at;
    };
    for (const [id, ratio, formant] of [["deep", 0.76, 0.93], ["high", 1.45, 1.1], ["giant", 0.64, 0.8]] as const) {
      const got = strongest(run(load(id).node, vowel(110)), 110 * ratio);
      console.log(`${id}: first formant ${got.toFixed(0)} Hz (was 730, meant ${(730 * formant).toFixed(0)})`);
      expect(Math.abs(got - 730 * formant)).toBeLessThan(110 * ratio);
    }
  });

  it("robot: one note, whatever is said", () => {
    for (const f0 of [110, 220]) expect(Math.abs(pitch(run(load("robot").node, vowel(f0))) / 115 - 1)).toBeLessThan(0.04);
  });

  it("works at the rates Bluetooth gives on an iPhone", () => {
    for (const rate of [44100, 24000, 16000]) {
      const got = pitch(run(load("deep", rate).node, vowel(160, 2, rate)), rate);
      expect(Math.abs(got / (160 * 0.76) - 1)).toBeLessThan(0.05);
    }
  });

  it("adds little delay", () => {
    for (const id of ALL) {
      const node = load(id).node, x = new Float32Array(RATE);
      // a short burst of a vowel after silence: when does it come out?
      x.set(vowel(150, 0.25), RATE / 2);
      const out = run(node, x);
      let at = RATE / 2 - 2000;
      while (at < out.length && Math.abs(out[at]) < 0.02) at++;
      const ms = ((at - RATE / 2) / RATE) * 1000;
      console.log(`${id}: first sound ${ms.toFixed(1)} ms after the input`);
      expect(ms).toBeLessThan(40);
    }
  });

  it("changes the effect while running without a gap", () => {
    const { node } = load("deep"), x = vowel(150, 8);
    const out = new Float32Array(x.length - (x.length % 128));
    const order = ALL.concat(ALL, ALL).slice(1, 21);
    let k = 0;
    for (let i = 0; i < out.length; i += 128) {
      if (i > RATE && i % (128 * 110) === 0 && k < 20) node.port.onmessage({ data: { effect: order[k++] } });
      node.process([[x.subarray(i, i + 128)]], [[out.subarray(i, i + 128)]]);
    }
    expect(k).toBe(20);
    let quietest = 1;
    for (let i = RATE; i + 960 <= out.length; i += 960) quietest = Math.min(quietest, rms(out, i, i + 960));
    console.log(`quietest 20 ms while switching 20 times: ${quietest.toFixed(4)}`);
    expect(quietest).toBeGreaterThan(0.005);
    expect(peak(out)).toBeLessThanOrEqual(0.851);
  });

  it("says when it cannot go on, and passes the voice through", () => {
    const { node, sent } = load("deep");
    node.voice.process = () => { throw new Error("broken"); };
    const out = run(node, vowel(150, 0.1));
    expect(sent.some((m) => m.type === "failed")).toBe(true);
    expect(peak(out)).toBeGreaterThan(0.01);
  });

  it("gives the sign of life an iPhone waits for, and stops when told", () => {
    const { node, sent } = load("radio", RATE, true);
    run(node, vowel(150, 0.5));
    expect(sent.filter((m) => m.type === "alive" && m.heard).length).toBeGreaterThanOrEqual(4);
    node.port.onmessage({ data: "stop" });
    expect(node.process([[]], [[new Float32Array(128)]])).toBe(false);
  });
});
