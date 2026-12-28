// Listens for the hidden gestures. Nothing here runs on the admin or security pages, and nothing
// is ever sent anywhere.
import { hashNow } from "../route.svelte";
import { discover, canShake } from "./found.svelte";
import { greetingFor } from "./days";
import { keys, easter } from "../easter.svelte";
import { toast, calm } from "../ui.svelte";
import { playFilm, savingData } from "../eggs2/play.svelte";
import { t } from "../i18n.svelte";

export const quietPage = () => /^#\/(admin|settings|wrapped|link|signin|register|finish|email)/.test(hashNow());

export function startEggs(signedIn: () => boolean) {
  const open = () => signedIn() && !quietPage();
  const off: (() => void)[] = [];
  const on = <T extends Event>(target: EventTarget, name: string, fn: (e: T) => void, o?: AddEventListenerOptions) => {
    target.addEventListener(name, fn as EventListener, o);
    off.push(() => target.removeEventListener(name, fn as EventListener, o));
  };

  // seven quick taps on a gem: it splits into light and comes together again
  let taps = 0, last = 0;
  on<MouseEvent>(window, "click", (e) => {
    const gem = (e.target as Element).closest?.(".gem-turn, .id-gem, .auth-logo, .top-brand, svg.gem")?.querySelector("svg.gem") ?? (e.target as Element).closest?.("svg.gem");
    if (!gem || !open()) { taps = 0; return; }
    taps = e.timeStamp - last < 600 ? taps + 1 : 1;
    last = e.timeStamp;
    if (taps < 7) return;
    taps = 0;
    // where no film may run, the stone on the page does it itself
    if (!playFilm("gem")) split(gem as SVGElement);
    discover("gem");
  });

  // greetings at midnight, at New Year and on 24 December, once each day
  const greet = () => {
    // not into a running game
    const which = document.visibilityState === "visible" && open() && !hashNow().startsWith("#/play") ? greetingFor(new Date()) : null;
    if (!which) return;
    const stamp = which + new Date().toDateString();
    if (localStorage.getItem("greeted") === stamp) return;
    const hello = t("egg.hello." + which);
    // not now (someone is writing, or in a call): the next round tries again
    if (!playFilm(which, hello)) { if (!savingData()) return; toast(hello); }
    localStorage.setItem("greeted", stamp);
    discover("greet");
  };
  const soon = setTimeout(greet, 2500), often = setInterval(greet, 20000);
  off.push(() => { clearTimeout(soon); clearInterval(often); });

  // three hard shakes
  if (canShake) {
    let hits: number[] = [], rest = 0;
    on<DeviceMotionEvent>(window, "devicemotion", (e) => {
      const a = e.acceleration;
      if (!a || Math.hypot(a.x ?? 0, a.y ?? 0, a.z ?? 0) < 18 || e.timeStamp < rest || !open()) return;
      if (hits.length && e.timeStamp - hits[hits.length - 1] < 180) return;
      hits = [...hits.filter((h) => e.timeStamp - h < 1400), e.timeStamp];
      if (hits.length < 3) return;
      hits = []; rest = e.timeStamp + 20000;
      if (!playFilm("shake") && !calm()) { easter.burst++; setTimeout(() => (easter.burst = 0), 1600); }
      discover("shake");
    });
  }

  // a line for people who look behind the glass
  (window as any).prisma = () => { if (open()) { discover("console"); playFilm("gem"); } return "◆"; };
  console.log("%cObsydyn%c  ◆  prisma()", "font:600 18px system-ui;color:#9fb3ff", "color:#c18bff");

  // the old code works on a controller too
  let frame = 0, held: boolean[] = [];
  const PAD: [number, string][] = [[12, "ArrowUp"], [13, "ArrowDown"], [14, "ArrowLeft"], [15, "ArrowRight"], [1, "b"], [0, "a"]];
  const poll = () => {
    const pad = navigator.getGamepads?.().find(Boolean);
    if (!pad) { frame = 0; return; }
    for (const [i, key] of PAD) {
      const down = !!pad.buttons[i]?.pressed;
      if (down && !held[i] && open() && !hashNow().startsWith("#/play")) keys({ key } as KeyboardEvent);
      held[i] = down;
    }
    frame = requestAnimationFrame(poll);
  };
  on(window, "gamepadconnected", () => { if (!frame) frame = requestAnimationFrame(poll); });
  off.push(() => cancelAnimationFrame(frame));

  return () => off.forEach((f) => f());
}

/** the nine facets fly apart as light and find each other again */
export function split(svg: SVGElement) {
  if (calm()) return;
  for (const p of svg.querySelectorAll<SVGPolygonElement>("polygon:not(.glint)")) {
    const b = p.getBBox(), dx = (b.x + b.width / 2 - 50) * 1.5, dy = (b.y + b.height / 2 - 48) * 1.5;
    p.animate(
      [{ transform: "none", filter: "brightness(1)" }, { transform: `translate(${dx}px, ${dy}px)`, filter: "brightness(2.2) drop-shadow(0 0 6px #9fb3ff)", offset: 0.4 }, { transform: "none", filter: "brightness(1)" }],
      { duration: 1400, easing: "cubic-bezier(0.3, 0, 0.3, 1.2)" },
    );
  }
}
