// The game loop: one button held or not, the simulation in fixed steps, effects, one drawing per frame.
import { dayKey } from "../flow/course";
import { STEP, TRACK, bot, dailySeed, jump, mult, newRun, score, step, type Event, type Run } from "./sim";
import { build, makeFrame, place, screenOf, type Particle, type V3, type View } from "./scene";
import { createRenderer } from "./gl";
import { createRenderer2d } from "./render2d";
import { createAudio } from "./audio";
import { load, keep, type Mode } from "./best";
import { padMenu } from "../game/padmenu";

export type Hud = {
  phase: "title" | "play" | "over"; paused: boolean; mode: Mode; score: number; mult: number; charge: number;
  motes: number; closes: number; worlds: number; world: number; topChain: number; gate: boolean; missed: number;
  best: number; newBest: boolean; cause: Run["cause"]; seed: number; flat: boolean;
};
export type Orbit = ReturnType<typeof createOrbit>;
type Renderer = { resize(w: number, h: number): void; draw(f: ReturnType<typeof makeFrame>): void; dispose(lose?: boolean): void; kind: string };

/** the same switch as in the other games */
const SOUND_KEY = "play.sound";
export const soundOn = () => localStorage.getItem(SOUND_KEY) === "1";

export function createOrbit(canvas: HTMLCanvasElement, root: HTMLElement, onHud: (h: Hud) => void, given?: number) {
  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  let renderer: Renderer | null = createRenderer(canvas) ?? createRenderer2d(canvas);
  const audio = createAudio(), frame = makeFrame();
  let mode: Mode = given === undefined ? "daily" : "friend", phase: Hud["phase"] = "title", paused = false, held = false, locked = false, muted = false;
  let day = dayKey(), seed = 0, run: Run, best = 0, newBest = false, serial = 0, missed = 0, auto = false;
  let time = 0, overAt = 0, slow = 1, acc = 0, last = 0, raf = 0, gone = false, aspect = 1;
  let view: View;
  const events: Event[] = [];

  const seedFor = (m: Mode) => (m === "friend" ? given! : m === "daily" ? dailySeed((day = dayKey())) : (Date.now() + ++serial * 7919) % 2147483647);
  function reset(s: number) {
    seed = s; run = newRun(s);
    acc = 0; slow = 1; newBest = false; missed = 0;
    view = { run, time, calm: motion.matches, aspect, cam: { h: run.h, roll: 0, shake: 0 }, trail: [], parts: [], flash: 0, ripple: 1, rippleAt: [0.5, 0.5], dead: false };
  }
  const wake = () => audio.wake(soundOn() && !muted);
  function start(m: Mode = mode) {
    mode = m;
    reset(seedFor(m));
    best = load(mode, day);
    phase = "play"; paused = false;
    wake(); emit();
  }
  function menu(m: Mode = mode) {
    mode = m; phase = "title"; paused = false;
    release();
    reset(seedFor(m === "endless" ? "daily" : m));
    best = load(mode, day);
    audio.sleep(); emit();
  }
  function pause() {
    if (phase !== "play" || paused) return;
    paused = true; release(); audio.sleep(); emit();
  }
  function resume() {
    if (!paused || held) return;
    paused = false; slow = 0.3; // eases back in, so nobody is thrown into the ground
    wake(); emit();
  }
  /** an incoming call: stop and wait */
  function hold(v: boolean) { held = v; if (v) pause(); }
  /** a party or a call is running: not a sound from here, so theirs stays as it is */
  function mute(v: boolean) { muted = v; if (v) audio.wake(false); }

  // ---------- effects ----------
  function spark(n: number, at: V3, col: V3, power: number, size: number, life: number, shard = false) {
    if (view.calm) n = Math.ceil(n / 4);
    for (let i = 0; i < n; i++) {
      // a fixed spiral spreads them evenly, no dice needed
      const a = i * 2.39996, r = Math.sqrt((i + 0.5) / n) * power;
      view.parts.push({ x: at[0], y: at[1], z: at[2], vx: Math.cos(a) * r, vy: Math.sin(a) * r, vz: (((i * 7) % 11) - 5) * power * 0.12, life: life * (0.6 + ((i * 13) % 10) / 25), max: life, size, col, shard });
    }
    if (view.parts.length > 320) view.parts.splice(0, view.parts.length - 320);
  }
  const buzz = (ms: number) => { try { if (!view.calm && !muted && navigator.userActivation?.hasBeenActive) navigator.vibrate?.(ms); } catch { /* not there */ } };

  function handle(e: Event) {
    const quiet = phase !== "play", me: V3 = [0, run.h, 0], rim = frame.rim as unknown as V3;
    if (e.type === "mote") {
      spark(7, place(0.6, e.h), [rim[0] * 1.4 + 0.5, rim[1] * 1.4 + 0.5, rim[2] * 1.4 + 0.5], 4, 0.09, 0.4);
      if (!quiet) { audio.mote(e.chain); buzz(5); }
    } else if (e.type === "close") {
      view.ripple = 0; view.rippleAt = screenOf(frame, me); view.flash = 0.4; view.cam.shake = 0.45;
      spark(26, me, [1.4, 0.9, 0.45], 8, 0.08, 0.6);
      if (!quiet) { audio.close(); buzz(18); }
    } else if (e.type === "gate") {
      view.flash = 1; view.ripple = 0; view.rippleAt = screenOf(frame, me);
      spark(70, me, [1.6, 1.2, 0.7], 16, 0.12, 1.1);
      if (!quiet) { audio.gate(); buzz(40); }
    } else if (e.type === "arrive") {
      view.flash = 0.5; view.trail = [];
      if (!quiet) audio.arrive();
    } else if (e.type === "bounce") {
      view.flash = 0.35; view.cam.shake = 0.4; spark(18, me, [1.4, 0.7, 0.3], 6, 0.08, 0.5);
      if (!quiet) { audio.bounce(); buzz(12); }
    } else if (e.type === "miss") { missed++; if (!quiet) audio.miss(); }
    else {
      view.dead = true; view.cam.shake = 1; view.flash = 1; view.ripple = 0; view.rippleAt = screenOf(frame, me);
      spark(30, me, [1, 1, 1], 8, 0.14, 1.4, true);
      spark(80, me, e.cause === "burn" || e.cause === "crash" ? [1.7, 0.6, 0.15] : [1.3, 0.4, 0.8], 13, 0.1, 1.1);
      if (quiet) return;
      audio.dead(); buzz(70);
      phase = "over"; overAt = time;
      newBest = keep(mode, day, score(run));
      if (newBest) { best = score(run); setTimeout(() => !gone && phase === "over" && audio.best(), 800); }
    }
  }

  // ---------- input: held or not ----------
  const pointers = new Set<number>(), keys = new Set<string>();
  let padHeld = false;
  const pressing = () => pointers.size > 0 || keys.size > 0 || padHeld;
  function release() { pointers.clear(); keys.clear(); padHeld = false; }
  const control = (e: globalThis.Event) => (e.target as HTMLElement).closest?.("button, a, input, [data-ui]");
  const go = () => {
    if (held || locked) return false;
    if (phase === "title") start();
    else if (paused) resume();
    else if (phase === "over") { if (time - overAt > 0.35) start(); else return false; }
    return true;
  };
  const down = (e: PointerEvent) => {
    if (control(e) || e.button > 0) return;
    e.preventDefault();
    if (!go()) return;
    pointers.add(e.pointerId);
    try { root.setPointerCapture(e.pointerId); } catch { /* a synthetic pointer */ }
  };
  const up = (e: PointerEvent) => pointers.delete(e.pointerId);
  const DIVE = ["Space", "Enter", "ArrowDown", "KeyS"];
  const keydown = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (DIVE.includes(e.code) && !control(e)) {
      e.preventDefault();
      if (e.repeat) return;
      if (go()) keys.add(e.code);
    } else if (e.code === "KeyP" || (e.code === "Escape" && phase === "play")) { if (paused) resume(); else pause(); }
  };
  const keyup = (e: KeyboardEvent) => keys.delete(e.code);
  const hidden = () => { if (document.hidden) { pause(); audio.sleep(); last = 0; } };
  const blur = () => { release(); pause(); };
  const noMenu = (e: globalThis.Event) => e.preventDefault();

  let padWas: boolean[] = Array(17).fill(true);
  function gamepad() {
    const pad = [...(navigator.getGamepads?.() ?? [])].find((p) => p);
    if (!pad) { padHeld = false; return; }
    const { down: pressed, hit, used } = padMenu(root, pad, padWas, { menu: phase !== "play" || paused, paused, resume });
    if ((hit(0) && !used) || hit(7)) go();
    if (hit(9)) { if (paused) resume(); else pause(); }
    // A, the right trigger, or the stick pushed down
    padHeld = phase === "play" && !paused && (!!pressed[0] || !!pressed[7] || !!pressed[13] || (pad.axes[1] ?? 0) > 0.4);
    padWas = pressed;
  }

  // ---------- size and quality ----------
  let cssW = 1, cssH = 1, pinned = false, quality = 1, ema = 16.7, checked = 0, steady = 0, ceiling = 1;
  function size() {
    cssW = root.clientWidth || 1; cssH = root.clientHeight || 1;
    aspect = cssW / cssH;
    let dpr = Math.min(devicePixelRatio || 1, 2);
    dpr *= Math.min(1, Math.sqrt(2_200_000 / (cssW * cssH * dpr * dpr)));
    renderer?.resize(Math.max(2, Math.round(cssW * dpr * quality)), Math.max(2, Math.round(cssH * dpr * quality)));
  }
  /** lowers the resolution while frames are late, and carefully raises it again */
  function adapt(ms: number) {
    ema += (Math.min(ms, 100) - ema) * 0.05;
    if ((checked += ms) < 900 || pinned) return;
    checked = 0;
    // a slow phone steps down, a very slow one further and faster
    if (ema > 19 && quality > 0.3) { if (steady < 2) ceiling = quality * 0.93; quality = Math.max(0.3, quality * (ema > 34 ? 0.68 : 0.83)); steady = 0; size(); }
    else if (ema < 17.4 && ++steady >= 4 && quality < ceiling) { quality = Math.min(ceiling, quality * 1.08); steady = 0; size(); }
  }

  // ---------- the loop ----------
  function loop(now: number) {
    if (gone) return;
    raf = requestAnimationFrame(loop);
    const ms = last ? now - last : 16.7;
    last = now;
    const dt = Math.min(ms / 1000, 0.05);
    gamepad();
    if (paused) return; // the picture stays as it was
    adapt(ms);
    slow = Math.min(1, slow + dt * 0.9);
    time += dt;
    view.title = phase === "title"; view.time = time; view.calm = motion.matches; view.aspect = aspect;

    if (run.state !== "dead") {
      acc += dt * slow;
      while (acc >= STEP) {
        events.length = 0;
        const input = phase === "title" || auto ? bot(run) : phase === "play" && pressing();
        step(run, input, events);
        acc -= STEP;
        events.forEach(handle);
        if ((run.state as string) === "dead") break;
        if (run.tick % 5 === 0) { view.trail.unshift(run.s, run.h); if (view.trail.length > 44) view.trail.length = 44; }
      }
      // behind the title it shows the worlds in turn
      if (phase === "title" && (run.worlds >= 4 || (run.state as string) === "dead")) reset(seed);
    } else if (phase === "title") reset(seed);

    view.cam.h += (run.h - view.cam.h) * (1 - Math.exp(-dt / 0.16));
    const roll = run.state === "dead" || view.calm ? 0 : Math.max(-0.05, Math.min(0.05, run.vh * 0.005));
    view.cam.roll += (roll - view.cam.roll) * (1 - Math.exp(-dt / 0.2));
    view.cam.shake = Math.max(run.state === "fly" && run.h < 2.2 && !view.calm ? run.heat * 0.6 : 0, view.cam.shake - dt * 2.4);

    const parts = view.parts as Particle[], behind = run.state === "dead" ? 0 : run.v * dt;
    for (let i = parts.length - 1; i >= 0; i--) {
      const p = parts[i], drag_ = Math.exp(-dt * 2.4);
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt - behind * 0.5;
      p.vx *= drag_; p.vy *= drag_; p.vz *= drag_;
      if ((p.life -= dt) <= 0 || p.z < -5) parts.splice(i, 1);
    }
    view.ripple = Math.min(1, view.ripple + dt * 1.8);
    view.flash = Math.max(0, view.flash - dt * 2.2);
    if (phase === "play") audio.bed(Math.max(0, (run.v - 18) / 24), run.heat);

    build(view, frame);
    renderer?.draw(frame);
    emit();
  }

  let shown = "";
  function emit() {
    const h: Hud = {
      // the card comes a moment after the end, so that the cause is seen
      phase: phase === "over" && time - overAt < 0.8 ? "play" : phase, paused, mode, best, newBest, seed, flat: renderer?.kind === "2d",
      score: phase === "title" ? 0 : score(run), mult: mult(run), charge: mult(run) >= 6 ? 1 : (run.chain % 6) / 6,
      motes: run.motes, closes: run.closes, worlds: run.worlds, world: run.world.kind, topChain: run.topChain,
      gate: phase === "play" && run.state === "fly" && run.gate - run.s < 110 && run.gate > run.s, missed, cause: run.cause,
    };
    const key = Object.values(h).join("|");
    if (key !== shown) { shown = key; onHud(h); }
  }

  const lost = (e: globalThis.Event) => { e.preventDefault(); pause(); };
  const restored = () => { renderer = createRenderer(canvas); size(); };
  canvas.addEventListener("webglcontextlost", lost);
  canvas.addEventListener("webglcontextrestored", restored);
  root.addEventListener("pointerdown", down);
  root.addEventListener("pointerup", up);
  root.addEventListener("pointercancel", up);
  root.addEventListener("lostpointercapture", up);
  root.addEventListener("contextmenu", noMenu);
  addEventListener("keydown", keydown);
  addEventListener("keyup", keyup);
  addEventListener("blur", blur);
  document.addEventListener("visibilitychange", hidden);
  const observer = new ResizeObserver(() => { size(); if (paused) renderer?.draw(frame); });
  observer.observe(root);
  reset(seedFor(mode));
  best = load(mode, day);
  size(); emit();
  raf = requestAnimationFrame(loop);

  return {
    start, menu, pause, resume, hold, mute,
    /** a list is open on top of the end card: taps and keys must not fly off */
    lock(v: boolean) { locked = v; },
    setSound(v: boolean) { localStorage.setItem(SOUND_KEY, v ? "1" : "0"); audio.wake(v && !muted); if (paused || phase !== "play") audio.sleep(); },
    /** for tests and pictures: full sharpness, whatever the speed */
    pin() { pinned = true; quality = 1; size(); },
    /** for tests: stand at the start of another planet */
    goto(index: number) { jump(run, index); view.trail = []; },
    /** for tests: the good line flies itself */
    auto(v: boolean) { auto = v; },
    /** for tests: what is going on right now */
    peek: () => ({ run, phase, seed, quality, width: canvas.width, height: canvas.height, solids: frame.solids, fxs: frame.fxs, kind: renderer?.kind, sound: audio.state(), held: pressing(), lap: run.s / (Math.PI * 2 * TRACK) }),
    destroy() {
      gone = true;
      cancelAnimationFrame(raf);
      observer.disconnect();
      canvas.removeEventListener("webglcontextlost", lost);
      canvas.removeEventListener("webglcontextrestored", restored);
      root.removeEventListener("pointerdown", down);
      root.removeEventListener("pointerup", up);
      root.removeEventListener("pointercancel", up);
      root.removeEventListener("lostpointercapture", up);
      root.removeEventListener("contextmenu", noMenu);
      removeEventListener("keydown", keydown);
      removeEventListener("keyup", keyup);
      removeEventListener("blur", blur);
      document.removeEventListener("visibilitychange", hidden);
      renderer?.dispose();
      renderer = null;
      audio.shut();
    },
  };
}
