// What the server's page may do, for the Linux shell (the Windows one holds the same rules in rules.rs).

/** `scheme://host[:port]` of an https page (http for this computer only, in a test run). */
export function originOf(url, dev = false) {
  let u;
  try { u = new URL(url); } catch { return null; }
  const local = u.hostname === "localhost" || u.hostname === "127.0.0.1";
  if (!(u.protocol === "https:" || (dev && local && u.protocol === "http:"))) return null;
  return u.username || u.password ? null : u.origin;
}
export const sameServer = (url, saved, dev) => !!saved && originOf(url, dev) === saved;

export const mailStep = (url) => {
  try {
    const u = new URL(url);
    return u.protocol === "https:" && !u.username && u.pathname.startsWith("/__/auth/") && /^[a-z0-9-]+\.firebaseapp\.com$/.test(u.host);
  } catch { return false; }
};

export const webLink = (url) => /^https?:\/\//i.test(url);

/** what the server's page is allowed to ask for; everything else is refused */
export const ALLOWED = new Set(["media", "notifications", "display-capture", "clipboard-sanitized-write", "clipboard-read", "fullscreen"]);

export function newer(a, b) {
  const parts = (v) => {
    const [core, pre] = v.split(/-(.*)/s);
    const nums = (s) => s.split(".").map(Number).filter((n) => !Number.isNaN(n));
    return [nums(core), [pre === undefined ? 1 : 0], nums(pre ?? "")];
  };
  const [x, y] = [parts(a), parts(b)];
  for (let i = 0; i < 3; i++) for (let j = 0; j < Math.max(x[i].length, y[i].length); j++) {
    const d = (x[i][j] ?? -1) - (y[i][j] ?? -1);
    if (d) return d > 0;
  }
  return false;
}

/** Decides which pages may load in the window of the server. A pasted sign-in mail opens its step once, while it loads. */
export function gate(saved, dev) {
  let mail = false;
  return {
    mail: (v) => { mail = !!v; },
    loaded: () => { mail = false; },
    stops(target, mainFrame) {
      if (mainFrame === false || sameServer(target, saved(), dev)) return false;
      if (mail && mailStep(target)) { mail = false; return false; }
      return true;
    },
  };
}

/** Whether a finished load really shows the server: Electron also reports one after a failed load (its error page). */
export function loadWatch() {
  let failed = false;
  return {
    started: (mainFrame, sameDocument) => { if (mainFrame && !sameDocument) failed = false; },
    /** true: show the offline page (-3 is a load that was only given up) */
    failed: (mainFrame, code) => {
      if (!mainFrame || code === -3) return false;
      return (failed = true);
    },
    finished: () => !failed,
  };
}

/** What a screen share sends: behind the Wayland portal the person has chosen already, everywhere else they are asked. */
export async function shareSource(sources, portal, ask) {
  if (!sources.length) return null;
  if (portal) return sources[0];
  const i = await ask(sources);
  return i == null ? null : sources[i] ?? null;
}
