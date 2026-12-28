// Ringing and dial tone, made here from two soft sine notes: no sound files, always the same pitch.
export const ringOn = () => localStorage.getItem("ringtone") !== "0";
export const setRing = (on: boolean) => (on ? localStorage.removeItem("ringtone") : localStorage.setItem("ringtone", "0"));

let audio: AudioContext | null = null;
let stopCurrent: (() => void) | null = null;
/** nothing rings longer than this, whatever happens to the call */
export const RING_MAX = 70_000;

/** Browsers allow sound only after the person has touched the page once. */
export function unlockSound() {
  const wake = () => {
    if (typeof AudioContext === "undefined") return;
    audio ??= new AudioContext();
    audio.resume().catch(() => {});
  };
  addEventListener("pointerdown", wake, { once: true, capture: true });
  addEventListener("keydown", wake, { once: true, capture: true });
}

function note(at: number, hz: number, length: number, loud: number) {
  const osc = audio!.createOscillator(), gain = audio!.createGain();
  osc.frequency.value = hz;
  gain.gain.setValueAtTime(0, at);
  gain.gain.linearRampToValueAtTime(loud, at + 0.06);
  gain.gain.setValueAtTime(loud, at + Math.max(0.06, length - 0.25));
  gain.gain.linearRampToValueAtTime(0, at + length);
  osc.connect(gain).connect(audio!.destination);
  osc.start(at);
  osc.stop(at + length + 0.05);
  return osc;
}

/** "in": somebody calls me. "out": I wait for the other side. Returns the way to stop. */
export function ring(kind: "in" | "out"): () => void {
  stopCurrent?.();
  const root = document.documentElement;
  if (!ringOn()) return () => {};
  root.dataset.ring = kind;
  let live: OscillatorNode[] = [];
  const play = () => {
    if (kind === "in") navigator.vibrate?.([350, 150, 350]);
    if (!audio || audio.state !== "running") return;
    const t = audio.currentTime + 0.05;
    live = kind === "in" ? [note(t, 659.25, 0.5, 0.11), note(t + 0.28, 880, 0.7, 0.09)] : [note(t, 425, 1, 0.05)];
  };
  audio?.resume().catch(() => {});
  play();
  const id = setInterval(play, kind === "in" ? 2400 : 5000);
  const late = setTimeout(() => stop(), RING_MAX);
  const stop = () => {
    clearInterval(id);
    clearTimeout(late);
    for (const o of live) try { o.stop(); } catch { /* already over */ }
    navigator.vibrate?.(0);
    delete root.dataset.ring;
    if (stopCurrent === stop) stopCurrent = null;
  };
  return (stopCurrent = stop);
}
