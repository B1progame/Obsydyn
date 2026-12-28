// RNNoise in the audio thread: the microphone comes in 128 samples at a time and is cleaned in frames of 480
// (10 ms at 48 kHz). Whenever something is wrong the input is passed on as it is: never silence.
const FRAME = 480;
const SIZE = 3840; // a multiple of 480 and of 128
const PRIME = 448; // 480 - gcd(480, 128): the least that never runs dry

function engine(bytes) {
  let memory, heap;
  const view = () => (heap && heap.buffer === memory.buffer ? heap : (heap = new Float32Array(memory.buffer)));
  const { exports } = new WebAssembly.Instance(new WebAssembly.Module(bytes), {
    a: {
      a: (size) => { try { memory.grow(Math.ceil((size - memory.buffer.byteLength) / 65536)); return 1; } catch { return 0; } },
      b: (to, from, n) => { new Uint8Array(memory.buffer).copyWithin(to, from, from + n); },
    },
  });
  // the minified export names of this very build (noise/README.md says how to check them after an update)
  const { c, d: init, e: malloc, f: free, h: create, i: destroy, j: processFrame } = exports;
  memory = c;
  init();
  const state = create(0);
  const at = malloc(FRAME * 4);
  if (!state || !at) throw new Error("no memory");
  return {
    frame(samples) {
      const i = at >> 2;
      let h = view();
      for (let k = 0; k < FRAME; k++) h[i + k] = samples[k] * 32768;
      processFrame(state, at, at);
      h = view();
      for (let k = 0; k < FRAME; k++) samples[k] = h[i + k] / 32768;
    },
    close() { destroy(state); free(at); },
  };
}

class Noise extends AudioWorkletProcessor {
  constructor(options) {
    super();
    this.input = new Float32Array(FRAME);
    this.filled = 0;
    this.ring = new Float32Array(SIZE);
    this.read = 0;
    this.write = PRIME;
    this.frames = 0;
    this.spent = 0;
    this.stopped = false;
    // iPhone and iPad: a sign of life ten times a second, and whether anything at all comes in
    this.alive = !!options.processorOptions.alive;
    this.since = 0;
    this.heard = false;
    this.port.onmessage = (e) => { if (e.data === "stop") this.end(); };
    try {
      this.engine = engine(options.processorOptions.wasm);
      this.port.postMessage({ type: "ready" });
    } catch (e) { this.fail("failed", e); }
  }

  fail(type, e) {
    this.engine = null;
    this.port.postMessage({ type, message: String((e && e.message) || e || "") });
  }

  end() {
    try { this.engine?.close(); } catch { /* gone anyway */ }
    this.engine = null;
    this.stopped = true;
  }

  process(inputs, outputs) {
    if (this.stopped) return false;
    const out = outputs[0][0];
    const channels = inputs[0];
    if (this.alive) this.sign(channels[0], out.length);
    if (!this.engine) { // bypass
      for (const o of outputs[0]) if (channels[0]) o.set(channels[0]);
      return true;
    }
    // first all of the block in, then all of it out: that is what makes PRIME enough
    for (let k = 0; k < out.length; k++) {
      // no input block (the microphone delivers nothing just now) counts as silence
      this.input[this.filled++] = channels[0] ? channels[0][k] : 0;
      if (this.filled === FRAME) {
        this.filled = 0;
        if (!this.clean()) { if (channels[0]) out.set(channels[0]); return true; }
      }
    }
    for (let k = 0; k < out.length; k++) {
      out[k] = this.ring[this.read];
      this.read = (this.read + 1) % SIZE;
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

  clean() {
    const start = Date.now(); // coarse, but right on average over many frames
    try { this.engine.frame(this.input); } catch (e) { this.fail("failed", e); return false; }
    this.spent += Date.now() - start;
    for (let k = 0; k < FRAME; k++) {
      const v = this.input[k];
      if (v !== v) { this.fail("failed", "not a number"); return false; }
      this.ring[this.write] = v;
      this.write = (this.write + 1) % SIZE;
    }
    if (++this.frames % 100 === 0) { // once a second
      // 100 frames are 1000 ms of sound: more than 500 ms of work means this device cannot keep up
      this.port.postMessage({ type: "beat", ms: this.spent });
      if (this.spent > 500) { this.fail("overload"); return false; }
      this.spent = 0;
    }
    return true;
  }
}
registerProcessor("noise", Noise);
