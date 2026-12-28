// The game loop of Pendel: one input held or not, the simulation in fixed steps, effects, one drawing per frame.
import { dayKey } from "../flow/course";
import { HZ, STEP, bot, dailySeed, STORM_Z, height, newRun, step, worldOf, WORLD_LEN, type Event, type Run } from "./sim";
import { bend, build, lookOf, makeFrame, type Particle, type V3, type View } from "./scene";
import { createRenderer } from "./gl";
import { createRenderer2d } from "./render2d";
import { createAudio } from "./audio";
import { load, keep, type Mode } from "./best";
import { padMenu } from "../game/padmenu";

export type Word = "" | "perfect" | "long" | "gate" | "pad" | "great" | "hit" | "rough" | "storm" | "close" | "w0" | "w1" | "w2" | "w3";
export type Hud = {
  phase: "title" | "play" | "over"; paused: boolean; mode: Mode; score: number; chain: number;
  perfects: number; gates: number; topChain: number; metres: number; best: number; newBest: boolean; seed: number;
  /** a word that flashes up, with a number that makes each one new */
  word: Word; points: number; nth: number;
  /** the two words that teach the game during the first metres */
  teach: "" | "hold" | "free";
  /** metres to the storm front (null while it sleeps) and what ended the run */
  storm: number | null; end: "" | "hit" | "storm";
};
export type Pendel = ReturnType<typeof createPendel>;
type Renderer = { resize(w: number, h: number): void; draw(f: ReturnType<typeof makeFrame>): void; dispose(lose?: boolean): void; kind: string };

/** the same switch as in the other games */
const SOUND_KEY = "play.sound";
export const soundOn = () => localStorage.getItem(SOUND_KEY) === "1";

export function createPendel(canvas: HTMLCanvasElement, root: HTMLElement, onHud: (h: Hud) => void, given?: number) {
  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  let renderer: Renderer | null = createRenderer(canvas) ?? createRenderer2d(canvas);
  const audio = createAudio(), frame = makeFrame();
  let mode: Mode = given === undefined ? "daily" : "friend", phase: Hud["phase"] = "title", paused = false, held = false, locked = false, muted = false;
  let day = dayKey(), seed = 0, run: Run, best = 0, newBest = false, serial = 0, auto = false, autoHold = false;
  let time = 0, overAt = 0, slow = 1, acc = 0, last = 0, raf = 0, gone = false, aspect = 1;
  let word: Word = "", points = 0, nth = 0;
  let view: View, leap = 0, rough = 0;
  const events: Event[] = [];

  const seedFor = (m: Mode) => (m === "friend" ? given! : m === "daily" ? dailySeed((day = dayKey())) : (Date.now() + ++serial * 7919) % 2147483647);
  function reset(s: number) {
    seed = s; run = newRun(s);
    acc = 0; slow = 1; newBest = false; word = ""; rough = 0;
    view = { run, time, calm: motion.matches, aspect, title: false, cam: { y: run.y + 2, wide: 0, shake: 0 }, trail: [], parts: [], flash: 0, dead: false };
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
    run.began = true;
    best = load(mode, day);
    audio.sleep(); emit();
  }
  function pause() {
    if (phase !== "play" || paused) return;
    paused = true; release(); audio.sleep(); emit();
  }
  function resume() {
    if (!paused || held) return;
    paused = false; slow = 0.3; // eases back in
    wake(); emit();
  }
  /** an incoming call: stop and wait */
  function hold(v: boolean) { held = v; if (v) pause(); }
  /** a party or a call is running: not a sound from here, so theirs stays as it is */
  function mute(v: boolean) { muted = v; if (v) audio.wake(false); }

  // ---------- effects ----------
  function spark(n: number, col: V3, power: number, size: number, life: number, shard = false) {
    if (view.calm) n = Math.ceil(n / 4);
    const x = bend(run.z), y = run.y + 0.9, z = run.z;
    for (let i = 0; i < n; i++) {
      // a fixed spiral spreads them evenly, no dice needed
      const a = i * 2.39996, r = Math.sqrt((i + 0.5) / n) * power;
      view.parts.push({ x, y, z, vx: Math.cos(a) * r, vy: Math.abs(Math.sin(a)) * r, vz: run.vz * 0.75 + (((i * 7) % 11) - 5) * power * 0.16, life: life * (0.6 + ((i * 13) % 10) / 25), max: life, size, col, shard });
    }
    if (view.parts.length > 260) view.parts.splice(0, view.parts.length - 260);
  }
  const buzz = (ms: number) => { try { if (!view.calm && !muted && navigator.userActivation?.hasBeenActive) navigator.vibrate?.(ms); } catch { /* not there */ } };
  const say = (w: Word, p = 0) => { word = w; points = p; nth++; };

  let wasChain = 1, rolled = 0;
  function handle(e: Event) {
    const quiet = phase !== "play", gold: V3 = [1.5, 1.1, 0.5], pale: V3 = [0.8, 0.95, 1.4], red: V3 = [1.6, 0.2, 0.35];
    if (e.type === "perfect") {
      // the reward grows with the chain: more sparks, a ring of light, a push that can be seen
      spark(24 + e.chain * 6, gold, 9 + e.chain, 0.13, 0.8); view.flash = 0.55 + e.chain * 0.05; view.burst = 1; view.combo = e.chain;
      if (!view.calm) slow = 0.45;
      if (!quiet) { say("perfect", e.points); audio.release(true, e.chain); audio.catch(run.perfects, e.chain); buzz(14); }
    } else if (e.type === "fly") { if (!quiet) audio.close(); }
    else if (e.type === "land" || e.type === "rough") {
      spark(e.type === "rough" ? 14 : 8, pale, 5, 0.09, 0.45);
      if (e.type === "rough") view.cam.shake = 0.35;
      // said the first times, and whenever it costs a chain
      if (!quiet && e.type === "rough") { if (run.chain === 1 && (rough++ < 3 || wasChain > 1)) say("rough"); audio.net(); buzz(8); }
    } else if (e.type === "pad") {
      view.flash = e.great ? 0.9 : 0.4; if (e.great) leap = 2.6; spark(e.great ? 60 : 26, e.great ? gold : [0.5, 1.4, 1.2], e.great ? 13 : 8, 0.14, 1);
      if (!quiet) { say(e.great ? "great" : "pad", e.points); audio.pad(e.great ? 2 : 0); buzz(e.great ? 40 : 18); }
    } else if (e.type === "gate") {
      view.flash = 0.45; spark(30, gold, 10, 0.12, 0.8);
      if (!quiet) { say("gate", e.points); audio.ring(true); buzz(16); }
    } else if (e.type === "long") { if (!quiet) { say("long", e.points); audio.ring(false); } }
    else if (e.type === "world") {
      view.flash = 0.6;
      if (!quiet) { say(("w" + lookOf(e.world)) as Word, e.points); audio.best(); }
    } else if (e.type === "storm" || e.type === "close") {
      if (!quiet) { say(e.type); audio.rumble(e.type === "close" ? 1 : 0.6); rolled = time; buzz(e.type === "close" ? 60 : 30); }
    } else if (e.type === "hit") {
      view.cam.shake = view.calm ? 0 : 1; view.flash = 0.3; spark(30, red, 9, 0.14, 0.8);
      if (!quiet) { say("hit"); audio.glass(); audio.net(); buzz(45); }
    } else {
      view.dead = true; view.cam.shake = view.calm ? 0 : 1; view.flash = 1;
      spark(34, [1, 1, 1], 11, 0.2, 1.6, true); spark(60, red, 13, 0.13, 1.1);
      if (quiet) return;
      audio.dead(); buzz(70);
      phase = "over"; overAt = time; word = "";
      newBest = keep(mode, day, run.score);
      if (newBest) { best = run.score; setTimeout(() => !gone && phase === "over" && audio.best(), 800); }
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
  const HOLD = ["Space", "Enter", "ArrowDown", "KeyS"];
  const keydown = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (HOLD.includes(e.code) && !control(e)) {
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
  let cssW = 1, cssH = 1, quality = 1, ema = 16.7, checked = 0, steady = 0, ceiling = 1;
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
    if ((checked += ms) < 900) return;
    checked = 0;
    if (ema > 19 && quality > 0.45) { if (steady < 2) ceiling = quality * 0.93; quality = Math.max(0.45, quality * 0.83); steady = 0; size(); }
    else if (ema < 17.4 && ++steady >= 4 && quality < ceiling) { quality = Math.min(ceiling, quality * 1.08); steady = 0; size(); }
  }

  // ---------- the loop ----------
  /** one stretch of time, then one picture */
  function advance(dt: number) {
    slow = Math.min(1, slow + dt * 1.4);
    time += dt;
    view.title = phase === "title"; view.time = time; view.calm = motion.matches; view.aspect = aspect;
    if (run.alive) {
      acc += dt * slow;
      while (acc >= STEP) {
        events.length = 0;
        if (phase === "title" || auto) { if (run.tick % 6 === 0) autoHold = bot(run); } else autoHold = phase === "play" && pressing();
        step(run, autoHold, events);
        acc -= STEP;
        events.forEach(handle);
        wasChain = run.chain;
        if (!run.alive) break;
        if (run.tick % 3 === 0 && run.began) { view.trail.unshift(run.z, run.y); if (view.trail.length > 56) view.trail.length = 56; }
      }
      // behind the title it rides through the first world, over and over
      if (phase === "title" && (run.z > WORLD_LEN * 0.6 || !run.alive)) { reset(seed); run.began = true; }
    }
    const ground = height(run.course, run.z + 6), lift = Math.max(0, run.y - height(run.course, run.z) - 7);
    view.cam.y += (run.y * 0.72 + ground * 0.28 + 1.6 - view.cam.y) * (1 - Math.exp(-dt / 0.22));
    // the sky leap opens the view all the way, early
    leap = run.ground ? 0 : Math.max(0, leap - dt);
    view.cam.wide += (Math.max(Math.min(1, lift / 13), leap > 0 ? 1.25 : 0) - view.cam.wide) * (1 - Math.exp(-dt / 0.55));
    view.cam.shake = Math.max(0, view.cam.shake - dt * 2.4);
    const parts = view.parts as Particle[];
    for (let i = parts.length - 1; i >= 0; i--) {
      const p = parts[i], drag_ = Math.exp(-dt * 1.6);
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; p.vy -= 6 * dt;
      p.vx *= drag_; p.vy *= drag_; p.vz *= drag_;
      if ((p.life -= dt) <= 0) parts.splice(i, 1);
    }
    view.flash = Math.max(0, view.flash - dt * 2.2);
    view.burst = Math.max(0, (view.burst ?? 0) - dt * 1.5);
  }
  function paint() { build(view, frame); renderer?.draw(frame); emit(); }
  function loop(now: number) {
    if (gone) return;
    raf = requestAnimationFrame(loop);
    const ms = last ? now - last : 16.7;
    last = now;
    gamepad();
    if (paused || manual) return;
    // it rolls more often the nearer it is
    const gap = run.z - run.storm;
    if (phase === "play" && run.z >= STORM_Z && gap < 55 && time - rolled > 0.8 + gap / 22) { rolled = time; audio.rumble(1 - gap / 55); } // the picture stays as it was
    adapt(ms);
    advance(Math.min(ms / 1000, 0.05));
    paint();
  }
  /** for tests and pictures: time only passes when asked for */
  let manual = false;

  let shown = "", told = "", at = 0;
  function emit() {
    const teaching = phase === "play" && run.z < 230 && run.began;
    const h: Hud = {
      // the card comes a moment after the end, so that the cause is seen
      phase: phase === "over" && time - overAt < 0.8 ? "play" : phase, paused, mode, best, newBest, seed,
      score: phase === "title" ? 0 : run.score, chain: run.chain, perfects: run.perfects, gates: run.gates, topChain: run.best,
      metres: Math.max(0, Math.floor(run.z)), word, points, nth,
      storm: phase === "play" && run.z >= STORM_Z ? Math.max(0, Math.round((run.z - run.storm) / 3) * 3) : null, end: run.end,
      teach: !teaching ? "" : height(run.course, run.z + 5) < height(run.course, run.z + 2) ? "hold" : "free",
    };
    const key = Object.values(h).join("|");
    if (key === shown) return;
    // the count climbs every frame; the page only needs it ten times a second
    const news = [h.phase, h.paused, h.mode, h.word, h.nth, h.teach, h.chain, h.end].join("|");
    if (news === told && !manual && time - at < 0.1) return;
    shown = key; told = news; at = time; onHud(h);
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
  const observer = new ResizeObserver(() => { size(); if (paused || manual) paint(); });
  observer.observe(root);
  reset(seedFor(mode));
  run!.began = true;
  best = load(mode, day);
  size(); emit();
  raf = requestAnimationFrame(loop);

  return {
    start, menu, pause, resume, hold, mute,
    /** a list is open on top of the end card: taps and keys must not fly off */
    lock(v: boolean) { locked = v; },
    setSound(v: boolean) { localStorage.setItem(SOUND_KEY, v ? "1" : "0"); audio.wake(v && !muted); if (paused || phase !== "play") audio.sleep(); },
    /** for the card picture: the close camera */
    card(v: boolean) { view.card = v; paint(); },
    /** for tests: the good line flies itself */
    auto(v: boolean) { auto = v; },
    /** for tests and pictures: stop the clock, then move it on by hand */
    manual(v: boolean) { manual = v; },
    advance(seconds: number) { for (let t = 0; t < seconds - 1e-6; t += 1 / 60) advance(1 / 60); paint(); },
    /** for tests: jump near the start of a world */
    goto(world: number) { auto = true; while (worldOf(run.z) < world && run.alive) advance(1 / 30); paint(); },
    /** for tests: what is going on right now */
    peek: () => ({ run, phase, seed, quality, width: canvas.width, height: canvas.height, solids: frame.solids, fxs: frame.fxs, waves: frame.waves, kind: renderer?.kind, sound: audio.state(), held: pressing(), hz: HZ }),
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
