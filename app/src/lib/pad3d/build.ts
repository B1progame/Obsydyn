// Puts a controller together from its description: the shell, keys, sticks and triggers. Parts that move
// are groups with the names the stage knows (BtnA, DUp, StickL, LT, Touchpad ...).
import { CanvasTexture, Group, Mesh, MeshPhysicalMaterial, MeshStandardMaterial, RepeatWrapping, Vector2, Vector3 } from 'three'
import {
  cap, circle, clamp, field, geometry, lathe, line, merge, MM, mirrored, curve, move, rounded, slab, smooth, split, surface, wire,
  type CapOpts, type Data, type P2,
} from './mesh'

export type Look = { color: string; rough: number; metal?: number; coat?: number; grain?: number; glow?: number }
type Item = { look: string; data: Data; name?: string }
type Piece = { name: string; at: number[]; up?: number[]; items: Item[] }
export type Blueprint = { looks: Record<string, Look>; pieces: Piece[]; outline: P2[] }

export type ShellOpts = {
  /** right half of the outline, top centre to bottom centre */
  half: P2[]
  top: (x: number, v: number) => number
  bottom: (x: number, v: number) => number
  radius: (x: number, v: number) => number
  /** below zero: the second colour */
  second: (x: number, v: number) => number
  looks: [string, string]
  /** round spots that sit in the shell: x, v, radius; they are shaded softly */
  wells: [number, number, number][]
}

export function start(looks: Record<string, Look>, o: ShellOpts) {
  const outline = curve(mirrored(o.half), 5)
  const dist = field(outline, 3.5)
  const column = (x: number, v: number) => {
    const t = o.top(x, v), b = o.bottom(x, v)
    return { d: dist(x, v), mid: (t + b) / 2, half: (t - b) / 2, r: o.radius(x, v) }
  }
  // the mesher asks many times along one column, so the last one is kept
  let cx = NaN, cv = NaN, c = column(0, 0)
  const shell = (x: number, y: number, v: number) => {
    if (x !== cx || v !== cv) { c = column(x, v); cx = x; cv = v }
    return slab(c.d, y, c.mid, c.half, c.r)
  }
  /** the height of the front face */
  const top = (x: number, v: number) => {
    const k = column(x, v), R = Math.min(k.r, k.half * 0.98), q = clamp(k.d + R, 0, R)
    return k.mid + k.half - R + Math.sqrt(R * R - q * q)
  }
  const normal = (x: number, v: number) => new Vector3((top(x - 1, v) - top(x + 1, v)) / 2, 1, (top(x, v + 1) - top(x, v - 1)) / 2).normalize()

  const xs = outline.map(p => p[0]), vs = outline.map(p => p[1])
  const ys = outline.map(p => o.top(p[0], p[1])), yb = outline.map(p => o.bottom(p[0], p[1]))
  const whole = surface(shell, [Math.min(...xs) - 2, Math.min(...yb) - 14, Math.min(...vs) - 2], [Math.max(...xs) + 2, Math.max(...ys) + 10, Math.max(...vs) + 2], 1.25)
  const parts = split(whole, o.second)
  // soft shade where keys and sticks go into the shell
  for (const d of parts) {
    d.col = []
    for (let i = 0; i < d.pos.length; i += 3) {
      let k = 1
      if (d.pos[i + 1] > 0) for (const [wx, wv, r] of o.wells) {
        const gap = Math.hypot(d.pos[i] - wx, -d.pos[i + 2] - wv) - r
        if (gap < 7) k = Math.min(k, 1 - 0.34 * Math.exp(-Math.max(0, gap) / 2.2))
      }
      d.col.push(k, k, k)
    }
  }
  const body: Piece = { name: 'Body', at: [0, 0, 0], items: [{ look: o.looks[1], data: parts[1], name: 'Shell' }, { look: o.looks[0], data: parts[0], name: 'Shell2' }] }
  const bp: Blueprint = { looks, pieces: [body], outline }
  const add = (look: string, data: Data, name?: string) => body.items.push({ look, data, name })
  const piece = (name: string, at: number[], items: Item[], up?: number[]) => bp.pieces.push({ name, at, items, up })

  /** a thin dark joint along the line where the two colours meet */
  function seam(look: string, r = 0.4) {
    const edge = new Map<string, number[]>()
    const d = parts[0]
    const onLine = (i: number) => d.cut!.has(i)
    for (let t = 0; t < d.idx.length; t += 3) for (let k = 0; k < 3; k++) {
      const a = d.idx[t + k], b = d.idx[t + (k + 1) % 3]
      if (!onLine(a) || !onLine(b)) continue
      const p = (i: number) => [d.pos[i * 3], d.pos[i * 3 + 1], -d.pos[i * 3 + 2]]
      edge.set(`${Math.min(a, b)}_${Math.max(a, b)}`, [...p(a), ...p(b)])
    }
    add(look, merge([...edge.values()].filter(e => Math.hypot(e[3] - e[0], e[4] - e[1], e[5] - e[2]) > 0.05)
      .map(e => wire([e.slice(0, 3), e.slice(3)].map((p, i) => [p[0] + (i ? 1 : -1) * (e[3] - e[0]) * 0.1, p[1] + (i ? 1 : -1) * (e[4] - e[1]) * 0.1, p[2] + (i ? 1 : -1) * (e[5] - e[2]) * 0.1]), r, true, 5))))
  }

  /** a wire lying on the front face */
  const trace = (pts: P2[], r: number, lift = 0, closed = false) => wire(pts.map(([x, v]) => [x, top(x, v) + lift, v]), r, closed)
  const ring = (look: string, x: number, v: number, r: number, thick: number, lift = 0) => add(look, trace(circle(r, r, 64).map(([a, b]) => [x + a, v + b] as P2), thick, lift, true))
  /** a small mark printed or sunk into the face */
  const spot = (look: string, x: number, v: number, outlinePts: P2[], h = 0.15) => add(look, cap(outlinePts, { h, bevel: 0.1, depth: 1, at: [x, v], base: top }))

  type Key = {
    name: string; x: number; v: number; outline: P2[]; look: string
    h?: number; bevel?: number; dome?: number
    /** strokes of its symbol, around the key's middle; closed ones are marked with `true` */
    marks?: [P2[], boolean?][]; ink?: string; width?: number
    fill?: P2[]; level?: boolean
  }
  /** a key that goes in along the shell's own direction */
  function key(k: Key) {
    const h = k.h ?? 2.8, dome = k.dome ?? 0.4, bevel = k.bevel ?? 0.9
    const rad = Math.max(...k.outline.map(p => Math.hypot(p[0], p[1])))
    const items: Item[] = [{ look: k.look, data: cap(k.outline, { h, bevel, dome, depth: 3 } as CapOpts), name: `${k.name}Cap` }]
    const y = (x: number, v: number) => h + dome * clamp(1 - (x * x + v * v) / (rad * rad), 0, 1) + 0.12
    const ink = k.ink ?? 'ink'
    for (const [pts, closed] of k.marks ?? []) items.push({ look: ink, data: line(pts, k.width ?? 0.7, y, closed), name: `${k.name}Sym` })
    if (k.fill) items.push({ look: ink, data: cap(k.fill, { h: y(0, 0) + 0.05, bevel: 0.05, depth: 0 }), name: `${k.name}Sym` })
    const n = k.level ? new Vector3(0, 1, 0) : normal(k.x, k.v)
    piece(k.name, [k.x, top(k.x, k.v), k.v], items, [n.x, n.y, n.z])
  }

  /** a thumb stick in its well; it turns around a point under the face */
  function stick(name: string, x: number, v: number, looks: { cap: string; stem: string; well: string; rim: string }) {
    const y = top(x, v)
    spot(looks.well, x, v, circle(11.4), 0.25)
    ring(looks.rim, x, v, 12, 0.75, -0.25)
    const stem = lathe([[7.2, 6], [6.9, 8.4], [5.4, 10], [3.9, 10.8], [3.7, 13.4]], 48)
    const rubber = lathe([[3.7, 13.1], [7.6, 13.3], [9.4, 14.2], [10, 15.3], [9.9, 16.5], [9.3, 17.3], [8.4, 17.6], [7.5, 17.35], [6.9, 16.6]], 144,
      (a, i) => (i >= 2 && i <= 5 ? 1 + 0.022 * Math.sin(a * 48) : 1))
    const crest = lathe([[8.9, 17.2], [8.5, 17.75], [8.1, 17.72], [7.8, 17.35]], 96)
    const dish = lathe([[6.9, 16.6], [6.1, 16.15], [4.4, 15.75], [2.2, 15.55], [0.01, 15.5]], 72)
    piece(name, [x, y - 8.5, v], [{ look: looks.stem, data: stem }, { look: looks.cap, data: rubber }, { look: looks.cap, data: dish }, { look: looks.rim, data: crest }])
  }

  /** a shoulder button or trigger: a rounded block that follows its own outline */
  function shoulder(name: string, look: string, pts: P2[], y0: number, y1: number, r: number, hinge: [number, number], hollow = 0) {
    const poly = curve(pts, 6), d = field(poly, 0, 0.6)
    const xs = poly.map(p => p[0]), vs = poly.map(p => p[1])
    const mid = (y0 + y1) / 2, half = (y1 - y0) / 2
    const f = (x: number, y: number, v: number) => slab(d(x, v + hollow * Math.cos(clamp((y - mid) / half, -1, 1) * Math.PI / 2)), y, mid, half, r)
    const data = surface(f, [Math.min(...xs) - 2, y0 - 2, Math.min(...vs) - hollow - 2], [Math.max(...xs) + 2, y1 + 2, Math.max(...vs) + 2], 0.8)
    const cx = (Math.min(...xs) + Math.max(...xs)) / 2
    piece(name, [cx, hinge[0], hinge[1]], [{ look, data: move(data, -cx, -hinge[0], -hinge[1]) }])
  }

  return { bp, add, piece, top, normal, trace, ring, spot, key, stick, shoulder, seam }
}

/** Heights shared by all three: thicker, rounder grips that sweep back and down. */
export function hands(o: { face: number; back: number; grip: number; end: number }) {
  const grip = (x: number, v: number) => smooth(36, 60, Math.abs(x)) * smooth(22, -30, v)
  return {
    top: (x: number, v: number) => o.face - 9.5 * smooth(2, -58, v) * smooth(30, 62, Math.abs(x)) - 2.5 * smooth(30, 55, v) - 3 * smooth(58, 82, Math.abs(x)),
    bottom: (x: number, v: number) => o.back + (o.grip - o.back) * grip(x, v) + (o.end - o.grip) * smooth(36, 60, Math.abs(x)) * smooth(-36, -58, v) + 2 * smooth(30, 55, v),
    radius: (x: number, v: number) => 9.5 + 9 * grip(x, v),
  }
}

let grainCanvas: HTMLCanvasElement | null = null
/** the fine grain of moulded plastic, as a normal map drawn once */
function grain() {
  if (grainCanvas) return grainCanvas
  const c = document.createElement('canvas')
  c.width = c.height = 256
  const g = c.getContext('2d')!
  const img = g.createImageData(256, 256)
  let s = 7
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647)
  for (let i = 0; i < img.data.length; i += 4) {
    img.data[i] = 128 + (rnd() - 0.5) * 120
    img.data[i + 1] = 128 + (rnd() - 0.5) * 120
    img.data[i + 2] = 255
    img.data[i + 3] = 255
  }
  g.putImageData(img, 0, 0)
  return (grainCanvas = c)
}

/** A new controller from its blueprint: own geometry and materials, which the stage disposes. */
export function assemble(bp: Blueprint): Group {
  const made = new Map<string, any>()
  // a texture of its own for each model, so that the stage can give it back
  const rough = new CanvasTexture(grain())
  rough.wrapS = rough.wrapT = RepeatWrapping
  rough.anisotropy = 4
  const material = (key: string) => {
    let m = made.get(key)
    if (m) return m
    const l = bp.looks[key]
    const p: any = { color: l.color, roughness: l.rough, metalness: l.metal ?? 0, vertexColors: true }
    if (l.grain) { p.normalMap = rough; p.normalScale = new Vector2(l.grain, l.grain) }
    if (l.glow) { p.emissive = l.color; p.emissiveIntensity = l.glow }
    m = l.coat ? new MeshPhysicalMaterial({ ...p, clearcoat: l.coat, clearcoatRoughness: 0.12 }) : new MeshStandardMaterial(p)
    m.name = key
    made.set(key, m)
    return m
  }
  const root = new Group()
  for (const piece of bp.pieces) {
    const g = new Group()
    g.name = piece.name
    g.position.set(piece.at[0] * MM, piece.at[1] * MM, -piece.at[2] * MM)
    if (piece.up) g.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), new Vector3(...piece.up as [number, number, number]))
    // meshes of one look are one draw call; named shells and symbols keep their names
    const groups = new Map<string, Item[]>()
    for (const it of piece.items) {
      const k = `${it.look}|${it.name ?? ''}`
      let list = groups.get(k)
      if (!list) groups.set(k, (list = []))
      list.push(it)
    }
    for (const list of groups.values()) {
      const data = list.length === 1 ? list[0].data : merge(list.map(i => i.data))
      if (!data.idx.length) continue
      const mesh = new Mesh(geometry(data), material(list[0].look))
      // a symbol keeps "Sym" in the name of its material, which is how the stage knows it
      if (/Sym|Ring/.test(list[0].name ?? '')) { mesh.material = mesh.material.clone(); mesh.material.name = list[0].name! }
      mesh.name = list[0].name ?? list[0].look
      g.add(mesh)
    }
    root.add(g)
  }
  root.userData.outline = bp.outline
  root.userData.textures = [rough]
  return root
}

export { circle, rounded }
