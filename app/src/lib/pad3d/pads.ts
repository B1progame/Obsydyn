// The three controllers: DualSense, Xbox and Switch Pro, described in millimetres. No brand marks.
import { assemble, hands, start, circle, rounded, type Blueprint, type Look } from './build'
import { cap, curve, field, gauss, mirrored, smooth, wire, type P2 } from './mesh'

export type PadKind = 'ps' | 'xbox' | 'switch'

const turn = (pts: P2[], a: number): P2[] => pts.map(([x, v]) => [x * Math.cos(a) - v * Math.sin(a), x * Math.sin(a) + v * Math.cos(a)])
const moved = (pts: P2[], x: number, v: number): P2[] => pts.map(p => [p[0] + x, p[1] + v])
/** a soft curve through the points, not closed */
const open = (pts: P2[]): P2[] => pts.slice(0, -1).flatMap((b, i) => {
  const a = pts[i - 1] ?? b, c = pts[i + 1], d = pts[i + 2] ?? c
  return Array.from({ length: 6 }, (_, j) => {
    const t = j / 6
    return [0, 1].map(k => 0.5 * (2 * b[k] + (c[k] - a[k]) * t + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * t * t + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * t * t * t)) as P2
  })
}).concat([pts[pts.length - 1]])
const flip = (pts: P2[]): P2[] => pts.map(([x, v]) => [-x, v] as P2).reverse()

const LETTER: Record<string, [P2[], boolean?][]> = {
  A: [[[[-1.8, -2.5], [0, 2.5], [1.8, -2.5]]], [[[-1.05, -0.8], [1.05, -0.8]]]],
  B: [[[[-1.4, -2.5], [-1.4, 2.5], [0.5, 2.5], [1.35, 1.9], [1.35, 0.8], [0.5, 0.15], [-1.4, 0.15]]], [[[0.5, 0.15], [1.6, -0.55], [1.6, -1.75], [0.7, -2.5], [-1.4, -2.5]]]],
  X: [[[[-1.7, -2.5], [1.7, 2.5]]], [[[-1.7, 2.5], [1.7, -2.5]]]],
  Y: [[[[-1.8, 2.5], [0, 0.1], [1.8, 2.5]]], [[[0, 0.1], [0, -2.5]]]],
}
const DIRS: [string, number][] = [['DUp', 0], ['DLeft', Math.PI / 2], ['DDown', Math.PI], ['DRight', -Math.PI / 2]]

function dualsense(): Blueprint {
  const looks: Record<string, Look> = {
    shell: { color: '#e7e9ef', rough: 0.44, grain: 0.22 },
    dark: { color: '#353741', rough: 0.38, grain: 0.3 },
    key: { color: '#d9dce6', rough: 0.14, coat: 1 },
    ink: { color: '#666b7a', rough: 0.45 },
    gloss: { color: '#24262e', rough: 0.2, coat: 0.6 },
    trigger: { color: '#2c2e37', rough: 0.3 },
    rubber: { color: '#3e4049', rough: 0.66, grain: 0.55 },
    hole: { color: '#000000', rough: 0.3 },
    rim: { color: '#585b66', rough: 0.3 },
    joint: { color: '#0b0b0e', rough: 0.6 },
    print: { color: '#8b909e', rough: 0.5 },
    white: { color: '#ffffff', rough: 0.3, glow: 0.9 },
    bar: { color: '#3d7bff', rough: 0.3 },
  }
  const H = hands({ face: 14, back: -12, grip: -34, end: -27 })
  const middle = curve(mirrored([[0, 23], [26, 22.5], [36, 19.5], [41.5, 13], [43, 3], [43.8, -8], [47, -19], [51.5, -31], [56.5, -44], [62, -56], [66, -68], [30, -74], [0, -74]]), 6)
  // kept as a grid: the shell asks for it at every point
  const inner = field(middle, 0, 0.7)
  const s = start(looks, {
    half: [[0, 48.6], [20, 48.8], [34, 50], [46, 51.3], [58, 50.2], [67.5, 46], [73.5, 38], [76.8, 27], [79.2, 13], [80.5, 0], [80.2, -14], [78.6, -28], [76.6, -41], [73.8, -50.5], [67.5, -56.8], [58.5, -57], [52, -51], [47.5, -39], [41, -28], [34, -21], [25, -17.5], [12, -16.4], [0, -16.2]],
    top: (x, v) => H.top(x, v) + 1.8 * gauss(Math.abs(x) - 50.3, v - 24, 17),
    bottom: H.bottom,
    radius: H.radius,
    // the dark middle: under the touchpad, around the sticks, and down the inside of both grips
    second: inner,
    looks: ['dark', 'shell'],
    wells: [[-26.5, 2, 13], [26.5, 2, 13], [50.3, 34.6, 6.5], [60.9, 24, 6.5], [50.3, 13.4, 6.5], [39.7, 24, 6.5], [-50.5, 24, 15]],
  })
  s.seam('joint', 0.45)

  // face keys and the marks on them
  const faces: [string, number, number, [P2[], boolean?][]][] = [
    ['BtnY', 50.3, 34.6, [[[[0, 2.9], [-2.6, -1.6], [2.6, -1.6]], true]]],
    ['BtnB', 60.9, 24, [[circle(2.5, 2.5, 32), true]]],
    ['BtnA', 50.3, 13.4, [[[[-2.2, -2.2], [2.2, 2.2]]], [[[-2.2, 2.2], [2.2, -2.2]]]]],
    ['BtnX', 39.7, 24, [[rounded(4.5, 4.5, 0.3), true]]],
  ]
  for (const [name, x, v, marks] of faces) {
    s.ring('joint', x, v, 6.05, 0.55, -0.15)
    s.key({ name, x, v, outline: circle(5.6), look: 'key', h: 2.7, dome: 0.55, bevel: 1.1, marks, width: 0.62 })
  }
  // the four separate direction keys, pointed toward the middle
  const arrow: P2[] = [[0, -6], [4.5, -1.6], [4.5, 4], [3.3, 5.2], [-3.3, 5.2], [-4.5, 4], [-4.5, -1.6]]
  for (const [name, a] of DIRS) {
    const [dx, dv] = turn([[0, 8.4]], a)[0]
    const shape = turn(arrow, a)
    s.add('joint', s.trace(moved(shape, -50.5 + dx, 24 + dv), 0.55, -0.1, true))
    s.key({ name, x: -50.5 + dx, v: 24 + dv, outline: shape, look: 'key', h: 2.5, dome: 0.15, bevel: 1, fill: turn([[0, 3.6], [-1.7, 1.3], [1.7, 1.3]], a) })
  }

  // touchpad: a plate of its own with the light strips in the slits beside it
  const padShape: P2[] = [[0, 18.8], [23.5, 19], [28, 20.5], [30.4, 24.5], [31.6, 30], [35, 46], [35, 49], [33, 51], [20, 51.4], [0, 51.5]]
  const whole = curve([...padShape, ...flip(padShape).slice(1, -1)], 4)
  const flat = (x: number, v: number) => s.top(x, v < 36 ? v : 36 + 6 * (1 - Math.exp((36 - v) / 6)))
  s.add('joint', wire(whole.map(([x, v]) => [x, flat(x, v) + 0.15, v]), 0.8, true))
  s.piece('Touchpad', [0, 0, 0], [{ look: 'shell', data: cap(whole, { h: 1.7, bevel: 1.1, depth: 2, base: flat, ease: 1 }), name: 'Pad' }])
  const slit: P2[] = [[22, 17.4], [26, 18], [29.6, 19.6], [32.2, 23.6], [33.4, 29], [36.6, 45], [36.8, 48.4]]
  for (const side of [open(slit), open(flip(slit))]) {
    s.add('bar', wire(side.map(([x, v]) => [x, flat(x, v) + 0.55, v]), 0.85), 'LightBar')
  }
  for (let i = -2; i <= 2; i++) s.spot(i ? 'print' : 'white', i * 2.3, 16.3, circle(0.55, 0.55, 12), 0.2)

  s.stick('StickL', -26.5, 2, { cap: 'rubber', stem: 'gloss', well: 'trigger', rim: 'rim' })
  s.stick('StickR', 26.5, 2, { cap: 'rubber', stem: 'gloss', well: 'trigger', rim: 'rim' })

  // speaker, the middle button (a plain ring, no mark), mute and microphone
  for (const [v, n] of [[12.6, 6], [10.4, 5], [8.2, 4]]) for (let i = 0; i < n; i++) s.spot('hole', (i - (n - 1) / 2) * 2.35, v, circle(0.85, 0.85, 12), 0.35)
  s.key({ name: 'Guide', x: 0, v: 1.2, outline: circle(5.4, 4.3), look: 'gloss', h: 2.2, dome: 0.8, bevel: 1.2, marks: [[circle(1.7, 1.7, 24), true]], width: 0.45, ink: 'print' })
  s.ring('joint', 0, 1.2, 5.6, 0.4, -0.1)
  s.key({ name: 'Mute', x: 0, v: -7.2, outline: rounded(10.5, 3.6, 1.7), look: 'gloss', h: 1.6, dome: 0.1, bevel: 0.8, marks: [[[[-2.4, 0], [2.4, 0]]]], width: 0.5, ink: 'print' })
  s.spot('hole', 0, -12.4, circle(0.85, 0.85, 12), 0.2)

  // Create and Options, with their small printed signs
  for (const [name, side] of [['Back', -1], ['Start', 1]] as const) {
    const x = side * 39.6, v = 40.5
    s.add('joint', s.trace(moved(rounded(4.9, 9.7, 2.4, side * 0.2), x, v), 0.45, -0.1, true))
    s.key({ name, x, v, outline: rounded(4.1, 8.9, 2, side * 0.2), look: 'key', h: 2, dome: 0.3, bevel: 1 })
  }
  for (const d of [-1.1, 0, 1.1]) s.add('print', s.trace([[38.4 - 0.2, 47.6 + d], [41.2, 47.6 + d]], 0.2, 0.05))
  for (const d of [-0.5, 0, 0.5]) s.add('print', s.trace([[-39.9 + d * 2, 46.8], [-39.9 + d * 4.4, 48.8]], 0.2, 0.05))

  const bumper: P2[] = [[39, 44], [39.5, 52.3], [48, 55], [59, 53.3], [68, 47.5], [70.5, 41], [60, 40], [49, 42]]
  const trigger: P2[] = [[42, 38], [42, 51.5], [46, 55.8], [56, 56.3], [63.5, 52.5], [67.5, 45], [67.5, 37], [55, 36]]
  for (const [lb, lt, f] of [['LB', 'LT', flip], ['RB', 'RT', (p: P2[]) => p]] as const) {
    s.shoulder(lb, 'trigger', f(bumper), 0.5, 9.5, 3.6, [5, 46])
    s.shoulder(lt, 'trigger', f(trigger), -22, -2.5, 5.5, [-3, 42], 3)
  }
  // the socket on the top edge
  s.add('hole', wire([-4.2, -2.1, 0, 2.1, 4.2].map(x => [x, 0.5, 47.6]), 1.9))
  return s.bp
}

function xbox(): Blueprint {
  const looks: Record<string, Look> = {
    shell: { color: '#454853', rough: 0.4, grain: 0.3 },
    grip: { color: '#3a3d47', rough: 0.6, grain: 0.45 },
    key: { color: '#202228', rough: 0.1, coat: 1 },
    pad: { color: '#33353e', rough: 0.24, coat: 0.5 },
    ink: { color: '#c9ccd6', rough: 0.4 },
    inkA: { color: '#6fd06a', rough: 0.35 }, inkB: { color: '#ee5355', rough: 0.35 }, inkX: { color: '#4d97ee', rough: 0.35 }, inkY: { color: '#efcb45', rough: 0.35 },
    trigger: { color: '#2e3038', rough: 0.3 },
    rubber: { color: '#30323a', rough: 0.7, grain: 0.55 },
    stem: { color: '#33353d', rough: 0.25 },
    hole: { color: '#050507', rough: 0.9 },
    rim: { color: '#565964', rough: 0.22 },
    joint: { color: '#08080a', rough: 0.6 },
  }
  const H = hands({ face: 15, back: -13, grip: -34, end: -27 })
  const s = start(looks, {
    half: [[0, 43.5], [15, 44], [27, 46.5], [40, 49.8], [52, 48.5], [63, 42], [70.5, 30], [74.5, 16], [76.8, 2], [78, -15], [77, -32], [73, -44], [68, -51], [61.5, -52.5], [55, -49], [47, -38], [39, -28], [30, -22.5], [16, -20.5], [0, -20]],
    top: (x, v) => H.top(x, v) + 1.5 * gauss(Math.abs(x) - 42, v - 17, 18),
    bottom: H.bottom,
    radius: H.radius,
    second: (x, v) => 54 + 12 * smooth(-10, 40, v) + 3 * smooth(-30, -55, v) - Math.abs(x),
    looks: ['grip', 'shell'],
    wells: [[-44, 18, 13], [22, -5, 13], [42, 28, 6.5], [53, 17, 6.5], [42, 6, 6.5], [31, 17, 6.5], [-23, -5, 15.5], [0, 32, 8.5]],
  })
  s.seam('joint', 0.4)
  s.stick('StickL', -44, 18, { cap: 'rubber', stem: 'stem', well: 'joint', rim: 'rim' })
  s.stick('StickR', 22, -5, { cap: 'rubber', stem: 'stem', well: 'joint', rim: 'rim' })
  for (const [n, x, v] of [['A', 42, 6], ['B', 53, 17], ['X', 31, 17], ['Y', 42, 28]] as const) {
    s.ring('joint', x, v, 6.1, 0.6, -0.15)
    s.key({ name: `Btn${n}`, x, v, outline: circle(5.6), look: 'key', h: 3, dome: 0.8, bevel: 1.2, marks: LETTER[n], width: 0.9, ink: `ink${n}` })
  }
  // one cross in a round dish
  s.spot('pad', -23, -5, circle(14.4), 0.35)
  s.ring('rim', -23, -5, 14.6, 0.7, 0.1)
  const level = s.top(-23, -5) + 0.8
  const arm: P2[] = [[-4.1, -4], [4.1, -4], [4.1, 7.2], [3, 8.3], [-3, 8.3], [-4.1, 7.2]]
  for (const [name, a] of DIRS) {
    const [dx, dv] = turn([[0, 8]], a)[0]
    s.key({ name, x: -23 + dx, v: -5 + dv, outline: turn(arm, a), look: 'key', h: 2.4, dome: 0, bevel: 0.7, level: true })
    s.bp.pieces[s.bp.pieces.length - 1].at[1] = level
  }
  s.add('key', cap(rounded(8.2, 8.2, 0.5), { h: 2.3, bevel: 0.2, depth: 2, at: [-23, -5], base: () => level }), 'DpadMid')

  s.ring('joint', 0, 32, 8, 0.6, -0.1)
  s.key({ name: 'Guide', x: 0, v: 32, outline: circle(7.4), look: 'pad', h: 2.6, dome: 0.9, bevel: 1.3, marks: [[circle(3.9, 3.9, 40), true]], width: 0.6 })
  for (const [name, x, marks] of [
    ['Back', -12, [[rounded(2.6, 2.2, 0.2).map(([a, b]) => [a - 0.6, b + 0.6] as P2), true], [rounded(2.6, 2.2, 0.2).map(([a, b]) => [a + 0.6, b - 0.6] as P2), true]]],
    ['Start', 12, [1.2, 0, -1.2].map(d => [[[-1.8, d], [1.8, d]]])],
  ] as const) s.key({ name, x, v: 17, outline: circle(4.3), look: 'pad', h: 2.1, dome: 0.4, bevel: 0.9, marks: marks as any, width: 0.4 })
  s.key({ name: 'Capture', x: 0, v: 8, outline: rounded(8, 4.6, 2.2), look: 'pad', h: 1.8, dome: 0.2, bevel: 0.8, marks: [[[[-1.6, -0.2], [-1.6, -1.2], [1.6, -1.2], [1.6, -0.2]]], [[[0, -0.5], [0, 1.4]]], [[[-0.8, 0.6], [0, 1.4], [0.8, 0.6]]]], width: 0.38 })

  const bumper: P2[] = [[22, 41], [23, 49], [38, 52.5], [52, 50.5], [62, 43], [65, 35], [55, 37], [40, 42]]
  const trigger: P2[] = [[36, 36], [35.5, 51], [39, 55], [49, 55], [57, 51], [61, 44], [61, 35], [48, 34]]
  for (const [lb, lt, f] of [['LB', 'LT', flip], ['RB', 'RT', (p: P2[]) => p]] as const) {
    s.shoulder(lb, 'pad', f(bumper), 0, 10, 3.8, [5, 45])
    s.shoulder(lt, 'trigger', f(trigger), -23, -2.5, 6, [-3, 40], 3)
  }
  s.add('hole', wire([-4, -2, 0, 2, 4].map(x => [x, 0, 42.6]), 1.9))
  return s.bp
}

function switchPro(): Blueprint {
  const looks: Record<string, Look> = {
    shell: { color: '#383b45', rough: 0.24, grain: 0.08 },
    grip: { color: '#60646f', rough: 0.55, grain: 0.6 },
    key: { color: '#24262d', rough: 0.14, coat: 1 },
    ink: { color: '#e4e7f0', rough: 0.4 },
    trigger: { color: '#282a31', rough: 0.28 },
    rubber: { color: '#2e3037', rough: 0.72, grain: 0.55 },
    stem: { color: '#30323a', rough: 0.25 },
    hole: { color: '#050507', rough: 0.9 },
    rim: { color: '#51545f', rough: 0.22 },
    joint: { color: '#08080a', rough: 0.6 },
  }
  const H = hands({ face: 14, back: -12, grip: -32, end: -26 })
  const s = start(looks, {
    half: [[0, 42], [15, 42.5], [30, 44.5], [44, 46.8], [57, 45], [67, 38.5], [73, 28], [75.8, 14], [77, -4], [77.5, -22], [76, -38], [71.5, -50], [65.5, -55.5], [58.5, -55], [53, -50], [46.5, -39], [39, -29], [30, -23], [16, -21.3], [0, -21]],
    top: (x, v) => H.top(x, v) + 1.2 * gauss(Math.abs(x) - 42, v - 18, 18),
    bottom: H.bottom,
    radius: H.radius,
    second: (x, v) => 37 + (v + 25) * 0.52 + 3 * smooth(5, -25, v) - Math.abs(x),
    looks: ['grip', 'shell'],
    wells: [[-45, 19, 13], [23, -5, 13], [42, 28.6, 6.5], [52.6, 18, 6.5], [42, 7.4, 6.5], [31.4, 18, 6.5], [-24, -5, 13]],
  })
  s.seam('joint', 0.45)
  s.stick('StickL', -45, 19, { cap: 'rubber', stem: 'stem', well: 'joint', rim: 'rim' })
  s.stick('StickR', 23, -5, { cap: 'rubber', stem: 'stem', well: 'joint', rim: 'rim' })
  // Nintendo's order: B at the bottom, A on the right
  for (const [name, letter, x, v] of [['BtnA', 'B', 42, 7.4], ['BtnB', 'A', 52.6, 18], ['BtnX', 'Y', 31.4, 18], ['BtnY', 'X', 42, 28.6]] as const) {
    s.ring('joint', x, v, 6.1, 0.6, -0.15)
    s.key({ name, x, v, outline: circle(5.6), look: 'key', h: 3, dome: 0.7, bevel: 1.1, marks: LETTER[letter], width: 0.85 })
  }
  const arm: P2[] = [[-3.9, -4], [3.9, -4], [3.9, 8], [3, 8.9], [-3, 8.9], [-3.9, 8]]
  const level = s.top(-24, -5) + 0.2
  for (const [name, a] of DIRS) {
    const [dx, dv] = turn([[0, 7.7]], a)[0]
    s.key({ name, x: -24 + dx, v: -5 + dv, outline: turn(arm, a), look: 'key', h: 2.6, dome: 0, bevel: 0.8, level: true, fill: turn([[0, 3], [-1.5, 0.9], [1.5, 0.9]], a) })
    s.bp.pieces[s.bp.pieces.length - 1].at[1] = level
  }
  s.add('key', cap(rounded(7.8, 7.8, 0.3), { h: 2.55, bevel: 0.2, depth: 2, at: [-24, -5], base: () => level }), 'DpadMid')

  const small = (name: string, x: number, v: number, outline: P2[], marks: [P2[], boolean?][]) => {
    s.ring('joint', x, v, Math.max(...outline.map(p => Math.hypot(p[0], p[1]))) * (outline.length === 36 ? 0.8 : 1.1), 0.4, -0.15)
    s.key({ name, x, v, outline, look: 'key', h: 2.2, dome: 0.4, bevel: 0.9, marks, width: 0.6 })
  }
  small('Back', -19, 31, circle(4.2), [[[[-2.2, 0], [2.2, 0]]]])
  small('Start', 19, 31, circle(4.2), [[[[-2.2, 0], [2.2, 0]]], [[[0, -2.2], [0, 2.2]]]])
  small('Capture', -12.5, 17, rounded(7, 7, 1.2), [[circle(1.8, 1.8, 24), true]])
  small('Guide', 12.5, 17, circle(4.2), [[[[-1.5, -1.6], [-1.5, 0.2], [-2.2, 0.2], [0, 2.2], [2.2, 0.2], [1.5, 0.2], [1.5, -1.6]], true]])

  const bumper: P2[] = [[30, 40], [31, 46.5], [43, 49.5], [54, 47], [63, 40], [66, 33], [56, 35], [44, 40]]
  const trigger: P2[] = [[34, 34], [34, 48], [38, 52], [50, 51.5], [59, 47], [63, 40], [62, 32], [48, 32]]
  for (const [lb, lt, f] of [['LB', 'LT', flip], ['RB', 'RT', (p: P2[]) => p]] as const) {
    s.shoulder(lb, 'key', f(bumper), 0, 9, 3.4, [4, 42])
    s.shoulder(lt, 'trigger', f(trigger), -22, -2.5, 6, [-3, 37], 2)
  }
  s.add('hole', wire([-4, -2, 0, 2, 4].map(x => [x, 0, 41]), 1.9))
  return s.bp
}

const MAKE: Record<PadKind, () => Blueprint> = { ps: dualsense, xbox, switch: switchPro }
const kept = new Map<PadKind, Blueprint>()
/** A new model of the controller; its shape is worked out once and kept. */
export function buildPad(kind: PadKind) {
  let bp = kept.get(kind)
  if (!bp) kept.set(kind, (bp = MAKE[kind]()))
  return assemble(bp)
}
