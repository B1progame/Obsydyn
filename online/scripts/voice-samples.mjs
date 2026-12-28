// Short sound files, before and after each effect, from a voice computed here (no recording of anybody).
// node scripts/voice-samples.mjs <folder>. Writes files only; nothing is played.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const RATE = 48000, dir = process.argv[2] ?? "voice-samples";
mkdirSync(dir, { recursive: true });

/** syllables with a gliding pitch, five vowels and a few hissing sounds between them */
function voice(seconds) {
  const x = new Float32Array(seconds * RATE), vowels = [[730, 1090, 2440], [270, 2290, 3010], [300, 870, 2240], [530, 1840, 2480], [570, 840, 2410]];
  let phase = 0, seed = 3, last = 0;
  for (let i = 0; i < x.length; i++) {
    const t = i / RATE, s = t * 3.2, inSyl = s % 1, f0 = 128 + 24 * Math.sin(t * 2.3) + 10 * Math.sin(t * 6.1);
    phase += (2 * Math.PI * f0) / RATE;
    if (t % 2.6 > 2.2) continue;
    const [a, b, c] = vowels[Math.floor(s) % 5];
    let v = 0;
    for (let h = 1; h * f0 < 4500; h++) v += (1 / (1 + ((h * f0 - a) / 90) ** 2) + 0.5 / (1 + ((h * f0 - b) / 120) ** 2) + 0.25 / (1 + ((h * f0 - c) / 180) ** 2) + 0.01) * Math.sin(h * phase);
    seed = (Math.imul(seed, 1664525) + 1013904223) | 0;
    const white = seed / 2147483648, hiss = white - last;
    last = white;
    const sharp = Math.floor(s) % 3 === 1 && inSyl < 0.18 ? hiss * 0.07 * Math.sin((Math.PI * inSyl) / 0.18) : 0;
    x[i] = v * Math.sin(Math.PI * Math.min(1, inSyl / 0.88)) ** 1.4 * 0.2 + sharp;
  }
  return x;
}
function wav(name, x) {
  const b = Buffer.alloc(44 + x.length * 2);
  b.write("RIFF", 0); b.writeUInt32LE(36 + x.length * 2, 4); b.write("WAVEfmt ", 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(RATE, 24); b.writeUInt32LE(RATE * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write("data", 36); b.writeUInt32LE(x.length * 2, 40);
  for (let i = 0; i < x.length; i++) b.writeInt16LE(Math.max(-32767, Math.min(32767, Math.round(x[i] * 32767))), 44 + i * 2);
  writeFileSync(join(dir, name + ".wav"), b);
}

const source = readFileSync(new URL("../web/public/voice/worklet.js", import.meta.url), "utf8");
const clean = voice(6);
wav("0-vorher", clean);
["deep", "high", "giant", "robot", "alien", "radio", "cave", "whisper"].forEach((id, n) => {
  let Processor;
  new Function("AudioWorkletProcessor", "registerProcessor", "sampleRate", source)(class { port = { postMessage() {} }; }, (_, C) => (Processor = C), RATE);
  const node = new Processor({ processorOptions: { effect: id } }), out = new Float32Array(clean.length);
  for (let i = 0; i + 128 <= clean.length; i += 128) node.process([[clean.subarray(i, i + 128)]], [[out.subarray(i, i + 128)]]);
  wav(`${n + 1}-${id}`, out);
});
console.log("9 files in " + dir);
