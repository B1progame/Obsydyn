// What the connecting picture shows. Every state comes from something that really happened.
export type LinkState = "searching" | "asking" | "waiting" | "joined" | "off" | "refused" | "timeout" | "error";

export const TEXT: Record<LinkState, string> = {
  searching: "pcl.search", asking: "pcl.ask", waiting: "pcl.wait", joined: "pcl.joined",
  off: "pcl.off", refused: "link.denied", timeout: "pcl.late", error: "pcl.error",
};

/** how long the success part takes: the first time in a visit, and every time after */
export const FULL_MS = 900, SHORT_MS = 400;
/** My PC still loading after this long: say what to do */
export const SLOW_MS = 12_000;

/** null: nothing to show (no PC shared yet, the page explains that itself) */
export function myPcState(s: { loaded: boolean; failed: boolean; slow: boolean; pc?: { online: boolean } }): LinkState | null {
  if (!s.loaded) return s.failed ? "error" : s.slow ? "timeout" : "searching";
  if (!s.pc) return null;
  return s.pc.online ? "joined" : "off";
}

/** the picture itself, fetched when a page first wants it; without it (offline) the page does without */
export const picture: { it?: typeof import("./PcLink.svelte").default } = {};
export const loadPicture = () => import("./PcLink.svelte").then((m) => (picture.it = m.default), () => undefined);

const SEEN = "pclink";
export const successMs = (store: Pick<Storage, "getItem"> | undefined = globalThis.sessionStorage): number =>
  store?.getItem(SEEN) ? SHORT_MS : FULL_MS;
export const seen = (store: Pick<Storage, "setItem"> | undefined = globalThis.sessionStorage) => store?.setItem(SEEN, "1");

/** After the yes: asks until the other device is really connected. Returns the stop function. */
export function watchJoin(pub: string, o: {
  look: () => Promise<{ pub: string; online?: boolean }[]>;
  joined: () => void;
  late: () => void;
  every?: number; lateAfter?: number; giveUp?: number;
}): () => void {
  const { every = 2000, lateAfter = 40_000, giveUp = 5 * 60_000 } = o;
  let timer: ReturnType<typeof setTimeout>, waited = 0, stopped = false, told = false;
  const stop = () => { stopped = true; clearTimeout(timer); };
  const ask = async () => {
    let there = false;
    try { there = (await o.look()).some((d) => d.pub === pub && d.online === true); } catch { /* offline just now: ask again */ }
    if (stopped) return;
    if (there) { stop(); return o.joined(); }
    if (!told && waited >= lateAfter) { told = true; o.late(); }
    if (waited >= giveUp) return stop();
    // late: less often, but a PC switched on now is still noticed
    const next = told ? every * 3 : every;
    waited += next;
    timer = setTimeout(ask, next);
  };
  timer = setTimeout(ask, 300);
  return stop;
}
