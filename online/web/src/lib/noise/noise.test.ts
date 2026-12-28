// The switching around the worklet, with stand-ins for the browser: what a sender carries, and when.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const store = new Map<string, string>();
let ua = "Windows", nodes: FakeNode[] = [], contexts: FakeContext[] = [], reply: "ready" | "failed" = "ready", voiceReply: "ready" | "failed" = "ready", rate = 48000, ids = 0;

const track = (kind = "audio") => ({ id: "t" + ++ids, kind, readyState: "live", enabled: true, stop() { this.readyState = "ended"; }, clone() { return track(kind); } }) as any;
class FakeNode {
  port = { onmessage: null as any, postMessage: vi.fn() };
  onprocessorerror: any = null;
  constructor(_?: any, public name = "", public options: any = {}) { nodes.push(this); queueMicrotask(() => this.say({ type: name === "voice" ? voiceReply : reply })); }
  say(data: any) { this.port.onmessage?.({ data }); }
  connect() {}
  disconnect() {}
}
class FakeContext {
  state = "running"; currentTime = 0; sampleRate = rate; closed = false; onstatechange: any = null;
  audioWorklet = { addModule: vi.fn(async () => {}) };
  constructor() { contexts.push(this); }
  resume = vi.fn(async () => {});
  close = vi.fn(async () => { this.closed = true; this.state = "closed"; });
  createMediaStreamSource() { return { connect() {}, disconnect() {} }; }
  createMediaStreamDestination() { const out = track(); return { stream: { getAudioTracks: () => [out] }, channelCount: 2 }; }
}
function peer() {
  const senders: any[] = [];
  const pc = {
    signalingState: "stable", senders,
    getSenders: () => senders,
    addTrack(t: any) {
      if (senders.some((s) => s.track === t)) throw new Error("InvalidAccessError");
      const s = { track: t, replaceTrack: vi.fn(async (next: any) => { s.track = next; }) };
      senders.push(s);
      return s;
    },
  };
  return pc as any;
}

let n: typeof import("./noise");
beforeEach(async () => {
  vi.resetModules();
  store.clear(); nodes = []; contexts = []; reply = voiceReply = "ready"; rate = 48000; ua = "Windows";
  vi.stubGlobal("localStorage", { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) });
  vi.stubGlobal("navigator", { get userAgent() { return ua; }, maxTouchPoints: 0 });
  vi.stubGlobal("AudioContext", FakeContext);
  vi.stubGlobal("AudioWorkletNode", FakeNode);
  vi.stubGlobal("MediaStream", class { constructor(public t: any[]) {} });
  n = await import("./noise");
  n.setNoiseLoader(async () => ({ worklet: "w.js", wasm: new ArrayBuffer(8) }));
  n.setNoiseAccount(() => "u1");
});
afterEach(() => vi.unstubAllGlobals());

describe("strong noise removal in calls", () => {
  it("is off by default and then touches nothing", async () => {
    const pc = peer(), mic = track();
    n.noisePeer(pc);
    const sender = pc.addTrack(mic);
    await n.noiseRefresh();
    expect(sender.track).toBe(mic);
    expect(sender.replaceTrack).not.toHaveBeenCalled();
    expect(contexts).toHaveLength(0);
  });

  it("is switched on and off during a call, on the same sender", async () => {
    const pc = peer(), mic = track();
    n.noisePeer(pc);
    const sender = pc.addTrack(mic);
    await n.setNoise(true);
    expect(sender.track).not.toBe(mic);
    expect(n.rawTrack(sender.track)).toBe(mic);
    expect(n.noiseState()).toBe("active");
    await n.setNoise(false);
    expect(sender.track).toBe(mic);
    expect(mic.readyState).toBe("live");
    expect(contexts[0].closed).toBe(true);
    expect(pc.senders).toHaveLength(1);
  });

  it("is saved per account", async () => {
    await n.setNoise(true);
    expect(n.noiseWanted()).toBe(true);
    n.setNoiseAccount(() => "u2");
    expect(n.noiseWanted()).toBe(false);
  });

  it("starts with the call when it is on, and one microphone to three people is one graph", async () => {
    await n.setNoise(true);
    const mic = track(), pcs = [peer(), peer()];
    for (const pc of pcs) { n.noisePeer(pc); pc.addTrack(mic); }
    await n.noiseRefresh();
    expect(nodes).toHaveLength(1);
    expect(pcs[0].senders[0].track).toBe(pcs[1].senders[0].track);
    expect(pcs[0].senders[0].track).not.toBe(mic);
  });

  it("does not add the same microphone a second time", async () => {
    await n.setNoise(true);
    const pc = peer(), mic = track();
    n.noisePeer(pc);
    const sender = pc.addTrack(mic);
    await n.noiseRefresh();
    expect(pc.addTrack(mic)).toBe(sender);
    expect(pc.senders).toHaveLength(1);
  });

  for (const how of ["failed to load", "overload", "crashed", "wrong sample rate"]) {
    it(`goes back to the plain microphone: ${how}`, async () => {
      if (how === "failed to load") reply = "failed";
      if (how === "wrong sample rate") rate = 44100;
      const pc = peer(), mic = track();
      n.noisePeer(pc);
      const sender = pc.addTrack(mic);
      await n.setNoise(true);
      if (how === "overload") nodes[0].say({ type: "overload" });
      if (how === "crashed") nodes[0].onprocessorerror();
      await n.noiseRefresh();
      expect(sender.track).toBe(mic);
      expect(n.noiseState()).toBe("failed");
      expect(contexts.every((c) => c.closed)).toBe(true);
    });
  }

  it("tries again with the next call after a failure", async () => {
    reply = "failed";
    const first = peer(), end = n.noisePeer(first);
    first.addTrack(track());
    await n.setNoise(true);
    first.signalingState = "closed";
    end();
    await n.noiseRefresh();
    reply = "ready";
    const next = peer();
    n.noisePeer(next);
    const sender = next.addTrack(track());
    await n.noiseRefresh();
    expect(n.noiseState()).toBe("active");
    expect(n.rawTrack(sender.track)).not.toBe(sender.track);
  });

  it("sends the plain microphone while the system holds the audio context", async () => {
    const pc = peer(), mic = track();
    n.noisePeer(pc);
    const sender = pc.addTrack(mic);
    await n.setNoise(true);
    contexts[0].state = "suspended";
    await n.noiseRefresh();
    expect(sender.track).toBe(mic);
    contexts[0].state = "running";
    await n.noiseRefresh();
    expect(sender.track).not.toBe(mic);
  });

  it("closes everything when the call ends", async () => {
    const pc = peer(), mic = track();
    const end = n.noisePeer(pc);
    pc.addTrack(mic);
    await n.setNoise(true);
    const out = pc.senders[0].track;
    pc.signalingState = "closed";
    end();
    await n.noiseRefresh();
    expect(out.readyState).toBe("ended");
    expect(contexts[0].closed).toBe(true);
    expect(nodes[0].port.postMessage).toHaveBeenCalledWith("stop");
  });


  it("a new microphone (device change) gets its own graph and the old one goes", async () => {
    const pc = peer(), mic = track(), next = track();
    n.noisePeer(pc);
    const sender = pc.addTrack(mic);
    await n.setNoise(true);
    await sender.replaceTrack(next);
    mic.stop();
    await n.noiseRefresh();
    expect(n.rawTrack(sender.track)).toBe(next);
    expect(sender.track).not.toBe(next);
    expect(nodes[0].port.postMessage).toHaveBeenCalledWith("stop");
  });
});

describe("on iPhone and iPad: processed only while nothing can go wrong", () => {
  let page: any, session: any, win: any;
  const target = (extra: object) => {
    const on: Record<string, Function[]> = {};
    return {
      ...extra,
      addEventListener: (name: string, run: Function) => (on[name] ??= []).push(run),
      removeEventListener: (name: string, run: Function) => { on[name] = (on[name] ?? []).filter((x) => x !== run); },
      fire: (name: string) => [...(on[name] ?? [])].forEach((run) => run()),
      count: () => Object.values(on).flat().length,
    } as any;
  };
  const sign = (heard = true) => nodes.at(-1)!.say({ type: "alive", heard });
  /** a call with noise removal on, the worklet answering */
  async function running() {
    ua = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)";
    const pc = peer(), mic = track();
    const end = n.noisePeer(pc);
    const sender = pc.addTrack(mic);
    await n.setNoise(true);
    return { pc, mic, sender, end };
  }

  beforeEach(() => {
    vi.useFakeTimers();
    page = target({ visibilityState: "visible" });
    session = target({ state: "active" });
    win = target({});
    vi.stubGlobal("addEventListener", win.addEventListener);
    vi.stubGlobal("removeEventListener", win.removeEventListener);
    vi.stubGlobal("document", page);
    vi.stubGlobal("navigator", { get userAgent() { return ua; }, maxTouchPoints: 5, audioSession: session });
  });
  afterEach(() => vi.useRealTimers());

  it("uses the cleaned copy only once the worklet has heard something", async () => {
    const { sender, mic } = await running();
    expect(sender.track).toBe(mic);
    sign(false);
    await n.noiseRefresh();
    expect(sender.track).toBe(mic);
    sign();
    await n.noiseRefresh();
    expect(n.rawTrack(sender.track)).toBe(mic);
    expect(sender.track).not.toBe(mic);
  });

  for (const how of ["page hidden", "pagehide", "freeze", "interrupted", "context suspended"]) {
    it(`puts the plain microphone back at once: ${how}`, async () => {
      const { sender, mic } = await running();
      sign();
      await n.noiseRefresh();
      expect(sender.track).not.toBe(mic);
      sender.replaceTrack.mockClear();
      if (how === "page hidden") { page.visibilityState = "hidden"; page.fire("visibilitychange"); }
      if (how === "pagehide") win.fire("pagehide");
      if (how === "freeze") page.fire("freeze");
      if (how === "interrupted") { session.state = "interrupted"; session.fire("statechange"); }
      if (how === "context suspended") { contexts[0].state = "suspended"; contexts[0].onstatechange(); }
      // before anything asynchronous could run
      expect(sender.replaceTrack).toHaveBeenNthCalledWith(1, mic);
      sign();
      await n.noiseRefresh();
      expect(sender.track).toBe(mic);
    });
  }

  it("goes back to the cleaned copy when the page is visible and samples arrive again", async () => {
    const { sender, mic } = await running();
    sign();
    await n.noiseRefresh();
    page.visibilityState = "hidden"; page.fire("visibilitychange");
    await vi.advanceTimersByTimeAsync(5000);
    page.visibilityState = "visible"; page.fire("visibilitychange");
    await n.noiseRefresh();
    expect(sender.track).toBe(mic);
    sign();
    await n.noiseRefresh();
    expect(sender.track).not.toBe(mic);
  });

  it("notices a worklet that simply goes quiet, and one that only gets silence", async () => {
    for (const dead of [true, false]) {
      const { sender, mic, end } = await running();
      sign();
      await n.noiseRefresh();
      expect(sender.track).not.toBe(mic);
      for (let t = 0; t < 16; t++) { if (!dead) sign(false); await vi.advanceTimersByTimeAsync(100); if (dead && t === 4) break; }
      expect(sender.track).toBe(mic);
      end();
      await vi.advanceTimersByTimeAsync(500);
      await n.noiseRefresh();
    }
  });

  it("takes its listeners and watchdog away with the last connection", async () => {
    const { end } = await running();
    expect(page.count()).toBeGreaterThan(0);
    end();
    await vi.advanceTimersByTimeAsync(500);
    await n.noiseRefresh();
    expect(page.count() + session.count()).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
    expect(contexts.every((c) => c.closed)).toBe(true);
  });
});

describe("voice effects in the same graph", () => {
  const call = async () => {
    const pc = peer(), mic = track(), end = n.noisePeer(pc);
    const sender = pc.addTrack(mic);
    return { pc, mic, sender, end };
  };
  const live = () => nodes.filter((x) => !x.port.postMessage.mock.calls.some((c: any[]) => c[0] === "stop"));

  it("works without noise removal, switches on the same track, and off is the plain microphone", async () => {
    const { sender, mic } = await call();
    await n.setVoice("deep");
    const out = sender.track;
    expect(out).not.toBe(mic);
    expect(n.voiceLive()).toBe(true);
    expect(nodes.map((x) => x.name)).toEqual(["voice"]);
    sender.replaceTrack.mockClear();
    for (const e of n.EFFECTS) await n.setVoice(e);
    expect(sender.track).toBe(out);
    expect(sender.replaceTrack).not.toHaveBeenCalled();
    expect(nodes).toHaveLength(1);
    await n.setVoice("");
    expect(sender.track).toBe(mic);
    expect(n.voiceLive()).toBe(false);
    expect(contexts.every((c) => c.closed)).toBe(true);
  });

  it("joins noise removal in one context and one graph, and either can go without the other", async () => {
    const { sender, mic } = await call();
    await n.setNoise(true);
    const out = sender.track;
    await n.setVoice("robot");
    expect(sender.track).toBe(out);
    expect(contexts).toHaveLength(1);
    expect(live().map((x) => x.name)).toEqual(["noise", "voice"]);
    await n.setNoise(false);
    expect(sender.track).toBe(out);
    expect(live().map((x) => x.name)).toEqual(["voice"]);
    await n.setNoise(true);
    await n.setVoice("");
    expect(sender.track).toBe(out);
    expect(live().map((x) => x.name)).toEqual(["noise"]);
    await n.setNoise(false);
    expect(sender.track).toBe(mic);
  });

  for (const how of ["does not load", "breaks while running"]) {
    it(`leaves the effect out when it ${how}`, async () => {
      if (how === "does not load") voiceReply = "failed";
      const { sender, mic } = await call();
      await n.setVoice("giant");
      if (how === "breaks while running") { nodes[0].say({ type: "failed" }); await n.noiseRefresh(); }
      expect(sender.track).toBe(mic);
      expect(n.voiceBroken()).toBe(true);
      expect(n.voiceLive()).toBe(false);
    });
  }

  it("a broken noise removal does not take the effect with it", async () => {
    reply = "failed";
    const { sender, mic } = await call();
    await n.setVoice("high");
    await n.setNoise(true);
    expect(sender.track).not.toBe(mic);
    expect(n.noiseState()).toBe("failed");
    expect(n.voiceLive()).toBe(true);
  });

  it("is forgotten after the call unless the person says otherwise; nothing is left after 20 calls", async () => {
    for (let i = 0; i < 20; i++) {
      const { sender, mic, pc, end } = await call();
      await n.setVoice("alien");
      expect(sender.track).not.toBe(mic);
      pc.signalingState = "closed";
      end();
      n.voiceEnd();
      await n.noiseRefresh();
      expect(n.voiceEffect()).toBe("");
    }
    expect(contexts).toHaveLength(20);
    expect(contexts.every((c) => c.closed)).toBe(true);
    expect(live()).toHaveLength(0);
    // remembered when asked for
    const first = await call();
    await n.setVoice("cave");
    n.setVoiceRemember(true);
    first.end();
    n.voiceEnd();
    await n.noiseRefresh();
    const next = await call();
    await n.noiseRefresh();
    expect(n.voiceEffect()).toBe("cave");
    expect(next.sender.track).not.toBe(next.mic);
  });

  it("is off where a parent's switch says so", async () => {
    n.setVoiceAllowed(() => false);
    const { sender, mic } = await call();
    await n.setVoice("deep");
    expect(sender.track).toBe(mic);
    expect(contexts).toHaveLength(0);
  });

  for (const quiet of [false, true]) {
    it(`iPhone in the background: ${quiet ? "silence, because that was chosen" : "the plain voice"}, and the mark follows`, async () => {
      ua = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)";
      const page = { visibilityState: "visible", run: [] as Function[], addEventListener(name: string, f: Function) { if (name === "visibilitychange") this.run.push(f); }, removeEventListener() {} };
      vi.stubGlobal("document", page);
      const { sender, mic } = await call();
      await n.setVoiceQuiet(quiet);
      await n.setVoice("deep");
      nodes[0].say({ type: "alive", heard: true });
      await n.noiseRefresh();
      expect(n.voiceLive()).toBe(true);
      sender.replaceTrack.mockClear();
      page.visibilityState = "hidden";
      page.run.forEach((f) => f());
      const sent = sender.replaceTrack.mock.calls[0][0];
      if (quiet) { expect(sent).not.toBe(mic); expect(sent.enabled).toBe(false); expect(n.rawTrack(sent)).toBe(mic); }
      else expect(sent).toBe(mic);
      await n.noiseRefresh();
      expect(sender.track).toBe(sent);
      expect(n.voiceLive()).toBe(false);
    });
  }
});
