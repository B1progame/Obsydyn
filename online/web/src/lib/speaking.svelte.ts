// Who is talking right now, measured from the sound itself. Nothing is recorded or sent anywhere.
export const speaking = $state<Record<string, boolean>>({});

let audio: AudioContext | null = null;
let timer: ReturnType<typeof setInterval> | undefined;
const probes = new Map<string, { analyser: AnalyserNode; source: MediaStreamAudioSourceNode; data: Uint8Array; until: number }>();

function sample() {
  const now = Date.now();
  for (const [key, p] of probes) {
    p.analyser.getByteTimeDomainData(p.data as Uint8Array<ArrayBuffer>);
    let sum = 0;
    for (const v of p.data) sum += ((v - 128) / 128) ** 2;
    if (Math.sqrt(sum / p.data.length) > 0.035) p.until = now + 450; // the hold keeps the light from flickering between words
    const on = now < p.until;
    if (!!speaking[key] !== on) speaking[key] = on;
  }
}

/** Watch one stream under a name; returns the way to stop. A stream without sound is ignored. */
export function listen(key: string, stream: MediaStream): () => void {
  if (typeof AudioContext === "undefined" || !stream.getAudioTracks().length) return () => {};
  audio ??= new AudioContext();
  audio.resume().catch(() => {});
  const source = audio.createMediaStreamSource(stream), analyser = audio.createAnalyser();
  analyser.fftSize = 512;
  source.connect(analyser);
  const probe = { analyser, source, data: new Uint8Array(analyser.fftSize), until: 0 };
  probes.set(key, probe);
  timer ??= setInterval(sample, 120);
  return () => {
    source.disconnect();
    if (probes.get(key) === probe) probes.delete(key);
    delete speaking[key];
    if (!probes.size) { clearInterval(timer); timer = undefined; }
  };
}
