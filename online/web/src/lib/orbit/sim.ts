// The flight, pure and seeded: one glider circles a planet; holding dives, letting go drifts outwards.
// Everything lives on a flat strip, s along the orbit and h above the ground; only the drawing bends it round.
import { dayKey, hash, rng } from "../flow/course";

export const HZ = 120, STEP = 1 / HZ;
/** planet radius, and the radius the orbit's length is measured at */
export const RADIUS = 105, TRACK = 112;
/** what can be hit is smaller than what is seen, so that a near thing is a near thing */
export const SHIP = 0.32, AIR = 2.2, GROUND = 0.35, SOFT = 12, TOP = 15;
/** where the gate of a world stands the first time, and how much later it comes round again */
export const GATE_AT = 640, GATE_AGAIN = 240, GATE_R = 2.6;
export const SLING = 3;
export const WORLDS = 4; // ice, lava, gas, black hole

export type Item =
  | { k: "rock"; s: number; h: number; r: number }
  | { k: "moon"; s: number; h0: number; h1: number; r: number }
  | { k: "ring"; s: number; len: number; h: number; th: number }
  | { k: "erupt"; s: number; top: number; w: number }
  | { k: "wind"; s: number; len: number; a: number }
  | { k: "tide"; s: number; len: number };
export type Placed = Item & { id: number; min: number; done: boolean };
export type Mote = { s: number; h: number; got: boolean };
export type Cause = "" | "burn" | "crash" | "rock" | "moon" | "ring" | "erupt";
export type Event =
  | { type: "mote"; s: number; h: number; chain: number }
  | { type: "close"; s: number; h: number; points: number }
  | { type: "gate"; h: number; world: number }
  | { type: "arrive"; world: number }
  | { type: "miss" }
  | { type: "bounce" }
  | { type: "die"; cause: Cause };

const smooth = (t: number) => { const k = Math.max(0, Math.min(1, t)); return k * k * (3 - 2 * k); };
/** a moon swings across the line while one comes closer, and has left it when one is there */
export const moonH = (it: Extract<Item, { k: "moon" }>, ahead: number) => it.h1 + (it.h0 - it.h1) * smooth((ahead - 10) / 45);
/** an eruption rises while one comes closer */
export const eruptH = (it: Extract<Item, { k: "erupt" }>, ahead: number) => it.top * smooth(1 - (ahead - 9) / 40);
export const windA = (it: Extract<Item, { k: "wind" }>, s: number) => it.a * Math.sin(Math.PI * Math.max(0, Math.min(1, (s - it.s) / it.len)));

/** the first four come in order; after that every round of four is shuffled by the seed. There is no last planet. */
export function kindOf(seed: number, world: number): number {
  if (world < WORLDS) return world;
  const order = (round: number) => {
    const rand = rng(hash(seed + ":round:" + round)), list = [0, 1, 2, 3];
    for (let i = 3; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [list[i], list[j]] = [list[j], list[i]]; }
    return list;
  };
  const round = Math.floor(world / WORLDS), here = order(round)[world % WORLDS];
  // never the same sort twice in a row where two rounds meet
  if (world % WORLDS === 0 && here === kindOf(seed, world - 1)) return order(round)[1];
  if (world % WORLDS === 1 && order(round)[0] === kindOf(seed, world - 2)) return order(round)[0];
  return here;
}
/** rises slowly and stops at a ceiling that stays fair */
export const hardness = (world: number) => 1 - Math.exp(-world / 8);
export const worldSpeed = (world: number) => 21 + 9 * hardness(world);
export const dailySeed = (day = dayKey()) => hash("orbit:" + day);
export const gravity = { dive: 17, rise: 13, drag: 1.9 };

/** one planet's course: a smooth good line, light along it, and dangers beside it */
export function makeWorld(seed: number, world: number) {
  const rand = rng(hash(seed + ":" + world)), between = (a: number, b: number) => a + rand() * (b - a);
  const kind = kindOf(seed, world), hard = hardness(world);
  // later planets borrow an idea from another sort, and every second round has a twin in the sky
  const round = Math.floor(world / WORLDS), guest = round ? (kind + 1 + Math.floor(rand() * 3)) % WORLDS : kind, twin = round % 2 === 1;
  // the first planet opens the same way every time: one swoop down, one up, and again, with nothing in the way
  const opening: [number, number][] = world === 0 ? [[0, 8], [40, 8], [90, 4.4], [142, 9.4], [194, 4.2], [246, 9], [300, 8.4], [352, 4.6], [404, 8.6]] : [[0, 8], [46, 8]];
  const items: Placed[] = [], motes: Mote[] = [], knots: [number, number][] = [...opening];
  let end = knots[knots.length - 1][0], placed = world === 0 ? 440 : 70, moteAt = 24, nid = 0;

  /** the good line; knots are far enough apart for the glider to follow it */
  function lineAt(s: number) {
    while (end < s + 1) {
      const [ps, ph] = knots[knots.length - 1];
      const len = between(34, 48) - 6 * hard;
      let h = between(2.9, 10.6);
      const most = len * 0.13;
      h = Math.max(ph - most, Math.min(ph + most, h));
      // no long flat stretches: that would be no flying at all
      if (Math.abs(h - ph) < 1.8) h = ph > 6.6 ? ph - between(2.2, most) : ph + between(2.2, most);
      end = ps + len;
      knots.push([end, h]);
    }
    let i = knots.length - 1;
    while (i > 0 && knots[i - 1][0] >= s) i--;
    if (i === 0) return knots[0][1];
    const [a, ha] = knots[i - 1], [b, hb] = knots[i];
    return ha + (hb - ha) * smooth((s - a) / (b - a));
  }
  /** how far the line wanders between two places */
  function span(a: number, b: number): [number, number] {
    let lo = 99, hi = -99;
    for (let s = a; s <= b; s += 2) { const h = lineAt(s); lo = Math.min(lo, h); hi = Math.max(hi, h); }
    return [lo, hi];
  }
  const add = (it: Item) => items.push({ ...it, id: nid++, min: 99, done: false });
  const free = () => between(3.3, 4.2) - 1.4 * hard + (world === 0 ? 0.7 : 0); // room between the line and a danger

  function rocks(s: number) {
    const count = 2 + Math.floor(rand() * (2 + 3 * hard)), side = rand() < 0.5 ? -1 : 1;
    for (let i = 0; i < count; i++) {
      const at = s + i * between(4.5, 7), r = between(0.6, 1.1), way = i % 3 === 2 ? -side : side;
      let h = lineAt(at) + way * (free() * 0.75 + r + SHIP);
      if (h < 0.9 || h > TOP - 1) h = lineAt(at) - way * (free() * 0.75 + r + SHIP);
      if (h >= 0.9 && h <= TOP - 1) add({ k: "rock", s: at, h, r });
    }
  }
  function ring(s: number) {
    const len = between(30, 50), [lo, hi] = span(s - 4, s + len + 4), th = 0.7;
    const gap = 1.5 - 0.5 * hard + SHIP + th / 2;
    const under = lo - gap, over = hi + gap;
    const h = under > AIR + 0.8 && (rand() < 0.65 || over > TOP - 1) ? under : over;
    if (h < TOP - 0.5) add({ k: "ring", s, len, h, th });
    else rocks(s);
  }
  function moon(s: number) {
    const r = between(1.6, 2.6), side = lineAt(s) > 6.6 ? -1 : 1;
    const [lo, hi] = span(s - r - 3, s + r + 3), at = side > 0 ? hi : lo;
    const h1 = at + side * (free() * 0.6 + r + SHIP), h0 = at - side * (r + 2.5);
    add({ k: "moon", s, h0, h1, r });
  }
  // and then meets one danger of each sort: one to stay above, one to stay below, one wall
  if (world === 0) {
    add({ k: "rock", s: 246, h: 5.2, r: 0.9 });
    add({ k: "rock", s: 352, h: 8.4, r: 0.9 });
    add({ k: "ring", s: 392, len: 26, h: 3.4, th: 0.7 });
  }
  function place(s: number) {
    const roll = rand();
    const kind_ = rand() < 0.35 ? guest : kind;
    if (kind_ === 0) { if (roll < 0.45) ring(s); else if (roll < 0.8) rocks(s); else moon(s); }
    else if (kind_ === 1) {
      const top = Math.min(...span(s - 3, s + 3)) - free() * 0.7 - SHIP;
      if (roll < 0.55 && top > 1.6) add({ k: "erupt", s, top, w: 1.6 });
      else if (roll < 0.8) rocks(s); else moon(s);
    } else if (kind_ === 2) {
      if (roll < 0.45) add({ k: "wind", s, len: between(30, 46), a: (rand() < 0.5 ? -1 : 1) * between(5.5, 8) });
      else if (roll < 0.75) moon(s); else rocks(s);
    } else {
      if (roll < 0.4) add({ k: "tide", s, len: between(24, 36) });
      else if (roll < 0.75) rocks(s); else ring(s);
    }
  }

  // Every passage is proven before it is seen: a flyer goes ahead along the good line with the same
  // two moves a player has, and whatever it cannot get past is taken away again.
  const ahead = { s: 0, h: 8, vh: 0, v: worldSpeed(world), tick: 0 };
  let gateAt = GATE_AT;
  function prove(to: number) {
    while (ahead.s < to) {
      const held = steer(api, ahead.s, ahead.h, ahead.vh, ahead.v, gateAt);
      [ahead.h, ahead.vh] = drift(ahead.h, ahead.vh, held, forces(api, ahead.s));
      ahead.v += (speedFor(world, ahead.h) - ahead.v) * STEP * 2.6;
      ahead.s += ahead.v * STEP;
      if (ahead.s > gateAt) gateAt += GATE_AGAIN;
      // a few times a metre is plenty
      if (ahead.tick++ % 3) continue;
      for (let i = 0; i < items.length && items[i].s - 6 <= ahead.s; i++) if (gapTo(items[i], ahead.s, ahead.h) < 0.35) items.splice(i--, 1);
    }
  }

  const api = {
    seed, world, kind, guest, round, twin, items, motes,
    /** throw away what lies behind, so that a flight of any length costs the same */
    prune(s: number): number {
      while (items.length && items[0].s + lengthOf(items[0]) < s - 20) items.shift();
      while (knots.length > 3 && knots[1][0] < s - 60) knots.shift();
      let gone = 0;
      while (gone < motes.length && motes[gone].s < s - 20) gone++;
      motes.splice(0, gone);
      return gone;
    },
    lineAt,
    /** the gate stands on the line */
    gateH: (at: number) => Math.max(3.2, Math.min(10, lineAt(at))),
    until(to: number) {
      while (placed < to) {
        const s = placed;
        // one new planet starts gently
        const had = items.length;
        place(s + between(0, 6));
        let end_ = s + 8;
        for (let i = had; i < items.length; i++) end_ = Math.max(end_, items[i].s + lengthOf(items[i]));
        // after wind or tide there is room to find the line again
        const pushed = items.length > had && (items[had].k === "wind" || items[had].k === "tide");
        placed = end_ + between(12, 30) - 9 * hard + (pushed ? 26 : 0);
      }
      while (moteAt < to) {
        const count = 7 + Math.floor(rand() * 6);
        for (let i = 0; i < count; i++) { motes.push({ s: moteAt, h: lineAt(moteAt), got: false }); moteAt += 3.2; }
        moteAt += between(9, 18);
      }
      prove(to - 8);
      return items;
    },
  };
  return api;
}
export type World = ReturnType<typeof makeWorld>;

export function newRun(seed: number) {
  const world = makeWorld(seed, 0);
  world.until(160);
  return {
    seed, world, index: 0, tick: 0, s: 0, h: 8, vh: 0, v: worldSpeed(0), held: false,
    heat: 0, points: 0, chain: 0, chainT: 0, topChain: 0, motes: 0, closes: 0, worlds: 0,
    state: "fly" as "fly" | "sling" | "dead", cause: "" as Cause, killer: -1,
    gate: GATE_AT, gateH: world.gateH(GATE_AT), slingT: 0, next: null as World | null, grace: 0, mote: 0,
  };
}
export type Run = ReturnType<typeof newRun>;

/** for tests: stand at the start of another planet */
export function jump(r: Run, index: number) {
  r.index = index; r.world = makeWorld(r.seed, index); r.world.until(160);
  r.s = 0; r.h = 8; r.vh = 0; r.slingT = 0; r.mote = 0; r.gate = GATE_AT; r.gateH = r.world.gateH(GATE_AT); r.state = "fly"; r.grace = 1; r.heat = 0;
}
export const score = (r: Run) => Math.floor(r.points);
/** x1 .. x6 from the chain */
export const mult = (r: Run) => 1 + Math.min(5, Math.floor(r.chain / 6));
/** flying low counts up to three times */
export const low = (h: number) => 1 + 2 * smooth((8 - h) / 5.5);
export const speedFor = (world: number, h: number) => worldSpeed(world) * (1.42 - 0.62 * smooth((h - 1) / 12));
export const lapOf = (s: number) => s / (Math.PI * 2 * TRACK);

/** the vertical part of one step, also used to show where the current input leads */
export function drift(h: number, vh: number, held: boolean, extra: number): [number, number] {
  let a = (held ? -gravity.dive : gravity.rise) + extra;
  if (h > SOFT) a -= (h - SOFT) * 9;
  vh += a * STEP;
  vh *= 1 - gravity.drag * STEP;
  // the air is thick: it slows a dive, so there is a moment to pull out of it
  if (h < AIR && vh < 0) vh *= 1 - 7 * STEP;
  h += vh * STEP;
  if (h > TOP) { h = TOP; vh = Math.min(0, vh); }
  return [h, vh];
}
export function forces(w: World, s: number): number {
  let a = 0;
  for (const it of w.items) {
    if (it.k === "wind" && s > it.s && s < it.s + it.len) a += windA(it, s);
    else if (it.k === "tide" && s > it.s && s < it.s + it.len) a -= 7 * Math.sin((Math.PI * (s - it.s)) / it.len);
  }
  return a;
}

/** gap between the glider and a danger right now; negative means they touch */
export function gapTo(it: Item, s: number, h: number): number {
  const d = it.s - s;
  if (it.k === "rock") return Math.hypot(d, it.h - h) - it.r * 0.72 - SHIP;
  if (it.k === "moon") return Math.hypot(d, moonH(it, d) - h) - it.r * 0.84 - SHIP;
  if (it.k === "ring") return s < it.s || s > it.s + it.len ? 99 : Math.abs(h - it.h) - it.th * 0.36 - SHIP;
  if (it.k === "erupt") {
    const top = eruptH(it, d);
    return Math.hypot(Math.max(0, Math.abs(d) - it.w * 0.45), Math.max(0, h - top + 0.25)) - SHIP;
  }
  return 99;
}
function lengthOf(it: Item) { return (it.k === "ring" || it.k === "wind" || it.k === "tide" ? it.len : 0); }

function die(r: Run, cause: Cause, killer: number, events: Event[]) {
  r.state = "dead"; r.cause = cause; r.killer = killer;
  events.push({ type: "die", cause });
}
function gain(r: Run, n: number) {
  r.chain += n; r.chainT = 4;
  r.topChain = Math.max(r.topChain, r.chain);
}

export function step(r: Run, held: boolean, events: Event[]) {
  if (r.state === "dead") return;
  r.tick++;
  r.held = held;
  if (r.state === "sling") {
    r.slingT += STEP / SLING;
    // thrown out of one orbit and settling into the next, without a hand on it
    r.h += (8 - r.h) * STEP * 1.6; r.vh *= 1 - 3 * STEP;
    r.v = worldSpeed(r.index) * (1 + 2.2 * Math.sin(Math.PI * Math.min(1, r.slingT)));
    r.s += r.v * STEP;
    if (r.slingT >= 1) {
      r.index++; r.worlds++;
      r.world = r.next!; r.next = null;
      r.s = 0; r.vh = 0; r.slingT = 0; r.mote = 0; r.gate = GATE_AT; r.gateH = r.world.gateH(GATE_AT);
      r.state = "fly"; r.grace = 1;
      events.push({ type: "arrive", world: r.index });
    }
    return;
  }
  const w = r.world;
  w.until(r.s + 150);
  if (r.tick % HZ === 0) r.mote = Math.max(0, r.mote - w.prune(r.s));
  const prevS = r.s;
  [r.h, r.vh] = drift(r.h, r.vh, held, forces(w, r.s));
  r.v += (speedFor(r.index, r.h) - r.v) * STEP * 2.6;
  r.s += r.v * STEP;
  r.points += r.v * STEP * low(r.h) * mult(r) * 0.5;
  if (r.grace > 0) r.grace -= STEP;

  // the air: heats, then burns; climbing out cools
  if (r.h < AIR) r.heat += STEP * (0.5 + (AIR - r.h) * 0.6);
  else r.heat = Math.max(0, r.heat - STEP * 0.8);
  // over the very first stretch the ground throws one back: nobody ends before knowing what the button does
  if (r.index === 0 && r.s < 220 && r.h < 0.9) { r.h = 0.9; r.vh = 6; r.heat = 0; events.push({ type: "bounce" }); }
  if (r.h < GROUND) return die(r, "crash", -1, events);
  if (r.heat >= 1) return die(r, "burn", -1, events);

  if (r.chain && (r.chainT -= STEP) <= 0) r.chain = 0;
  const motes = w.motes;
  while (r.mote < motes.length && motes[r.mote].s <= r.s) {
    const m = motes[r.mote++];
    if (Math.abs(m.h - r.h) < 1.25) {
      m.got = true; r.motes++; gain(r, 1);
      r.points += 10 * mult(r) * low(r.h);
      events.push({ type: "mote", s: m.s, h: m.h, chain: r.chain });
    }
  }

  for (let i = 0; i < w.items.length; i++) {
    const it = w.items[i];
    if (it.done) continue;
    if (it.s - r.s > 6) break;
    if (it.k === "wind" || it.k === "tide") { if (r.s > it.s + it.len) it.done = true; continue; }
    const gap = gapTo(it, r.s, r.h);
    it.min = Math.min(it.min, gap);
    if (gap < 0) return die(r, it.k, it.id, events);
    if (r.s > it.s + lengthOf(it) + 3) {
      it.done = true;
      if (it.min < 1.15) {
        r.closes++; gain(r, 3);
        const points = Math.round((it.k === "moon" || it.k === "ring" ? 150 : 80) * mult(r));
        r.points += points;
        events.push({ type: "close", s: r.s, h: r.h, points });
      }
    }
  }

  if (prevS < r.gate && r.s >= r.gate) {
    if (Math.abs(r.h - r.gateH) < GATE_R) {
      r.state = "sling"; r.slingT = 0; r.heat = 0; gain(r, 5);
      r.points += 500 * mult(r);
      r.next = makeWorld(r.seed, r.index + 1);
      r.next.until(160);
      events.push({ type: "gate", h: r.h, world: r.index });
    } else {
      r.gate += GATE_AGAIN; r.gateH = w.gateH(r.gate);
      events.push({ type: "miss" });
    }
  }
}

/** hold or not, to stay on the good line */
function steer(w: World, s: number, h: number, vh: number, v: number, gate: number): boolean {
  let to = w.lineAt(s + v * 0.34);
  if (gate - s < 40) to += (w.gateH(gate) - to) * smooth((40 - (gate - s)) / 25);
  // a push from wind or tide is met before it arrives
  return h + vh * 0.36 + forces(w, s + 4) * 0.03 > to;
}
/** flies the good line; for the title screen and the tests */
export const bot = (r: Run): boolean => r.state === "fly" && steer(r.world, r.s, r.h, r.vh, r.v, r.gate);
