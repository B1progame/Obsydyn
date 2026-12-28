// The game loop: input in, simulation in fixed steps, effects, one draw per frame.
import { dailySeed, dayKey, stageOf, type Item } from "./course";
import { newRun, step, aim, score, mult, STEP, type Run, type Event } from "./sim";
import { record, unpack, at, load, keep } from "./ghost";
import { build, makeFrame, type World, type Particle } from "./scene";
import { createRenderer } from "./gl";
import { createRenderer2d } from "./render2d";
import { createAudio } from "./audio";
import { padMenu } from "../game/padmenu";

export type Mode = "daily" | "endless";
export type Hud = {
  phase: "title" | "play" | "over"; paused: boolean; mode: Mode; score: number; mult: number; charge: number;
  gates: number; pures: number; metres: number; best: number; newBest: boolean; stage: number; flat: boolean;
};
export type Flow = ReturnType<typeof createFlow>;
type Renderer = { resize(w: number, h: number): void; draw(f: ReturnType<typeof makeFrame>): void; dispose(lose?: boolean): void; kind: string };

const SOUND_KEY = "play.sound";
export const soundOn = () => localStorage.getItem(SOUND_KEY) === "1";
/** from here on the shard is golden for the rest of the flight */
export const GOLD = 5000;

export function createFlow(canvas: HTMLCanvasElement, root: HTMLElement, onHud: (h: Hud) => void, onGold?: () => void) {
  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  let renderer: Renderer | null = createRenderer(canvas) ?? createRenderer2d(canvas);
  const flat = () => renderer?.kind === "2d";
  const audio = createAudio(), frame = makeFrame();

  let mode: Mode = "daily", phase: Hud["phase"] = "title", paused = false, held = false, locked = false;
  let day = dayKey(), run: Run = newRun(dailySeed(day));
  let trace: number[] = [], ghost: Int8Array | null = null, best = load(mode, day)?.score ?? 0, newBest = false;
  let time = 0, overAt = 0, slow = 1, lastStage = 0, acc = 0, last = 0, raf = 0, gone = false;
  const cam = { x: 0, y: 0, roll: 0 };
  let world: World = blank();

  function blank(): World {
    return { run, time, calm: motion.matches, aspect: 1, cam, ghost: null, trail: [], parts: [], passed: new Map(), gold: false, ripple: 1, rippleAt: [0.5, 0.5], flash: 0, shake: 0, pulse: 0, dead: false };
  }
  function reset(seed: number) {
    run = newRun(seed);
    world = blank();
    cam.x = cam.y = cam.roll = 0;
    trace = []; acc = 0; lastStage = 0; slow = 1; newBest = false;
  }

  function start(m: Mode = mode) {
    mode = m; day = dayKey();
    reset(mode === "daily" ? dailySeed(day) : (Date.now() % 2147483647));
    const b = load(mode, day);
    best = b?.score ?? 0;
    ghost = mode === "daily" && b?.trace ? unpack(b.trace) : null;
    phase = "play"; paused = false;
    keys.clear();
    audio.wake(soundOn());
    emit();
  }
  function menu(m: Mode = mode) {
    mode = m; day = dayKey(); phase = "title"; paused = false;
    best = load(mode, day)?.score ?? 0;
    ghost = null;
    reset(dailySeed(day));
    emit();
  }
  function pause() {
    if (phase !== "play" || paused) return;
    paused = true; audio.sleep(); emit();
  }
  function resume() {
    if (!paused || held) return;
    paused = false; slow = 0.3; // eases back in, so nobody is thrown into a wall
    audio.wake(soundOn()); emit();
  }
  /** an incoming call or anything else that needs the player's attention */
  function hold(v: boolean) { held = v; if (v) pause(); }

  // ---------- effects ----------
  function spark(n: number, x: number, y: number, d: number, col: [number, number, number], power: number, size: number, life: number, shard = false) {
    if (world.calm) n = Math.ceil(n / 4);
    for (let i = 0; i < n; i++) {
      // a fixed spiral spreads them evenly, no dice needed
      const a = i * 2.39996, r = Math.sqrt((i + 0.5) / n) * power;
      world.parts.push({ x, y, d, vx: Math.cos(a) * r, vy: Math.sin(a) * r, vd: run.speed * (shard ? 0.15 : 0.8) + ((i * 7) % 11) - 4, life: life * (0.6 + ((i * 13) % 10) / 25), max: life, size, col, shard });
    }
    if (world.parts.length > 420) world.parts.splice(0, world.parts.length - 420);
  }
  function screenOf(x: number, y: number): [number, number] {
    const vz = -frame.cam[2], vx = x - frame.cam[0] - vz * frame.look[0], vy = y - frame.cam[1] - vz * frame.look[1];
    return [0.5 + (vx * frame.focal[0]) / vz / 2, 0.5 + (vy * frame.focal[1]) / vz / 2];
  }
  const buzz = (ms: number) => { try { if (!world.calm && navigator.userActivation?.hasBeenActive) navigator.vibrate?.(ms); } catch { /* not there */ } };

  function handle(e: Event) {
    const quiet = phase !== "play";
    if (e.type === "gate") {
      world.passed.set(run.next - 1, time);
      world.flash = e.pure ? 0.55 : 0.25; world.pulse = e.pure ? 1 : 0.5;
      spark(e.pure ? 46 : 20, e.x, e.y, run.d + 0.4, [frame.rim[0] * 1.6, frame.rim[1] * 1.6, frame.rim[2] * 1.6], e.pure ? 13 : 8, 0.055, 0.7);
      if (!quiet) { audio.gate(e.flow, e.pure); buzz(e.pure ? 18 : 8); }
    } else if (e.type === "near") {
      world.ripple = 0; world.rippleAt = screenOf(e.x, e.y); world.shake = 0.35;
      spark(16, e.x, e.y, run.d + 0.3, [1.2, 0.3, 0.55], 9, 0.04, 0.45);
      if (!quiet) { audio.near(); buzz(12); }
    } else if (e.type === "miss") { if (!quiet) audio.miss(); }
    else {
      world.dead = true; world.shake = 1; world.flash = 1; world.ripple = 0; world.rippleAt = screenOf(e.x, e.y);
      spark(34, e.x, e.y, run.d - 0.3, [1, 1, 1], 11, 0.15, 1.5, true);
      spark(70, e.x, e.y, run.d - 0.3, [1.1, 0.5, 0.8], 15, 0.05, 1.1);
      if (quiet) return;
      audio.crash(); buzz(60);
      phase = "over"; overAt = time;
      const total = score(run);
      newBest = keep(mode, day, total, trace);
      best = Math.max(best, total);
    }
  }

  /** flies by itself behind the title, and shows what the game is */
  function autopilot() {
    const items = run.course.items;
    let to: Extract<Item, { kind: "gate" }> | undefined, from = { x: 0, y: 0 };
    for (let i = run.next; i < items.length; i++) { const it = items[i]; if (it.kind === "gate") { to = it; break; } }
    for (let i = run.next - 1; i >= 0; i--) { const it = items[i]; if (it.kind === "gate") { from = it; break; } }
    if (!to) return;
    const blocked = items[run.next]?.kind !== "gate";
    aim(run, blocked ? (from.x + to.x) / 2 : to.x, blocked ? (from.y + to.y) / 2 : to.y);
  }

  // ---------- input ----------
  const keys = new Set<string>();
  const AXES: Record<string, [number, number]> = { ArrowLeft: [-1, 0], KeyA: [-1, 0], ArrowRight: [1, 0], KeyD: [1, 0], ArrowUp: [0, 1], KeyW: [0, 1], ArrowDown: [0, -1], KeyS: [0, -1] };
  let drag: { id: number; x: number; y: number } | null = null;
  const control = (e: globalThis.Event) => (e.target as HTMLElement).closest?.("button, a, input, [data-ui]");

  const go = () => {
    if (held || locked) return;
    if (phase === "title") start();
    else if (phase === "over" && time - overAt > 0.35) start();
    else if (paused) resume();
  };
  const down = (e: PointerEvent) => {
    if (control(e) || e.button > 0) return;
    const wasIdle = phase !== "play" || paused;
    go();
    if (phase !== "play" || paused) return;
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY };
    try { root.setPointerCapture(e.pointerId); } catch { /* a synthetic pointer */ }
    if (e.pointerType === "mouse" && !wasIdle) move(e);
  };
  const move = (e: PointerEvent) => {
    if (phase !== "play" || paused) return;
    const box = root.getBoundingClientRect(), short = Math.min(box.width, box.height);
    if (e.pointerType === "mouse") {
      // the shard goes where the mouse is
      const k = 4.4 / (short * 0.36);
      aim(run, (e.clientX - box.left - box.width / 2) * k, -(e.clientY - box.top - box.height / 2) * k);
    } else if (drag && e.pointerId === drag.id) {
      // a thumb moves it relative to where it was, from anywhere on the screen
      const k = 9 / (Math.min(short, 560) * 0.62);
      aim(run, run.tx + (e.clientX - drag.x) * k, run.ty - (e.clientY - drag.y) * k);
      drag.x = e.clientX; drag.y = e.clientY;
    }
  };
  const up = (e: PointerEvent) => { if (drag?.id === e.pointerId) drag = null; };
  const keydown = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (AXES[e.code]) { keys.add(e.code); if (phase === "play") e.preventDefault(); return; }
    if ((e.code === "Space" || e.code === "Enter") && !control(e)) { e.preventDefault(); if (!e.repeat) go(); }
    else if (e.code === "Escape" || e.code === "KeyP") { if (paused) resume(); else pause(); }
  };
  const keyup = (e: KeyboardEvent) => keys.delete(e.code);
  const hidden = () => { if (document.hidden) { pause(); audio.sleep(); last = 0; } };
  const blur = () => { keys.clear(); pause(); };

  // the A that opened the game is still held: it starts nothing
  let padWas: boolean[] = Array(17).fill(true);
  function gamepad(dt: number): boolean {
    const pad = [...(navigator.getGamepads?.() ?? [])].find((p) => p);
    if (!pad) return false;
    const { down, hit, used } = padMenu(root, pad, padWas, { menu: phase !== "play" || paused, paused, resume });
    const pressed = pad.buttons.map((b) => b.pressed);
    if (hit(0) && !used) go();
    if (hit(9)) { if (paused) resume(); else pause(); }
    padWas = down;
    let x = pad.axes[0] ?? 0, y = -(pad.axes[1] ?? 0);
    if (Math.hypot(x, y) < 0.14) x = y = 0;
    x += (pressed[15] ? 1 : 0) - (pressed[14] ? 1 : 0); y += (pressed[12] ? 1 : 0) - (pressed[13] ? 1 : 0);
    if (phase === "play" && !paused && (x || y)) aim(run, run.tx + x * 13 * dt, run.ty + y * 13 * dt);
    return true;
  }

  // ---------- size and quality ----------
  let cssW = 1, cssH = 1, quality = 1, ema = 16.7, checked = 0, steady = 0, ceiling = 1;
  function size() {
    cssW = root.clientWidth || 1; cssH = root.clientHeight || 1;
    let dpr = Math.min(devicePixelRatio || 1, 2);
    dpr *= Math.min(1, Math.sqrt(2_600_000 / (cssW * cssH * dpr * dpr))); // never more pixels than a good phone screen needs
    renderer?.resize(Math.max(2, Math.round(cssW * dpr * quality)), Math.max(2, Math.round(cssH * dpr * quality)));
  }
  /** lowers the resolution while frames are late, and carefully raises it again */
  function adapt(ms: number) {
    ema += (Math.min(ms, 100) - ema) * 0.05;
    if ((checked += ms) < 900) return;
    checked = 0;
    if (ema > 19.5 && quality > 0.5) { if (steady < 2) ceiling = quality * 0.93; quality = Math.max(0.5, quality * 0.85); steady = 0; size(); }
    else if (ema < 17.6 && ++steady >= 4 && quality < ceiling) { quality = Math.min(ceiling, quality * 1.08); steady = 0; size(); }
  }

  // ---------- the loop ----------
  const events: Event[] = [];
  function loop(now: number) {
    if (gone) return;
    raf = requestAnimationFrame(loop);
    const ms = last ? now - last : 16.7;
    last = now;
    const dt = Math.min(ms / 1000, 0.05);
    gamepad(dt);
    if (paused) return; // the picture stays as it was
    adapt(ms);
    slow = Math.min(1, slow + dt * 0.9);
    const sim = dt * slow;
    time += dt;
    world.time = time; world.calm = motion.matches; world.aspect = cssW / cssH;

    if (phase === "play" && keys.size) {
      let x = 0, y = 0;
      for (const k of keys) { x += AXES[k][0]; y += AXES[k][1]; }
      if (x || y) aim(run, run.tx + Math.sign(x) * 12.5 * sim, run.ty + Math.sign(y) * 12.5 * sim);
    }

    if (!run.dead) {
      acc += sim;
      while (acc >= STEP && !run.dead) {
        if (phase === "title") autopilot();
        events.length = 0;
        step(run, events);
        acc -= STEP;
        events.forEach(handle);
        if (phase === "play") record(trace, run.d, run.x, run.y);
      }
      const t = world.trail;
      t.unshift(run.x, run.y, run.d);
      if (t.length > 66) t.length = 66;
      if (stageOf(run.d) !== lastStage) { lastStage = stageOf(run.d); if (phase === "play") audio.stage(); world.flash = 0.8; }
      if (phase === "title" && run.d > 2600) reset(dailySeed(day));
    } else if (phase === "title") reset(dailySeed(day));

    // camera follows with a little weight
    const follow = 1 - Math.exp(-dt / 0.09);
    cam.x += (run.x * 0.78 - cam.x) * follow;
    cam.y += (run.y * 0.78 - cam.y) * follow;
    cam.roll += ((run.dead ? 0 : Math.max(-0.14, Math.min(0.14, run.vx * 0.011))) - cam.roll) * (1 - Math.exp(-dt / 0.16));

    const parts = world.parts as Particle[];
    for (let i = parts.length - 1; i >= 0; i--) {
      const p = parts[i], drag_ = Math.exp(-dt * 2.4);
      p.x += p.vx * dt; p.y += p.vy * dt; p.d += p.vd * dt * (run.dead ? 0.25 : 1);
      p.vx *= drag_; p.vy *= drag_;
      if ((p.life -= dt) <= 0 || p.d - run.d < -5) parts.splice(i, 1);
    }
    world.ripple = Math.min(1, world.ripple + dt * 1.8);
    world.flash = Math.max(0, world.flash - dt * 2.2);
    world.shake = Math.max(0, world.shake - dt * 2.6);
    world.pulse = Math.max(0, world.pulse - dt * 2);
    world.ghost = phase === "play" && ghost ? at(ghost, run.d) : null;

    if (phase === "play" && !world.gold && !run.dead && score(run) >= GOLD) { world.gold = true; world.flash = 1; audio.stage(); onGold?.(); }
    audio.bed(phase === "play" ? mult(run.flow) - 1 : 0, (run.speed - 24) / 34, phase === "play");
    build(world, frame);
    renderer?.draw(frame);
    emit();
  }

  let shown = "";
  function emit() {
    const h: Hud = {
      phase: phase === "over" && time - overAt < 0.75 ? "play" : phase, paused, mode, best, newBest, flat: flat(),
      score: phase === "title" ? 0 : score(run), mult: mult(run.flow), charge: mult(run.flow) >= 8 ? 1 : (run.flow % 3) / 3,
      gates: run.gates, pures: run.pures, metres: Math.floor(run.d), stage: stageOf(run.d),
    };
    const key = Object.values(h).join("|");
    if (key !== shown) { shown = key; onHud(h); }
  }

  const lost = (e: globalThis.Event) => { e.preventDefault(); pause(); };
  const restored = () => { renderer = createRenderer(canvas); size(); };
  canvas.addEventListener("webglcontextlost", lost);
  canvas.addEventListener("webglcontextrestored", restored);
  root.addEventListener("pointerdown", down);
  root.addEventListener("pointermove", move);
  root.addEventListener("pointerup", up);
  root.addEventListener("pointercancel", up);
  addEventListener("keydown", keydown);
  addEventListener("keyup", keyup);
  addEventListener("blur", blur);
  document.addEventListener("visibilitychange", hidden);
  const observer = new ResizeObserver(() => { size(); if (paused) renderer?.draw(frame); });
  observer.observe(root);
  size(); emit();
  raf = requestAnimationFrame(loop);

  return {
    start, menu, pause, resume, hold,
    /** a list is open on top of the end card: taps and keys must not fly off */
    lock(v: boolean) { locked = v; },
    setSound(v: boolean) { localStorage.setItem(SOUND_KEY, v ? "1" : "0"); audio.wake(v); if (paused || phase !== "play") audio.bed(0, 0, false); },
    /** for tests: what is going on right now */
    peek: () => ({ run, quality, width: canvas.width, height: canvas.height, solids: frame.solids, fxs: frame.fxs, kind: renderer?.kind }),
    destroy() {
      gone = true;
      cancelAnimationFrame(raf);
      observer.disconnect();
      canvas.removeEventListener("webglcontextlost", lost);
      canvas.removeEventListener("webglcontextrestored", restored);
      root.removeEventListener("pointerdown", down);
      root.removeEventListener("pointermove", move);
      root.removeEventListener("pointerup", up);
      root.removeEventListener("pointercancel", up);
      removeEventListener("keydown", keydown);
      removeEventListener("keyup", keyup);
      removeEventListener("blur", blur);
      document.removeEventListener("visibilitychange", hidden);
      renderer?.dispose();
      renderer = null;
      audio.close();
    },
  };
}
