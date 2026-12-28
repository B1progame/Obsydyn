// The very files the browser loads (public/noise), run here without a browser.
// @ts-ignore tests run in node; the page project has no node types
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { RATE, fan, keyboard, rms, snr, speech } from "./signals.test-helper";

const root = new URL("../../../public/noise/", import.meta.url);

function load(wasm: ArrayBuffer | null) {
  const sent: any[] = [];
  let made: any;
  class Base { port = { postMessage: (m: any) => sent.push(m), onmessage: null as any }; }
  new Function("AudioWorkletProcessor", "registerProcessor", "sampleRate", readFileSync(new URL("worklet.js", root), "utf8"))(Base, (_: string, c: any) => (made = c), RATE);
  const node = new made({ processorOptions: { wasm } });
  return { node, sent };
}
const wasm = () => new Uint8Array(readFileSync(new URL("rnnoise.wasm", root))).buffer;

function run(node: any, input: Float32Array): Float32Array {
  const out = new Float32Array(input.length);
  for (let i = 0; i + 128 <= input.length; i += 128) node.process([[input.subarray(i, i + 128)]], [[out.subarray(i, i + 128)]]);
  return out;
}

describe("noise worklet", () => {
  const clean = speech(12);
  const noises = { fan: fan(clean.length), keys: keyboard(clean.length) };

  for (const [name, noise] of Object.entries(noises)) {
    it(`takes ${name} noise out and keeps the voice`, () => {
      const mix = clean.map((v, i) => v + noise[i]);
      const { node, sent } = load(wasm());
      expect(sent[0]).toMatchObject({ type: "ready" });
      const out = run(node, mix);
      const before = snr(clean, mix), after = snr(clean, out);
      // 0.3 s to 1 s is noise alone
      const quiet = 20 * Math.log10(rms(out, RATE * 0.3, RATE * 0.95) / rms(mix, RATE * 0.3, RATE * 0.95));
      console.log(`${name}: SNR ${before.db.toFixed(1)} -> ${after.db.toFixed(1)} dB, noise alone ${quiet.toFixed(1)} dB, delay ${((after.delay / RATE) * 1000).toFixed(1)} ms`);
      expect(after.db).toBeGreaterThan(before.db);
      expect(quiet).toBeLessThan(-20);
      expect(after.delay).toBeLessThanOrEqual(1500);
    });
  }

  it("never leaves a gap: every block is filled, whatever the frame border does", () => {
    const { node } = load(wasm());
    const tone = new Float32Array(RATE * 2).map((_, i) => 0.3 * Math.sin((2 * Math.PI * 220 * i) / RATE));
    const out = run(node, tone);
    for (let i = RATE; i + 480 < out.length; i += 480) expect(rms(out, i, i + 480)).toBeGreaterThan(0.001);
  });

  it("puts every sample back exactly once, 448 samples later", () => {
    const { node } = load(wasm());
    node.engine.frame = () => {}; // the frames go through untouched: what is left is the buffering
    const ramp = new Float32Array(128 * 200).map((_, i) => (i + 1) / 65536);
    const out = run(node, ramp);
    expect([...out]).toEqual([...new Float32Array(448), ...ramp.subarray(0, ramp.length - 448)]);
  });

  it("silence stays silence (mute)", () => {
    const { node } = load(wasm());
    expect(rms(run(node, new Float32Array(RATE)), 0, RATE)).toBeLessThan(1e-4);
  });

  it("passes the plain microphone through when the wasm file is broken", () => {
    const { node, sent } = load(new Uint8Array([1, 2, 3]).buffer);
    expect(sent[0]).toMatchObject({ type: "failed" });
    const tone = new Float32Array(1280).map((_, i) => 0.3 * Math.sin(i / 7));
    expect([...run(node, tone)]).toEqual([...tone]);
  });

  it("survives a block without input", () => {
    const { node } = load(wasm());
    const out = new Float32Array(128);
    expect(node.process([[]], [[out]])).toBe(true);
  });

  it("stops when told to", () => {
    const { node } = load(wasm());
    node.port.onmessage({ data: "stop" });
    expect(node.process([[]], [[new Float32Array(128)]])).toBe(false);
  });
});
