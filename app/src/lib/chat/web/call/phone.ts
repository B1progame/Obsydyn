// What a phone does to a web page: it puts it to sleep, takes the microphone away, and drops connections
// without saying so. What can be done against that is gathered here. None of it is guaranteed by iOS.
import { isIos } from "./platform";

const inBrowser = typeof document !== "undefined";

/** Runs when the page comes back to the front, with the time it was away. */
export function onReturn(fn: (awayMs: number) => void) {
  if (!inBrowser) return;
  let left = 0;
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") left = Date.now();
    else fn(left ? Date.now() - left : 0);
  });
}

/** Safari 16.4+: says that this page records and plays at once, like a call, not like a video. */
export function audioSession(inCall: boolean) {
  const session = (navigator as { audioSession?: { type: string } }).audioSession;
  if (!session) return;
  try { session.type = inCall ? "play-and-record" : "auto"; } catch { /* not allowed here */ }
}

/** why the microphone stopped: the iPhone's lock screen or another app in front, or something else */
export type Pause = "" | "locked" | "system";
export const pauseReason = (): Pause => (isIos() && document.visibilityState === "hidden" ? "locked" : "system");

/** Tells when the system mutes the microphone (not our own mute button, which only disables the track). */
export function watchPause(stream: MediaStream, changed: (paused: boolean) => void): () => void {
  const tracks = stream.getAudioTracks();
  const off = () => changed(true), on = () => changed(false);
  for (const t of tracks) {
    t.addEventListener("mute", off);
    t.addEventListener("unmute", on);
  }
  return () => {
    for (const t of tracks) {
      t.removeEventListener("mute", off);
      t.removeEventListener("unmute", on);
    }
  };
}

const silent = (stream: MediaStream | null) => !!stream?.getAudioTracks().some((t) => t.muted || t.readyState === "ended");
/** After coming back: does the microphone have to be asked for again? The system gives a muted one back by itself
 *  a moment later, and asking too early would only bring up the iPhone's question once more. */
export async function micDead(stream: MediaStream | null, wait = 3000): Promise<boolean> {
  for (const end = Date.now() + wait; silent(stream) && stream!.getAudioTracks().every((t) => t.readyState === "live") && Date.now() < end; ) await new Promise((r) => setTimeout(r, 200));
  return silent(stream);
}
