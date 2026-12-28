// Redline in the page: loop, hands (keys, mouse, controller, fingers), the story of a race, and what is shown.
import * as THREE from "three";
import { centre, ground, COURSES, LENGTH } from "./course";
import { aim, createRace, idle, place, standings, step, towards, PILOTS, STEP, type Input, type Race } from "./sim";
import { buildStage, TIERS, type Pose, type Shot, type Stage } from "./gfx/stage";
import { createAudio } from "./audio";
import { dareSeed, keep, load, open, readSeed, type Mode } from "./best";

const SOUND_KEY = "play.sound";
export const soundOn = () => localStorage.getItem(SOUND_KEY) === "1";
export type Quality = "auto" | "low" | "medium" | "high";
export type Phase = "load" | "title" | "intro" | "race" | "finish" | "over" | "nogl";
export type Hand = "keys" | "touch" | "pad";
export type Button = "fire" | "missile" | "flare" | "boost" | "brake";
export interface Row { name: string; time: number; me: boolean; done: boolean }
export interface Hud {
  phase: Phase; paused: boolean; progress: number; course: number; mode: Mode; assist: boolean; open: number; quality: Quality; invert: boolean;
  place: number; of: number; time: number; speed: number; boost: number; boosting: boolean; hp: number; missiles: number; flares: number;
  locked: boolean; warn: boolean; incoming: boolean; count: string; word: string; who: string; nth: number; way: number; others: number[];
  rows: Row[]; kills: number; top: number; newBest: boolean; won: boolean; unlocked: number; best: { time: number; place: number } | null;
  target: number; seed: number; hand: Hand; pad: "xbox" | "ps"; intro: boolean;
}
export const emptyHud = (): Hud => ({ phase: "load", paused: false, progress: 0, course: 0, mode: "race", assist: true, open: 1, quality: "auto", invert: false, place: 1, of: 6, time: 0, speed: 0, boost: 0.5, boosting: false, hp: 100, missiles: 2, flares: 4, locked: false, warn: false, incoming: false, count: "", word: "", who: "", nth: 0, way: 0, others: [], rows: [], kills: 0, top: 0, newBest: false, won: false, unlocked: 0, best: null, target: 0, seed: 0, hand: "keys", pad: "xbox", intro: false });

export function createJet(canvas: HTMLCanvasElement, root: HTMLElement, onHud: (h: Hud) => void, friendSeed?: number) {
  const motion = matchMedia("(prefers-reduced-motion: reduce)"), coarse = matchMedia("(pointer: coarse)").matches;
  const audio = createAudio();
  const friend = friendSeed ? readSeed(friendSeed) : null;
  let renderer: any;
  try {
    const gl = canvas.getContext("webgl2", { antialias: false, powerPreference: "high-performance", alpha: false });
    if (!gl) throw new Error("no webgl2");
    renderer = new THREE.WebGLRenderer({ canvas, context: gl, antialias: false });
    renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
  } catch { renderer = null; }

  let phase: Phase = renderer ? "load" : "nogl", paused = false, held = false, muted = false, gone = false, locked = false;
  let course = friend?.course ?? 0, mode: Mode = friend ? "trial" : "race", assist = localStorage.getItem("jet.assist") !== "0", invert = localStorage.getItem("jet.invert") === "1";
  let quality = (localStorage.getItem("jet.quality") as Quality) || "auto";
  let tierNow = -1, wantTier = coarse ? 0 : 2, camera: "chase" | "cockpit" = localStorage.getItem("jet.camera") === "cockpit" ? "cockpit" : "chase";
  let stage: Stage | null = null, stageKey = "", building = 0, progress = 0;
  let race: Race = createRace({ course, peace: true });
  let prev: Pose[] = [], poses: Pose[] = [];
  let acc = 0, shotTime = 0, clock = 0, finishAt = 0, raf = 0, last = 0, manual = false, auto = false;
  let word = "", who = "", nth = 0, wordFor = 0, count = "", newBest = false, won = false, unlocked = 0, rows: Row[] = [];
  let hand: Hand = coarse ? "touch" : "keys", padKind: "xbox" | "ps" = "xbox", thunderAt = 6;

  const tier = () => (quality === "auto" ? wantTier : { low: 0, medium: 1, high: 2 }[quality]);

  // ---------- the pictured world ----------
  async function build() {
    if (!renderer) return emit(true);
    const key = `${course}-${tier()}`;
    if (key === stageKey) return;
    stageKey = key;
    const mine = ++building;
    phase = "load"; progress = 0; emit(true);
    stage?.dispose(); stage = null;
    tierNow = tier();
    await new Promise((r) => setTimeout(r, 30));
    if (gone || mine !== building) return;
    const fresh = await buildStage(renderer, course, TIERS[tierNow], createRace({ course }), (f) => { progress = f; emit(true); }, () => gone || mine !== building);
    if (gone || mine !== building) return fresh.dispose();
    stage = fresh;
    size();
    attract();
  }
  const pose = (r: Race): Pose[] => r.jets.map((j) => ({ x: j.x, y: j.y, z: j.z, yaw: j.yaw, pitch: j.pitch, roll: j.roll }));
  function begin(next: Race) { race = next; prev = pose(race); poses = pose(race); acc = 0; stage?.reset(); }
  /** behind the menu the field flies the course, without shooting */
  function attract() {
    begin(createRace({ course, peace: true }));
    for (let i = 0; i < 60 * 9; i++) step(race, idle());
    prev = pose(race); poses = pose(race);
    phase = "title"; shotTime = 0; paused = false; word = ""; count = "";
    if (audio.state() === "running") audio.idle();
    emit(true);
  }

  // ---------- hands ----------
  const keys = new Set<string>(), touch = { x: 0, y: 0, fire: false, missile: false, flare: false, boost: false, brake: false };
  const mouse = { x: 0, y: 0, on: false, fire: false, missile: false };
  let tilt: { b: number; g: number } | null = null, tiltNow = { x: 0, y: 0 };
  let padNow: { steer: number; climb: number; boost: boolean; brake: boolean; fire: boolean; missile: boolean; flare: boolean } | null = null, padWas: boolean[] = [], padHeld: boolean[] | null = null;
  const press = { missile: false, flare: false };
  const clamp = (v: number) => Math.max(-1, Math.min(1, v));
  const dead = (v: number) => (Math.abs(v) < 0.12 ? 0 : clamp((v - Math.sign(v) * 0.12) / 0.83));
  const k = (...codes: string[]) => codes.some((c) => keys.has(c));

  function read(): Input {
    const i = idle();
    let x = Number(k("KeyD", "ArrowRight")) - Number(k("KeyA", "ArrowLeft")), y = Number(k("KeyW", "ArrowUp")) - Number(k("KeyS", "ArrowDown"));
    if (!x && !y && mouse.on && hand === "keys") { x = dead(mouse.x); y = dead(mouse.y); }
    if (hand === "touch") { x = touch.x; y = touch.y; if (tilt) { x = clamp(x + tiltNow.x); y = clamp(y + tiltNow.y); } }
    if (padNow && (padNow.steer || padNow.climb)) { x = padNow.steer; y = padNow.climb; }
    // the world's x grows to the left of the picture
    i.steer = -clamp(x); i.climb = clamp(invert ? -y : y);
    i.boost = k("ShiftLeft", "ShiftRight") || touch.boost || !!padNow?.boost;
    i.brake = k("KeyX") || touch.brake || !!padNow?.brake;
    i.fire = k("Space") || mouse.fire || touch.fire || !!padNow?.fire;
    i.missile = press.missile; i.flare = press.flare;
    return i;
  }
  function autopilot(): Input {
    const me = race.jets[0];
    return { ...idle(), ...towards(me, aim(race, me, 0, 45)), boost: me.boost > 0.4, fire: me.lock > 0.3, missile: me.lock >= 1 };
  }

  function gamepad() {
    const pad = [...(navigator.getGamepads?.() ?? [])].find((p) => p && p.connected !== false);
    if (!pad) { padNow = null; return; }
    padKind = /054c|sony|dualsense|dualshock|playstation|wireless controller/i.test(pad.id ?? "") ? "ps" : "xbox";
    const b = (i: number) => !!pad.buttons[i]?.pressed, v = (i: number) => pad.buttons[i]?.value ?? 0;
    const now = pad.buttons.map((x) => x.pressed);
    const hit = (i: number) => now[i] && !padWas[i];
    const steer = dead(pad.axes[0] ?? 0) + Number(b(15)) - Number(b(14)), climb = -dead(pad.axes[1] ?? 0) + Number(b(12)) - Number(b(13));
    if (now.some(Boolean) || steer || climb) { if (hand !== "pad") { hand = "pad"; mouse.on = false; } wake(); }
    // a button that was already down when a race began does not count until it is let go
    if (padHeld) { padHeld = padHeld.map((h, i) => h && now[i]); if (!padHeld.some(Boolean)) padHeld = null; }
    const free = (i: number) => !padHeld?.[i];
    padNow = { steer, climb, boost: v(7) > 0.3, brake: v(6) > 0.3, fire: (b(0) && free(0)) || b(5), missile: b(2), flare: b(1) };
    if (phase === "race" || phase === "intro") {
      if (hit(9)) paused ? resume() : pause();
      if (!paused) {
        if (hit(2)) press.missile = true;
        if (hit(1)) press.flare = true;
        if (hit(3)) view();
        if (phase === "intro" && hit(0)) skip();
      }
    }
    padWas = now;
  }
  function rumble(strong: number, weak: number, ms: number) {
    if (motion.matches || muted || hand !== "pad") return;
    const pad: any = [...(navigator.getGamepads?.() ?? [])].find((p) => p);
    pad?.vibrationActuator?.playEffect?.("dual-rumble", { duration: ms, strongMagnitude: strong, weakMagnitude: weak })?.catch?.(() => {});
  }
  const buzz = (ms: number) => { try { if (hand === "touch" && !motion.matches && !muted && navigator.userActivation?.hasBeenActive) navigator.vibrate?.(ms); } catch { /* not there */ } };

  // ---------- the race ----------
  const wake = () => audio.wake(soundOn() && !muted && !paused && !document.hidden);
  function say(w: string, name = "") { word = w; who = name; nth++; wordFor = 1.8; }
  function start() {
    if (!stage) return;
    wake();
    newBest = false; won = false; unlocked = 0; rows = []; word = ""; paused = false;
    if (friend && course === friend.course) mode = "trial";
    begin(createRace({ course, alone: mode === "trial", assist, intro: true, seed: mode === "trial" ? 1 : (Date.now() & 0xffff) + 1 }));
    padHeld = padWas.slice();
    phase = "intro"; shotTime = 0; locked = false; press.missile = press.flare = false;
    emit(true);
  }
  function skip() {
    if (phase !== "intro") return;
    while (race.time < -3.02) step(race, idle());
    prev = pose(race); poses = pose(race);
    phase = "race"; shotTime = 0; stage?.reset();
    emit(true);
  }
  function end() {
    const me = race.jets[0], table = standings(race), mine = table.findIndex((s) => s.id === 0);
    rows = table.map((s) => ({ name: s.id ? PILOTS[s.id - 1].name : "", time: s.time, me: !s.id, done: s.done }));
    won = !!me.finish && (mode === "race" ? mine === 0 : !friend || course !== friend.course || me.finish <= friend.time);
    const before = open();
    if (me.finish && !(friend && course === friend.course)) newBest = keep(course, mode, { time: me.finish, place: mine + 1 });
    unlocked = open() > before ? open() - 1 : 0;
    phase = "over"; emit(true);
  }
  function events() {
    for (const e of race.events) {
      const near = () => Math.max(0, 1 - Math.hypot(e.x - race.jets[0].x, e.y - race.jets[0].y, e.z - race.jets[0].z) / 900);
      if (e.type === "boom") { audio.boom(near()); if (near() > 0.7) rumble(0.5, 0.5, 200); }
      else if (e.type === "down") {
        audio.boom(e.id === 0 ? 1 : near() * 0.8);
        if (e.id === 0) { say(e.by === 0 ? "crash" : "down", e.by ? PILOTS[e.by - 1]?.name : ""); rumble(1, 0.8, 700); buzz(200); }
        else if (e.by === 0) { say("kill", PILOTS[e.id - 1].name); rumble(0.3, 0.6, 180); }
      } else if (e.id === 0 || e.type === "decoyed") {
        if (e.type === "shot") rumble(0.05, 0.3, 60);
        else if (e.type === "hit") { audio.hit(); rumble(0.7, 0.5, 160); buzz(40); }
        else if (e.type === "scrape") { audio.hit(); say("scrape"); rumble(0.9, 0.4, 260); buzz(80); }
        else if (e.type === "missile") { audio.missile(); rumble(0.3, 0.7, 220); }
        else if (e.type === "flare") audio.flare();
        else if (e.type === "gate") audio.gate();
        else if (e.type === "miss") { audio.miss(); say("miss"); }
        else if (e.type === "go") { audio.count(true); }
        else if (e.type === "finish") { finishAt = clock; phase = "finish"; shotTime = 0; audio.finish(mode === "trial" || place(race) === 1); }
      } else if (e.type === "missile") { const n = near(); if (n > 0.6) audio.missile(); }
    }
    stage?.events(race);
  }
  function tick() {
    prev = pose(race);
    const input = phase === "race" && !auto ? read() : phase === "race" ? autopilot() : idle();
    step(race, input);
    if (phase === "race") press.missile = press.flare = false;
    events();
    if (phase === "intro" && race.time >= -3) { phase = "race"; shotTime = 0; }
    const c = race.time < 0 && race.time >= -3 ? String(Math.ceil(-race.time)) : race.time >= 0 && race.time < 1 && phase === "race" ? "go" : "";
    if (c !== count && c && c !== "go" && phase !== "title") audio.count(false);
    count = phase === "title" ? "" : c;
  }
  /** one stretch of time, then everything is moved to match */
  function advance(dt: number) {
    if (!stage) return;
    clock += dt; shotTime += dt;
    if ((wordFor -= dt) <= 0) word = "";
    acc += dt;
    // behind the results the picture stands still before the land runs out
    if (phase === "over" && race.jets[0].z > LENGTH + 1200) acc = 0;
    while (acc >= STEP) { acc -= STEP; tick(); }
    const alpha = acc / STEP, now = pose(race);
    poses = now.map((p, i) => {
      const q = prev[i] ?? p, jump = Math.abs(p.z - q.z) > 40 || Math.abs(p.x - q.x) > 40;
      if (jump) return p;
      return { x: q.x + (p.x - q.x) * alpha, y: q.y + (p.y - q.y) * alpha, z: q.z + (p.z - q.z) * alpha, yaw: q.yaw + (p.yaw - q.yaw) * alpha, pitch: q.pitch + (p.pitch - q.pitch) * alpha, roll: q.roll + (p.roll - q.roll) * alpha };
    });
    if (phase === "title" && race.jets[0].z > 14000) attract();
    if (phase === "finish" && clock - finishAt > 4.6) end();
    if (phase === "race" && race.time > 420) end();
    const me = race.jets[0];
    const shot: Shot = phase === "title" ? "title" : phase === "intro" ? "intro" : phase === "race" ? camera : "finish";
    const input = phase === "race" ? read() : idle();
    const steer = phase === "race" && !auto ? input.steer : -me.roll / 1.2;
    stage.frame({ race, poses, dt, time: clock, shot, shotTime, calm: motion.matches, steer, climb: phase === "race" ? input.climb : me.pitch * 2, brake: input.brake });
    // the sound follows what is seen
    if (phase === "race" || phase === "intro" || phase === "finish") {
      const others = race.jets.slice(1).map((o) => {
        const dx = o.x - me.x, dy = o.y - me.y, dz = o.z - me.z, d = Math.hypot(dx, dy, dz) || 1;
        return { d, closing: (dz / d) * (me.speed - o.speed), side: -dx / (d * 0.6 + 20) };
      }).sort((a, b) => a.d - b.d).slice(0, 2);
      const close = others[0] ? Math.max(0, 1 - others[0].d / 500) : 0;
      audio.update({ speed: me.speed, boost: me.boosting, g: me.g, low: me.lowFor, lock: me.lock, warn: phase === "race" && race.time > 0 && (me.warned > 0.3 || incoming()), firing: me.firing, others, storm: course === 1, intensity: phase === "intro" ? 0.2 : Math.min(1, 0.3 + 0.35 * (me.z / LENGTH) + close * 0.3 + (me.hp < 60 ? 0.15 : 0) + (me.z > LENGTH - 4000 ? 0.3 : 0)) });
      if (me.boosting && Math.floor(clock * 8) !== Math.floor((clock - dt) * 8)) rumble(0.12, 0.25, 130);
    } else audio.idle();
    if (course === 1 && (thunderAt -= dt) <= 0) { thunderAt = 7 + (Math.floor(clock * 7) % 6); if (phase !== "title") audio.thunder(); }
  }
  const incoming = () => race.missiles.some((m) => m.target === 0);

  // ---------- what lies over the picture ----------
  let marks: HTMLElement[] = [], lockEl: HTMLElement | null = null, gateEl: HTMLElement | null = null;
  function markers() {
    if (!marks.length || !marks[0].isConnected) { marks = [...root.querySelectorAll<HTMLElement>("[data-mark]")]; lockEl = root.querySelector("[data-lock]"); gateEl = root.querySelector("[data-gate]"); }
    if (!stage || phase !== "race") return;
    const w = root.clientWidth, h = root.clientHeight, me = race.jets[0];
    const set = (el: HTMLElement, x: number, y: number) => { el.style.transform = `translate3d(${(x * w).toFixed(1)}px, ${(y * h).toFixed(1)}px, 0)`; el.style.opacity = "1"; };
    marks.forEach((el) => {
      const i = Number(el.dataset.mark), p = poses[i];
      if (!p || i >= race.jets.length) return void (el.style.opacity = "0");
      const s = stage!.project(p.x, p.y + 4, p.z);
      if (s.on && s.d < 1800 && s.d > 30 && !race.jets[i].down) set(el, s.x, s.y); else el.style.opacity = "0";
    });
    if (lockEl) {
      const t = me.target >= 0 && !me.down ? poses[me.target] : null, s = t && stage.project(t.x, t.y, t.z);
      if (s && s.on) { set(lockEl, s.x, s.y); lockEl.dataset.state = me.lock >= 1 ? "locked" : me.lock > 0 ? "locking" : "seen"; lockEl.style.setProperty("--lock", String(me.lock)); }
      else lockEl.style.opacity = "0";
    }
    if (gateEl) {
      const g = race.gates[me.gate];
      const s = g && stage.project(g.x, g.y, g.z);
      if (s && !s.on && !me.down) {
        const side = Math.sign(-(g.x - me.x)) || 1;
        set(gateEl, 0.5 + side * 0.3, 0.5 - Math.max(-0.2, Math.min(0.2, (g.y - me.y) / 200)));
        gateEl.dataset.side = side > 0 ? "right" : "left";
      } else gateEl.style.opacity = "0";
    }
  }
  let shown = "", told = "", at = 0;
  function emit(force = false) {
    const me = race.jets[0];
    const h: Hud = {
      phase, paused, progress: Math.round(progress * 100), course, mode, assist, open: friend ? Math.max(open(), friend.course + 1) : open(), quality, invert,
      place: place(race), of: race.jets.length, time: Math.max(0, me.finish || race.time + me.penalty), speed: Math.round((me.speed * 3.6) / 5) * 5, boost: Math.round(me.boost * 50) / 50, boosting: me.boosting,
      hp: Math.ceil(me.hp), missiles: me.missiles, flares: me.flares, locked: me.lock >= 1, warn: phase === "race" && race.time > 0 && me.warned > 0.3, incoming: phase === "race" && incoming(),
      count, word, who, nth, way: Math.round(Math.min(1, me.z / LENGTH) * 200) / 200, others: race.jets.slice(1).map((o) => Math.round(Math.max(0, Math.min(1, o.z / LENGTH)) * 200) / 200),
      rows, kills: me.kills, top: Math.round(me.top * 3.6), newBest, won, unlocked, best: load(course, mode), target: friend && course === friend.course ? friend.time : 0,
      seed: me.finish ? dareSeed(course, me.finish) : 0, hand, pad: padKind, intro: phase === "intro",
    };
    const key = JSON.stringify(h);
    if (key === shown) return;
    // the clock runs every frame; the page only needs it now and then
    const news = JSON.stringify([h.phase, h.paused, h.progress, h.course, h.mode, h.word, h.nth, h.count, h.warn, h.incoming, h.locked, h.hand, h.assist, h.quality, h.invert]);
    if (news === told && !force && !manual && clock - at < 0.09) return;
    shown = key; told = news; at = clock; onHud(h);
  }

  // ---------- size and pace ----------
  let scale = 1, ema = 16.7, checked = 0, steady = 0, ceiling = 1;
  const frames: number[] = [];
  function size() {
    if (!renderer || !stage) return;
    const w = root.clientWidth || 1, h = root.clientHeight || 1;
    let dpr = Math.min(devicePixelRatio || 1, 2);
    const most = [800_000, 2_100_000, 3_700_000][tierNow];
    dpr *= Math.min(1, Math.sqrt(most / (w * h * dpr * dpr)));
    renderer.setPixelRatio(1);
    renderer.setSize(Math.max(2, Math.round(w * dpr * scale)), Math.max(2, Math.round(h * dpr * scale)), false);
    stage.resize(canvas.width, canvas.height);
  }
  function adapt(ms: number) {
    ema += (Math.min(ms, 100) - ema) * 0.05;
    frames.push(ms); if (frames.length > 240) frames.shift();
    if ((checked += ms) < 1200) return;
    checked = 0;
    if (ema > 19.5 && scale > 0.55) { if (steady < 2) ceiling = scale * 0.94; scale = Math.max(0.55, scale * 0.85); steady = 0; size(); }
    else if (ema > 24 && quality === "auto" && wantTier > 0) { wantTier = tierNow - 1; if (phase === "title") { scale = 0.85; void build(); } }
    else if (ema < 17.4 && ++steady >= 4 && scale < ceiling) { scale = Math.min(ceiling, scale * 1.08); steady = 0; size(); }
  }

  function paint() { stage?.draw(); markers(); emit(); }
  function loop(now: number) {
    if (gone) return;
    raf = requestAnimationFrame(loop);
    const ms = last ? now - last : 16.7;
    last = now;
    gamepad();
    if (paused || manual || !stage) return;
    if (document.hidden) return;
    adapt(ms);
    advance(Math.min(ms / 1000, 0.05));
    paint();
  }

  // ---------- pause and leaving ----------
  function pause() {
    if (paused || (phase !== "race" && phase !== "intro" && phase !== "finish")) return;
    paused = true; keys.clear(); mouse.fire = false; touch.x = touch.y = 0; touch.fire = touch.boost = touch.brake = false;
    audio.sleep(); emit(true);
  }
  function resume() { if (!paused || held) return; paused = false; last = 0; padHeld = padWas.slice(); wake(); emit(true); }
  function view() { camera = camera === "chase" ? "cockpit" : "chase"; localStorage.setItem("jet.camera", camera); }

  const keydown = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey || locked) return;
    const flying = phase === "race" || phase === "intro";
    if (flying && (e.code === "KeyP" || e.code === "Escape")) { e.preventDefault(); paused ? resume() : pause(); return; }
    if (!flying || paused) return;
    if (["Space", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(e.code)) e.preventDefault();
    keys.add(e.code); hand = "keys"; wake();
    if (/^(Key[WASD]|Arrow)/.test(e.code)) mouse.on = false;
    if (e.repeat) return;
    if (e.code === "KeyE" || e.code === "KeyF") press.missile = true;
    if (e.code === "KeyQ") press.flare = true;
    if (e.code === "KeyC" || e.code === "KeyV") view();
    if (phase === "intro" && (e.code === "Space" || e.code === "Enter")) skip();
  };
  const keyup = (e: KeyboardEvent) => keys.delete(e.code);
  const move = (e: PointerEvent) => {
    if (e.pointerType !== "mouse" || phase !== "race") return;
    const h = root.clientHeight * 0.32;
    mouse.x = clamp((e.clientX - root.clientWidth / 2) / h); mouse.y = clamp((root.clientHeight / 2 - e.clientY) / h);
    if (Math.abs(e.movementX) + Math.abs(e.movementY) > 1) { mouse.on = true; if (hand !== "keys") hand = "keys"; }
  };
  const down = (e: PointerEvent) => {
    wake();
    if (e.pointerType !== "mouse") { if (hand !== "touch") { hand = "touch"; emit(true); } return; }
    if ((e.target as HTMLElement).closest("button, a, [data-ui]")) return;
    if (phase === "intro") return skip();
    if (phase !== "race") return;
    hand = "keys";
    if (e.button === 0) mouse.fire = true;
    if (e.button === 2) press.missile = true;
  };
  const up = (e: PointerEvent) => { if (e.pointerType === "mouse" && e.button === 0) mouse.fire = false; };
  const noMenu = (e: Event) => e.preventDefault();
  const blur = () => { keys.clear(); mouse.fire = false; pause(); };
  const hidden = () => { if (document.hidden) { pause(); audio.sleep(); last = 0; } else if (!paused) wake(); };
  const lean = (e: DeviceOrientationEvent) => {
    if (e.beta === null || e.gamma === null) return;
    const a = screen.orientation?.angle ?? 0;
    const [roll, pitch] = a === 90 ? [e.beta, -e.gamma] : a === 270 ? [-e.beta, e.gamma] : [e.gamma, e.beta];
    tilt ??= { b: pitch, g: roll };
    tiltNow = { x: clamp((roll - tilt.g) / 24), y: clamp((pitch - tilt.b) / 20) };
  };
  const lost = (e: Event) => { e.preventDefault(); pause(); };
  const restored = () => { stageKey = ""; void build(); };
  canvas.addEventListener("webglcontextlost", lost);
  canvas.addEventListener("webglcontextrestored", restored);
  root.addEventListener("pointermove", move);
  root.addEventListener("pointerdown", down);
  addEventListener("pointerup", up);
  root.addEventListener("contextmenu", noMenu);
  addEventListener("keydown", keydown);
  addEventListener("keyup", keyup);
  addEventListener("blur", blur);
  document.addEventListener("visibilitychange", hidden);
  const observer = new ResizeObserver(() => { size(); if (paused || manual) paint(); });
  observer.observe(root);
  raf = requestAnimationFrame(loop);
  emit(true);
  void build();

  return {
    start, skip, pause, resume, view,
    menu() { keys.clear(); attract(); },
    hold(v: boolean) { held = v; if (v) pause(); },
    mute(v: boolean) { muted = v; if (v) audio.wake(false); else wake(); },
    lock(v: boolean) { locked = v; },
    setSound(v: boolean) { localStorage.setItem(SOUND_KEY, v ? "1" : "0"); audio.wake(v && !muted && !paused); },
    choose(c: number, m: Mode) {
      mode = m;
      const next = Math.max(0, Math.min(COURSES - 1, c));
      if (next !== course) { course = next; void build(); } else emit(true);
    },
    options(o: { assist?: boolean; quality?: Quality; invert?: boolean }) {
      if (o.assist !== undefined) { assist = o.assist; localStorage.setItem("jet.assist", assist ? "1" : "0"); }
      if (o.invert !== undefined) { invert = o.invert; localStorage.setItem("jet.invert", invert ? "1" : "0"); }
      if (o.quality) { quality = o.quality; localStorage.setItem("jet.quality", quality); scale = 1; ceiling = 1; void build(); }
      emit(true);
    },
    stick(x: number, y: number) { touch.x = x; touch.y = y; if (hand !== "touch") { hand = "touch"; emit(true); } },
    button(b: Button, on: boolean) {
      if (hand !== "touch") hand = "touch";
      wake();
      if (b === "missile" || b === "flare") { if (on) press[b] = true; return; }
      touch[b] = on;
    },
    /** steering by leaning the phone; asks where the system wants to be asked */
    async tilt(on: boolean): Promise<boolean> {
      removeEventListener("deviceorientation", lean);
      tilt = null; tiltNow = { x: 0, y: 0 };
      if (!on) return false;
      const ask = (globalThis.DeviceOrientationEvent as any)?.requestPermission;
      if (ask && (await ask().catch(() => "denied")) !== "granted") return false;
      addEventListener("deviceorientation", lean);
      return true;
    },
    /** for tests and pictures: the clock stands and is moved by hand */
    manual(v: boolean) { manual = v; },
    auto(v: boolean) { auto = v; },
    advance(seconds: number, draw = true) { for (let t = 0; t < seconds - 1e-6; t += 1 / 30) advance(1 / 30); if (draw) paint(); else emit(true); },
    /** for tests and pictures: jump along the course */
    goto(z: number) {
      const was = auto; auto = true;
      while (race.jets[0].z < z && !race.jets[0].finish) { if (race.jets[0].hp < 60) race.jets[0].hp = 100; tick(); }
      auto = was; prev = pose(race); poses = pose(race); stage?.reset(); shotTime = 0;
      for (let i = 0; i < 40; i++) advance(1 / 30);
      paint();
    },
    peek: () => ({ race, phase, paused, ready: !!stage, camera, course, mode, tier: tierNow, scale, hand, pad: padKind, sound: audio.state(), width: canvas.width, height: canvas.height, frames: frames.slice(), info: stage?.info(), input: read(), ground: ground(course, race.jets[0].x, race.jets[0].z), middle: centre(course, race.jets[0].z) }),
    destroy() {
      gone = true; building++;
      cancelAnimationFrame(raf);
      observer.disconnect();
      canvas.removeEventListener("webglcontextlost", lost);
      canvas.removeEventListener("webglcontextrestored", restored);
      root.removeEventListener("pointermove", move);
      root.removeEventListener("pointerdown", down);
      removeEventListener("pointerup", up);
      root.removeEventListener("contextmenu", noMenu);
      removeEventListener("keydown", keydown);
      removeEventListener("keyup", keyup);
      removeEventListener("blur", blur);
      removeEventListener("deviceorientation", lean);
      document.removeEventListener("visibilitychange", hidden);
      stage?.dispose(); stage = null;
      renderer?.dispose();
      renderer?.forceContextLoss();
      renderer = null;
      audio.shut();
    },
  };
}
export type Jet = ReturnType<typeof createJet>;
