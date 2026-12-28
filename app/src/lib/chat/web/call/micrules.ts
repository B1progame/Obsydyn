// When the microphone is asked for, and when it is not. Kept apart from the browser so it can be tested.

interface Track { readyState: string; muted: boolean }

/** fine: it delivers; wait: the system holds it and may give it back; dead: only a new one helps */
export const health = (track: Track | null | undefined): "fine" | "wait" | "dead" =>
  !track || track.readyState === "ended" ? "dead" : track.muted ? "wait" : "fine";

/** an open one is used again instead of asking: a muted one too, the system gives it back */
export const reusable = <T extends Track>(tracks: (T | null)[]): T | undefined => {
  const live = tracks.filter((x): x is T => !!x && x.readyState === "live");
  return live.find((x) => !x.muted) ?? live[0];
};

/** an iPhone shows its question again for every request without a tap, so there we never ask by ourselves */
export const askAlone = (ios: boolean) => !ios;

/** kept open after a call or a party: only with the person's own switch, in the iPhone app, in front, and only one */
export const keepIt = (s: { wanted: boolean; iosApp: boolean; visible: boolean; othersHeld: number; alreadyKept: boolean; live: boolean }) =>
  s.wanted && s.iosApp && s.visible && !s.othersHeld && !s.alreadyKept && s.live;
