// The 3D stage behind Device3D.svelte: our own models (the controllers made in code in pad3d/, the rest in
// app/tools/models with Blender) moving with the player's input, and for the wake-up page the little cubes that build them and fly on to the screen.
// Draws only when something moves; dispose() gives the graphics context back.
import TRAVEL from './travel.json'
import {
  ACESFilmicToneMapping, AdditiveBlending, Box3, BoxGeometry, CanvasTexture, CircleGeometry, Color, DirectionalLight,
  Euler, Group, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial, Object3D, PerspectiveCamera,
  PlaneGeometry, PMREMGenerator, QuadraticBezierCurve3, Quaternion, Scene, SphereGeometry, SRGBColorSpace, Vector3, WebGLRenderer,
  type BufferGeometry, type Material, type Texture,
} from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import { MeshSurfaceSampler } from 'three/addons/math/MeshSurfaceSampler.js'
import { keyLegends } from './keylegends'
import { buildPad, type PadKind } from './pad3d/pads'
import { shadowOf, studio } from './pad3d/studio'

export type Kind = 'ps' | 'xbox' | 'switch' | 'keyboard' | 'mouse'
export type StageItem = {
  kind: Kind
  /** the controller that drives this model, asked every frame */
  pad?: () => Gamepad | null
  /** the colour of its light strip */
  color?: string
  /** wake scene: does its stream reach the screen */
  armed?: boolean
}
export type StageOpts = {
  items: StageItem[]
  /** 'test' shows one device from above; 'scene' puts them in a row in front of a screen */
  view: 'test' | 'scene'
  /** another viewing direction, for review pictures */
  angle?: [number, number, number]
  accent: string
  /** no build-up, no turning, no stream: a finished picture that still reacts to input */
  still: boolean
  /** true while nothing should be drawn (window hidden, a game runs) */
  paused?: () => boolean
  tilt?: () => { pitch: number; roll: number } | null
  touches?: () => ([number, number] | null)[]
}
export type Stage = {
  dispose(): void
  /** jump to the end of the build-up */
  skip(): void
  /** which keys, mouse buttons and wheel turns are down, by event.code / 'M0'.. : only in memory */
  key(code: string, down: boolean): void
  wheel(dy: number): void
  motion(dx: number, dy: number): void
  stats(): { frames: number; calls: number; triangles: number }
}

const isPad = (k: Kind): k is PadKind => k === 'ps' || k === 'xbox' || k === 'switch'
/** how large each model stands in the row (the keyboard is three controllers wide) */
const SIZE: Record<Kind, number> = { ps: 1, xbox: 1.02, switch: 1.02, keyboard: 0.52, mouse: 1.25 }

const files = new Map<string, Promise<ArrayBuffer>>()
function bytes(name: string) {
  let p = files.get(name)
  if (!p) {
    p = fetch(new URL(`models/${name}.glb`, document.baseURI)).then(r => { if (!r.ok) throw new Error(`model ${name}: ${r.status}`); return r.arrayBuffer() })
    p.catch(() => files.delete(name))
    files.set(name, p)
  }
  return p
}
async function model(name: string) {
  const gltf = await new GLTFLoader().parseAsync((await bytes(name)).slice(0), '')
  return gltf.scene
}

type Part = { o: Object3D; p: Vector3; q: Quaternion; up: Vector3; v: number; t: number; glow: MeshStandardMaterial[] }
type Rig = {
  item: StageItem
  /** placed in the row; `turn` sways and tilts inside it */
  root: Group
  turn: Group
  model: Object3D
  parts: Map<string, Part>
  sticks: { x: number; y: number }[]
  meshes: Mesh[]
  size: Vector3
  touch: Mesh[]
}

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v))
const ease = (t: number) => 1 - (1 - clamp(t, 0, 1)) ** 3
const rnd = (i: number) => { const s = Math.sin(i * 91.73 + 4.1) * 43758.5453; return s - Math.floor(s) }

function movable(name: string) {
  return /^(Btn[ABXY]|D(Up|Down|Left|Right)|Stick[LR]|[LR][BT]|Back|Start|Guide|Mute|Capture|Touchpad|Key_\w+|Mouse[LR]|Wheel|Side[12])$/.test(name)
}

function rig(item: StageItem, scene: Object3D, accent: Color): Rig {
  const parts = new Map<string, Part>(), meshes: Mesh[] = []
  scene.updateMatrixWorld(true)
  scene.traverse((o: any) => {
    if ((o as Mesh).isMesh) meshes.push(o as Mesh)
    if (!movable(o.name)) return
    const glow: MeshStandardMaterial[] = []
    // its own materials, so that only this part lights up
    o.traverse((c: any) => {
      const m = c as Mesh
      if (!m.isMesh) return
      const own = (m.material as MeshStandardMaterial).clone()
      own.userData.base = own.color.clone()
      // the painted symbol on a key stays readable: it brightens instead of taking the accent
      own.userData.ink = /(Sym|Ink|Mark|GuideRing)/.test(m.name)
      own.emissive = accent.clone()
      own.emissiveIntensity = 0
      m.material = own
      glow.push(own)
    })
    parts.set(o.name, { o, p: o.position.clone(), q: o.quaternion.clone(), up: new Vector3(0, 1, 0).applyQuaternion(o.quaternion), v: 0, t: 0, glow })
  })
  const bar = scene.getObjectByName('LightBar')
  bar?.traverse((c: any) => {
    const m = c as Mesh
    if (!m.isMesh) return
    const own = (m.material as MeshStandardMaterial).clone()
    own.color = new Color(item.color ?? '#3d7bff').multiplyScalar(0.25)
    own.emissive = new Color(item.color ?? '#3d7bff')
    own.emissiveIntensity = 1.15
    m.material = own
  })
  const box = new Box3().setFromObject(scene)
  const size = box.getSize(new Vector3()), mid = box.getCenter(new Vector3())
  scene.position.sub(mid)
  const turn = new Group(), root = new Group()
  turn.add(scene)
  root.add(turn)
  return { item, root, turn, model: scene, parts, sticks: [{ x: 0, y: 0 }, { x: 0, y: 0 }], meshes, size, touch: [] }
}

/** A soft dark spot under a device, drawn once. */
function shadowTexture() {
  const c = document.createElement('canvas')
  c.width = c.height = 128
  const g = c.getContext('2d')!
  const r = g.createRadialGradient(64, 64, 4, 64, 64, 64)
  r.addColorStop(0, 'rgba(0,0,0,0.62)')
  r.addColorStop(0.55, 'rgba(0,0,0,0.28)')
  r.addColorStop(1, 'rgba(0,0,0,0)')
  g.fillStyle = r
  g.fillRect(0, 0, 128, 128)
  return new CanvasTexture(c)
}

export async function createStage(canvas: HTMLCanvasElement, o: StageOpts): Promise<Stage> {
  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'low-power' })
  // controllers alone get their own studio and a little more light
  const padsOnly = o.items.every(i => isPad(i.kind))
  // a controller's long light edge against the dark shows steps at one sample per pixel: drawn finer
  renderer.setPixelRatio(padsOnly ? 1.5 : Math.min(window.devicePixelRatio || 1, 1.5))
  renderer.toneMapping = ACESFilmicToneMapping
  renderer.toneMappingExposure = padsOnly ? 1.08 : 0.86
  renderer.outputColorSpace = SRGBColorSpace
  const scene = new Scene()
  const camera = new PerspectiveCamera(24, 2, 0.5, 200)
  const accent = new Color(o.accent)
  // pressed parts: the accent, a shade deeper, so that it reads on white plastic too
  const hot = o.items.every(i => isPad(i.kind)) ? accent.clone().offsetHSL(0, 0.05, -0.04) : accent.clone().offsetHSL(0, 0.25, -0.16)
  const white = new Color('#ffffff')
  const textures: Texture[] = []

  // a small generated studio: soft boxes to reflect, one key light, the accent colour from behind
  let env: any
  if (padsOnly) env = studio(renderer)
  else {
    const pmrem = new PMREMGenerator(renderer)
    const room = new RoomEnvironment()
    env = pmrem.fromScene(room, 0.04)
    room.dispose()
    pmrem.dispose()
  }
  scene.environment = env.texture
  scene.environmentIntensity = padsOnly ? 0.8 : 0.42
  const key = new DirectionalLight(0xffffff, padsOnly ? 1.1 : 1.5)
  key.position.set(-3, 6, 4)
  const rimL = new DirectionalLight(accent, padsOnly ? 0.65 : 1.8)
  rimL.position.set(-5, 2, -4)
  const rimR = new DirectionalLight(accent, padsOnly ? 0.5 : 1.4)
  rimR.position.set(6, 1, -3)
  scene.add(key, rimL, rimR)

  let rigs: Rig[] = []
  let monitor: Object3D | null = null, screenTex: CanvasTexture | null = null, screenCtx: CanvasRenderingContext2D | null = null
  const fail = () => { env.dispose(); renderer.dispose(); renderer.forceContextLoss() }
  try {
    rigs = await Promise.all(o.items.map(async it => rig(it, isPad(it.kind) ? buildPad(it.kind) : await model(it.kind), hot)))
    if (o.view === 'scene') monitor = await model('monitor')
  } catch (e) { fail(); throw e }

  // ---- places
  const shadow = shadowTexture()
  textures.push(shadow)
  const flat = new PlaneGeometry(1, 1)
  const stageGroup = new Group()
  scene.add(stageGroup)
  let x = 0
  const tiltToViewer = o.view === 'scene' ? 0.62 : 0
  for (const r of rigs) {
    const k = SIZE[r.item.kind]
    const w = r.size.x * k
    r.root.scale.setScalar(k)
    r.root.position.set(x + w / 2, 0, o.view === 'scene' ? 0.35 : 0)
    x += w + 0.3
    stageGroup.add(r.root)
    r.turn.rotation.x = tiltToViewer
    // a controller's spot has its own shape
    const outline = o.view === 'test' ? r.model.userData.outline : null
    textures.push(...(r.model.userData.textures ?? []))
    let map = shadow
    if (outline) textures.push(map = shadowOf(outline, r.size.x * 1.25, r.size.z * 1.15))
    const sh = new Mesh(flat, new MeshBasicMaterial({ map, transparent: true, depthWrite: false, opacity: outline ? 1 : o.view === 'scene' ? 0.9 : 0.6 }))
    sh.rotation.x = -Math.PI / 2
    sh.scale.set(w * 1.25, r.size.z * k * 1.15, 1)
    sh.position.set(r.root.position.x, -(r.size.z * k * Math.sin(tiltToViewer) + r.size.y * k) / 2 - 0.12, r.root.position.z)
    stageGroup.add(sh)
    if (r.item.kind === 'keyboard') keyLegends(r.model, renderer.capabilities.getMaxAnisotropy()).then(t => { if (t) { textures.push(t); dirty = true; if (gone) t.dispose() } })
    if (r.parts.has('Touchpad') && o.touches) {
      const dot = new SphereGeometry(0.035, 16, 12)
      for (let i = 0; i < 2; i++) {
        const m = new Mesh(dot, new MeshBasicMaterial({ color: accent, transparent: true, opacity: 0.95, depthTest: false }))
        m.visible = false
        m.renderOrder = 5
        r.model.add(m)
        r.touch.push(m)
      }
    }
  }
  const rowW = Math.max(0.1, x - 0.3)
  let screenAt = new Vector3(rowW + 1.6, 0.9, -1)
  if (monitor) {
    const box = new Box3().setFromObject(monitor), size = box.getSize(new Vector3()), mid = box.getCenter(new Vector3())
    // about as wide as two controllers, behind and to the right of the row
    const k = 2.5 / size.x
    monitor.scale.setScalar(k)
    const g = new Group()
    monitor.position.sub(mid.multiplyScalar(k))
    g.add(monitor)
    g.position.set(rowW + 0.45 + 1.25, 0.34, -0.5)
    g.rotation.y = -0.28
    stageGroup.add(g)
    screenAt = g.position.clone().add(new Vector3(0, size.y * k * 0.08, 0.1))
    const c = document.createElement('canvas')
    c.width = 320; c.height = 180
    screenCtx = c.getContext('2d')
    screenTex = new CanvasTexture(c)
    screenTex.colorSpace = SRGBColorSpace
    screenTex.flipY = false
    textures.push(screenTex)
    const screen = monitor.getObjectByName('Screen') as Mesh | undefined
    if (screen?.isMesh) screen.material = new MeshBasicMaterial({ map: screenTex, toneMapped: false })
    const sh = new Mesh(flat, new MeshBasicMaterial({ map: shadow, transparent: true, depthWrite: false, opacity: 0.8 }))
    sh.rotation.x = -Math.PI / 2
    sh.scale.set(2.2, 1, 1)
    sh.position.set(g.position.x, g.position.y - size.y * k / 2 - 0.02, g.position.z)
    stageGroup.add(sh)
  }

  // ---- the cubes that build each model, and the ones that fly to the screen
  const BUILD = 1700, MELT = 700, END = BUILD + MELT + 1100
  const building = o.view === 'scene' && !o.still
  const cube = new BoxGeometry(1, 1, 1)
  type Swarm = { mesh: InstancedMesh; to: Float32Array; from: Float32Array; late: Float32Array; size: number }
  const swarms: Swarm[] = []
  type Stream = { mesh: InstancedMesh; curve: QuadraticBezierCurve3; ok: boolean }
  const streams: Stream[] = []
  const faded: Material[] = []
  scene.updateMatrixWorld(true)
  if (building) {
    const count = Math.min(1100, Math.floor(2700 / Math.max(1, rigs.length)))
    for (const [n, r] of rigs.entries()) {
      const areas = r.meshes.map(m => {
        const b = new Box3().setFromObject(m).getSize(new Vector3())
        return b.x * b.y + b.y * b.z + b.x * b.z
      })
      const total = areas.reduce((a, b) => a + b, 0)
      const size = r.item.kind === 'keyboard' ? 0.09 : 0.075
      const inst = new InstancedMesh(cube, new MeshStandardMaterial({ roughness: 0.45, metalness: 0.1 }), count)
      const to = new Float32Array(count * 3), from = new Float32Array(count * 3), late = new Float32Array(count)
      const p = new Vector3(), col = new Color()
      let i = 0
      r.meshes.forEach((m, mi) => {
        const want = mi === r.meshes.length - 1 ? count - i : Math.min(count - i, Math.round((areas[mi] / total) * count))
        if (want <= 0) return
        const s = new MeshSurfaceSampler(m).build()
        const mat = m.material as MeshStandardMaterial
        col.copy(mat.color).lerp(new Color('#aab0c0'), 0.18)
        for (let j = 0; j < want; j++, i++) {
          s.sample(p)
          p.applyMatrix4(m.matrixWorld)
          // snapped to a grid: pixels, in three dimensions
          p.set(Math.round(p.x / size) * size, Math.round(p.y / size) * size, Math.round(p.z / size) * size)
          to.set([p.x, p.y, p.z], i * 3)
          const a = rnd(i + n * 999) * Math.PI * 2, d = 0.3 + rnd(i * 3 + 7) * 1.2
          from.set([p.x + Math.cos(a) * d, p.y - 0.2 - rnd(i * 5) * 0.9, p.z + Math.sin(a) * d * 0.7], i * 3)
          late[i] = clamp((p.y - r.root.position.y + 0.6) * 0.28 + rnd(i * 11) * 0.2, 0, 0.45)
          inst.setColorAt(i, col)
        }
      })
      inst.count = i
      inst.frustumCulled = false
      scene.add(inst)
      swarms.push({ mesh: inst, to, from, late, size })
      for (const m of r.meshes) {
        const mat = m.material as Material
        if (!faded.includes(mat)) faded.push(mat)
      }
    }
    for (const m of faded) { m.alphaHash = true; m.opacity = 0; m.needsUpdate = true }
  }
  if (monitor) {
    const dot = new BoxGeometry(1, 1, 1)
    for (const r of rigs) {
      const a = r.root.position.clone().add(new Vector3(0, r.size.z * SIZE[r.item.kind] * 0.3, -0.1))
      const b = screenAt.clone()
      const mid = a.clone().lerp(b, 0.5)
      mid.y += 0.9 + (b.x - a.x) * 0.16
      const inst = new InstancedMesh(dot, new MeshBasicMaterial({ color: r.item.armed ? accent : new Color('#8d93a3'), transparent: true, blending: AdditiveBlending, depthWrite: false, toneMapped: false }), 46)
      inst.frustumCulled = false
      scene.add(inst)
      streams.push({ mesh: inst, curve: new QuadraticBezierCurve3(a, mid, b), ok: !!r.item.armed })
    }
  }

  // ---- input
  const down = new Set<string>()
  let wheelSpin = 0, wheelShown = 0
  const move = { x: 0, y: 0 }
  let dirty = true

  const BUTTON = ['BtnA', 'BtnB', 'BtnX', 'BtnY', 'LB', 'RB', 'LT', 'RT', 'Back', 'Start', 'StickL', 'StickR', 'DUp', 'DDown', 'DLeft', 'DRight', 'Guide', 'Touchpad']
  function read() {
    for (const r of rigs) {
      for (const p of r.parts.values()) p.t = 0
      r.sticks[0].x = r.sticks[0].y = r.sticks[1].x = r.sticks[1].y = 0
      const pad = r.item.pad?.()
      if (pad) {
        for (let i = 0; i < pad.buttons.length && i < BUTTON.length; i++) {
          const b = pad.buttons[i], p = r.parts.get(BUTTON[i])
          if (p) p.t = i === 6 || i === 7 ? b.value : b.pressed ? 1 : 0
        }
        // Switch Pro and pads with extra keys report them after the standard ones
        const c = r.parts.get('Capture') ?? r.parts.get('Mute')
        if (c && pad.buttons[18]?.pressed) c.t = 1
        const dz = (v: number) => (Math.abs(v) < 0.07 ? 0 : clamp(v, -1, 1))
        r.sticks[0].x = dz(pad.axes[0] ?? 0); r.sticks[0].y = dz(pad.axes[1] ?? 0)
        r.sticks[1].x = dz(pad.axes[2] ?? 0); r.sticks[1].y = dz(pad.axes[3] ?? 0)
      }
      if (r.item.kind === 'keyboard') for (const code of down) { const p = r.parts.get('Key_' + code); if (p) p.t = 1 }
      if (r.item.kind === 'mouse') {
        for (const [code, name] of [['M0', 'MouseL'], ['M2', 'MouseR'], ['M1', 'Wheel'], ['M3', 'Side1'], ['M4', 'Side2']]) {
          const p = r.parts.get(name)
          if (p && down.has(code)) p.t = 1
        }
      }
    }
  }

  const q = new Quaternion(), e = new Euler(), v = new Vector3()
  /** Eases every part toward what is pressed; true while something still moves. */
  function pose(dt: number) {
    let busy = false
    const k = 1 - Math.exp(-dt / 28)
    const step = (from: number, to: number) => { if (Math.abs(to - from) < 0.002) { if (from !== to) busy = true; return to } busy = true; return from + (to - from) * k }
    for (const r of rigs) {
      for (const [name, p] of r.parts) {
        const before = p.v
        p.v = step(p.v, p.t)
        if (p.v === before && !/^Stick|^Wheel$/.test(name)) continue
        const n = p.o
        // a soft light in the accent colour, never a flat disc: the shape and its shading stay.
        // Triggers glow by how far they are pulled.
        const soft = name === 'Touchpad' ? 0.35 : name === 'LT' || name === 'RT' ? 0.5 : name === 'LB' || name === 'RB' ? 0.65 : name.startsWith('Stick') ? 0.45 : name.startsWith('Key_') ? 0.8 : 1
        for (const m of p.glow) {
          if (m.userData.ink) {
            m.color.copy(m.userData.base as Color).lerp(white, p.v)
            m.emissive.copy(white)
            m.emissiveIntensity = p.v * 0.9
          } else {
            m.color.copy(m.userData.base as Color).lerp(hot, p.v * 0.5 * soft)
            m.emissiveIntensity = p.v * 0.3 * soft
          }
        }
        n.position.copy(p.p)
        if (name === 'LT' || name === 'RT') n.quaternion.copy(q.setFromEuler(e.set(-0.32 * p.v, 0, 0)).multiply(p.q))
        else if (name === 'LB' || name === 'RB') { n.position.y -= 0.012 * p.v; n.position.z += 0.016 * p.v }
        else if (name === 'MouseL' || name === 'MouseR') n.quaternion.copy(q.setFromEuler(e.set(-TRAVEL.mouseHinge * p.v, 0, 0)).multiply(p.q))
        else if (name.startsWith('Side')) n.position.x += 0.012 * p.v
        else if (name === 'Wheel') n.position.y -= 0.012 * p.v
        else if (!name.startsWith('Stick')) n.position.addScaledVector(p.up, -((TRAVEL as Record<string, number>)[name] ?? (name.startsWith('Key_') ? TRAVEL.key : TRAVEL.default)) * p.v)
      }
      // the middle of a one-piece cross lights up with its arms, so it never reads as a hole
      const mid = r.model.getObjectByName('DpadMid') as Mesh | undefined
      if (mid) {
        const own = (mid.userData.own ??= (mid.material = (mid.material as MeshStandardMaterial).clone())) as MeshStandardMaterial
        const base = (mid.userData.base ??= own.color.clone()) as Color
        const v = Math.max(...['DUp', 'DDown', 'DLeft', 'DRight'].map(n => r.parts.get(n)?.v ?? 0))
        own.color.copy(base).lerp(hot, v * 0.4)
        own.emissive.copy(hot)
        own.emissiveIntensity = v * 0.22
      }
      for (const [i, name] of ['StickL', 'StickR'].entries()) {
        const p = r.parts.get(name)
        if (!p) continue
        const s = r.sticks[i]
        const cur = p.o.userData as { x?: number; y?: number }
        const sx = step(cur.x ?? 0, s.x), sy = step(cur.y ?? 0, s.y)
        cur.x = sx; cur.y = sy
        p.o.quaternion.copy(q.setFromEuler(e.set(sy * 0.34, 0, -sx * 0.34)).multiply(p.q))
        p.o.position.copy(p.p).addScaledVector(p.up, -0.016 * p.v)
      }
      const wheel = r.parts.get('Wheel')
      if (wheel) {
        const before = wheelShown
        wheelShown = step(wheelShown, wheelSpin)
        if (before !== wheelShown) wheel.o.quaternion.copy(q.setFromEuler(e.set(wheelShown, 0, 0)).multiply(wheel.q))
      }
      if (r.item.kind === 'mouse') {
        const x0 = r.turn.position.x, z0 = r.turn.position.z
        r.turn.position.x = step(x0, move.x); r.turn.position.z = step(z0, move.y)
      }
      const tp = o.touches?.(), pad = r.model.getObjectByName('Touchpad') as Mesh | undefined
      r.touch.forEach((dot, i) => {
        const f = tp?.[i], was = dot.visible
        dot.visible = !!f && !!pad
        if (f && pad) {
          const b = new Box3().setFromObject(pad)
          // in the model's own space: the stage may sway and tilt
          const inv = new Matrix4().copy(r.model.matrixWorld).invert()
          b.applyMatrix4(inv)
          v.set(b.min.x + (b.max.x - b.min.x) * (0.08 + f[0] * 0.84), b.max.y + 0.02, b.min.z + (b.max.z - b.min.z) * (0.08 + f[1] * 0.84))
          if (dot.position.distanceTo(v) > 0.002) busy = true
          dot.position.copy(v)
        }
        if (was !== dot.visible) busy = true
      })
    }
    move.x *= Math.exp(-dt / 140); move.y *= Math.exp(-dt / 140)
    if (Math.abs(move.x) < 0.002) move.x = 0
    if (Math.abs(move.y) < 0.002) move.y = 0
    return busy
  }

  // ---- the screen lights up from where the stream arrives
  let lit = -1
  function paintScreen(k: number) {
    if (!screenCtx || !screenTex || Math.abs(k - lit) < 0.004) return false
    lit = k
    const g = screenCtx, w = 320, h = 180
    g.fillStyle = '#07080b'; g.fillRect(0, 0, w, h)
    if (k > 0) {
      const a = `#${accent.getHexString()}`
      g.save()
      g.beginPath(); g.arc(70, 120, 8 + k * 380, 0, Math.PI * 2); g.clip()
      const bg = g.createLinearGradient(0, h, w, 0)
      bg.addColorStop(0, '#171a26'); bg.addColorStop(1, '#2a2f45')
      g.fillStyle = bg; g.fillRect(0, 0, w, h)
      const glow = g.createRadialGradient(70, 150, 0, 70, 150, 260)
      glow.addColorStop(0, a); glow.addColorStop(1, 'rgba(0,0,0,0)')
      g.globalAlpha = 0.75; g.fillStyle = glow; g.fillRect(0, 0, w, h)
      // a quiet home screen: a row of tiles
      g.globalAlpha = clamp((k - 0.5) * 2, 0, 1)
      for (let i = 0; i < 5; i++) {
        g.fillStyle = i === 0 ? 'rgba(255,255,255,0.92)' : 'rgba(255,255,255,0.2)'
        g.beginPath(); g.roundRect(24 + i * 56, 104 - (i === 0 ? 5 : 0), 48, i === 0 ? 58 : 50, 8); g.fill()
      }
      g.fillStyle = 'rgba(255,255,255,0.6)'; g.fillRect(24, 34, 90, 9); g.fillRect(24, 52, 56, 6)
      g.restore()
    }
    screenTex.needsUpdate = true
    return true
  }

  // ---- the camera
  const dir = o.angle ? new Vector3(...o.angle).normalize() : o.view === 'scene' ? new Vector3(0, 0.36, 0.93) : new Vector3(0, 0.86, 0.51)
  dir.normalize()
  scene.updateMatrixWorld(true)
  const corners: Vector3[] = []
  stageGroup.traverse((n: any) => {
    const m = n as Mesh
    if (!m.isMesh || m.geometry === flat) return
    const b = new Box3().setFromObject(m)
    for (let i = 0; i < 8; i++) corners.push(new Vector3(i & 1 ? b.max.x : b.min.x, i & 2 ? b.max.y : b.min.y, i & 4 ? b.max.z : b.min.z))
  })
  const centre = new Box3().setFromPoints(corners).getCenter(new Vector3())
  const right = new Vector3().crossVectors(new Vector3(0, 1, 0), dir).normalize(), up = new Vector3().crossVectors(dir, right)
  // In the test the shoulder buttons and triggers would hide behind the body: a second, small view looks
  // at the whole controller from behind, upside down, so that left stays left and it reads as folded up,
  // with the shoulders sitting on the body where they belong.
  const pad = !o.angle && o.view === 'test' && rigs.length === 1 && rigs[0].parts.has('LT') ? rigs[0] : null
  const edge = new PerspectiveCamera(16, 4, 0.5, 200)
  const EDGE = 0.25
  let cw = 0, ch = 0
  function frameEdge(w: number, h: number) {
    if (!pad) return
    scene.updateMatrixWorld(true)
    const box = new Box3()
    const rear = ['Body', 'LT', 'RT', 'LB', 'RB']
    for (const n of rear) { const o3 = pad.parts.get(n)?.o ?? pad.model.getObjectByName(n); if (o3) box.union(new Box3().setFromObject(o3)) }
    const c = box.getCenter(new Vector3()), s = box.getSize(new Vector3())
    edge.aspect = w / h
    const tv = Math.tan((edge.fov * Math.PI) / 360)
    const dist = Math.max((s.x * 0.52) / (tv * edge.aspect), (s.y * 0.6) / tv) + s.z / 2
    edge.up.set(0, -1, 0)
    edge.position.set(c.x, c.y + dist * (pad.model.userData.outline ? -0.14 : 0.16), c.z - dist)
    edge.lookAt(c)
    edge.updateProjectionMatrix()
    edge.layers.set(1)
    pad.model.traverse((c: any) => { if (!pad.touch.includes(c)) c.layers.enable(1) })
    for (const l of [key, rimL, rimR]) l.layers.enable(1)
  }
  function frame() {
    const w = canvas.clientWidth, h = canvas.clientHeight
    if (!w || !h) return
    renderer.setSize(w, h, false)
    cw = w; ch = h
    frameEdge(w, Math.round(h * EDGE))
    camera.aspect = w / (pad ? h * (1 - EDGE) : h)
    const tv = Math.tan((camera.fov * Math.PI) / 360), th = tv * camera.aspect
    let dist = 0, lo = 1e9, hi = -1e9, le = 1e9, ri = -1e9
    for (const c of corners) {
      const rel = v.copy(c).sub(centre), depth = rel.dot(dir), px = rel.dot(right), py = rel.dot(up)
      lo = Math.min(lo, py); hi = Math.max(hi, py); le = Math.min(le, px); ri = Math.max(ri, px)
    }
    const mx = (le + ri) / 2, my = (lo + hi) / 2
    for (const c of corners) {
      const rel = v.copy(c).sub(centre), depth = rel.dot(dir), px = rel.dot(right) - mx, py = rel.dot(up) - my
      dist = Math.max(dist, depth + Math.abs(px) / th, depth + Math.abs(py) / tv)
    }
    dist *= o.view === 'scene' ? 1.05 : 1.07
    const look = centre.clone().addScaledVector(right, mx).addScaledVector(up, my)
    camera.position.copy(look).addScaledVector(dir, dist)
    camera.lookAt(look)
    camera.updateProjectionMatrix()
    dirty = true
  }
  const ro = new ResizeObserver(frame)
  ro.observe(canvas)
  frame()

  // ---- the loop
  let raf = 0, gone = false, last = performance.now(), age = building ? 0 : END + 1e6, frames = 0
  const m4 = new Matrix4(), pos = new Vector3(), scl = new Vector3(), still = new Quaternion()
  function tick(now: number) {
    if (gone) return
    raf = requestAnimationFrame(tick)
    const dt = frames ? Math.min(64, now - last) : 0
    last = now
    if (o.paused?.()) return
    age += dt
    read()
    let draw = pose(dt) || dirty
    // build-up
    if (swarms.length && age < BUILD + MELT + 50) {
      const melt = clamp((age - BUILD) / MELT, 0, 1)
      for (const s of swarms) {
        for (let i = 0; i < s.mesh.count; i++) {
          const k = ease((age / BUILD - s.late[i]) / 0.42)
          pos.set(s.from[i * 3], s.from[i * 3 + 1], s.from[i * 3 + 2]).lerp(v.set(s.to[i * 3], s.to[i * 3 + 1], s.to[i * 3 + 2]), k)
          const size = s.size * 0.86 * clamp(k * 1.6, 0, 1) * clamp(1 - (melt * 1.5 - rnd(i) * 0.5), 0, 1)
          s.mesh.setMatrixAt(i, m4.compose(pos, still, scl.setScalar(size)))
        }
        s.mesh.instanceMatrix.needsUpdate = true
        s.mesh.visible = melt < 1
      }
      for (const m of faded) m.opacity = ease(melt)
      draw = true
    } else if (swarms.length && faded.length) {
      for (const s of swarms) s.mesh.visible = false
      for (const m of faded) { m.opacity = 1; m.alphaHash = false; m.needsUpdate = true }
      faded.length = 0
      draw = true
    }
    // the streams and the screen
    if (streams.length) {
      const run = o.still || !building ? 1e6 : age - BUILD - MELT * 0.6
      let any = false
      for (const s of streams) {
        const reach = s.ok ? 1 : 0.46
        for (let i = 0; i < s.mesh.count; i++) {
          // each cube leaves a little after the one before it, and comes again
          const phase = o.still ? i / s.mesh.count : (run / 1700 - i / s.mesh.count) % 1
          const t = o.still ? phase : run / 1700 - i / s.mesh.count < 0 ? -1 : phase
          let size = 0
          if (t >= 0 && t <= reach) {
            s.curve.getPoint(t, pos)
            size = (s.ok ? 0.075 : 0.06) * (0.55 + 0.45 * rnd(i)) * Math.min(1, t * 9, (reach - t) * (s.ok ? 9 : 4) + 0.1)
            // the stream that cannot reach the screen crumbles where it breaks off
            if (!s.ok && t > 0.3) pos.y -= (t - 0.3) ** 2 * 6 * rnd(i * 3)
            pos.y += (rnd(i * 7) - 0.5) * 0.09
            pos.z += (rnd(i * 13) - 0.5) * 0.09
          }
          s.mesh.setMatrixAt(i, m4.compose(pos, still, scl.setScalar(size)))
        }
        s.mesh.instanceMatrix.needsUpdate = true
        if (s.ok) any = true
        // a broken stream is shown once and then stays quiet
        s.mesh.visible = s.ok || o.still || run < 3200
      }
      if (paintScreen(any ? (building ? ease((run - 1600) / 900) : 1) : 0)) draw = true
      if (!o.still && (building || streams.some(s => s.ok))) draw = true
    }
    // turning slowly, or lying the way the real controller is held
    for (const [n, r] of rigs.entries()) {
      const tilt = o.tilt?.()
      let rx = tiltToViewer, ry = 0, rz = 0
      if (o.view === 'scene' && !o.still) ry = 0.24 * Math.sin(now / 2600 + n * 1.3) * ease((age - BUILD) / 1400)
      if (tilt) { rx += clamp(-tilt.pitch, -40, 40) * Math.PI / 180; rz = clamp(-tilt.roll, -40, 40) * Math.PI / 180 }
      if (Math.abs(r.turn.rotation.x - rx) + Math.abs(r.turn.rotation.y - ry) + Math.abs(r.turn.rotation.z - rz) > 0.0015) {
        r.turn.rotation.set(rx, ry, rz)
        draw = true
      }
    }
    if (!draw) return
    dirty = false
    frames++
    if (!pad) { renderer.render(scene, camera); return }
    const top = Math.round(ch * EDGE)
    renderer.setScissorTest(true)
    renderer.setViewport(0, 0, cw, ch - top); renderer.setScissor(0, 0, cw, ch - top)
    renderer.render(scene, camera)
    renderer.setViewport(0, ch - top, cw, top); renderer.setScissor(0, ch - top, cw, top)
    renderer.render(scene, edge)
    renderer.setScissorTest(false)
  }
  raf = requestAnimationFrame(tick)

  return {
    dispose() {
      if (gone) return
      gone = true
      cancelAnimationFrame(raf)
      ro.disconnect()
      down.clear()
      scene.traverse((n: any) => {
        const m = n as Mesh
        if (!m.isMesh) return
        ;(m.geometry as BufferGeometry).dispose()
        for (const mat of Array.isArray(m.material) ? m.material : [m.material]) mat.dispose()
        ;(m as InstancedMesh).isInstancedMesh && (m as InstancedMesh).dispose()
      })
      for (const t of textures) t.dispose()
      env.dispose()
      renderer.dispose()
      renderer.forceContextLoss()
    },
    skip() { if (age < END) { age = END; dirty = true } },
    key(code, on) { if (on) down.add(code); else down.delete(code) },
    wheel(dy) { wheelSpin += Math.sign(dy) * 0.6 },
    motion(dx, dy) { move.x = clamp(move.x + dx / 900, -0.16, 0.16); move.y = clamp(move.y + dy / 900, -0.16, 0.16) },
    stats: () => ({ frames, calls: renderer.info.render.calls, triangles: renderer.info.render.triangles }),
  }
}
