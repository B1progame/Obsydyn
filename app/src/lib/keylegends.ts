// The letters on the 3D keyboard: drawn once into one picture, one small plane per key (it moves with its
// key). They follow the keyboard layout where the browser tells it, else German ISO.
import { CanvasTexture, Mesh, MeshBasicMaterial, PlaneGeometry, SRGBColorSpace, Box3, Vector3, type Object3D } from 'three'

const DE: Record<string, string> = {
  Backquote: '^', Minus: 'ß', Equal: '´', KeyY: 'Z', KeyZ: 'Y', BracketLeft: 'Ü', BracketRight: '+', Semicolon: 'Ö', Quote: 'Ä',
  Backslash: '#', IntlBackslash: '<', Comma: ',', Period: '.', Slash: '-',
}
const NAMES: Record<string, string> = {
  Escape: 'Esc', Tab: '⇥', CapsLock: '⇪', ShiftLeft: '⇧', ShiftRight: '⇧', ControlLeft: 'Strg', ControlRight: 'Strg', MetaLeft: '❖', MetaRight: '❖',
  AltLeft: 'Alt', AltRight: 'Alt Gr', ContextMenu: '☰', Enter: '↵', Backspace: '⌫', Space: '', ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→',
  PrintScreen: 'Druck', ScrollLock: 'Rollen', Pause: 'Pause', Insert: 'Einfg', Delete: 'Entf', Home: 'Pos1', End: 'Ende', PageUp: 'Bild↑', PageDown: 'Bild↓',
  NumLock: 'Num', NumpadDivide: '/', NumpadMultiply: '*', NumpadSubtract: '-', NumpadAdd: '+', NumpadEnter: '↵', NumpadDecimal: ',',
}

export function legendFor(code: string, map?: Map<string, string> | null) {
  if (code in NAMES) return NAMES[code]
  const own = map?.get(code)
  if (own) return own.length === 1 && own !== 'ß' ? own.toUpperCase() : own
  if (code in DE) return DE[code]
  return code.replace(/^(Key|Digit|Numpad)/, '')
}

export async function keyLegends(keyboard: Object3D, anisotropy: number): Promise<CanvasTexture | null> {
  let map: Map<string, string> | null = null
  try { map = (await (navigator as any).keyboard?.getLayoutMap?.()) ?? null } catch { map = null }
  const keys: Object3D[] = []
  keyboard.traverse((o: Object3D) => { if (o.name.startsWith('Key_')) keys.push(o) })
  if (!keys.length) return null
  const CELL = 96, COLS = 11, rows = Math.ceil(keys.length / COLS)
  const c = document.createElement('canvas')
  c.width = COLS * CELL
  c.height = rows * CELL
  const g = c.getContext('2d')!
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.fillStyle = '#e8eaf0'
  keys.forEach((k, i) => {
    const text = legendFor(k.name.slice(4), map)
    const size = text.length > 4 ? 26 : text.length > 2 ? 32 : text.length === 2 ? 40 : 50
    g.font = `500 ${size}px "Inter Variable", Inter, system-ui, sans-serif`
    g.fillText(text, (i % COLS) * CELL + CELL / 2, Math.floor(i / COLS) * CELL + CELL / 2, CELL - 6)
  })
  const tex = new CanvasTexture(c)
  tex.colorSpace = SRGBColorSpace
  tex.anisotropy = anisotropy
  const mat = new MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, opacity: 0.86, toneMapped: false })
  keyboard.updateMatrixWorld(true)
  const at = new Vector3(), size = new Vector3()
  keys.forEach((k, i) => {
    // the key's own measures, before the stage turns it
    const mesh = k as Mesh
    const box = new Box3()
    if (mesh.geometry) { mesh.geometry.computeBoundingBox(); box.copy(mesh.geometry.boundingBox!) }
    else k.children.forEach((ch: any) => { const g2 = (ch as Mesh).geometry; if (g2) { g2.computeBoundingBox(); box.union(g2.boundingBox!) } })
    box.getSize(size)
    box.getCenter(at)
    const side = Math.min(size.x, size.z) * 0.94
    const geo = new PlaneGeometry(side, side)
    const uv = geo.attributes.uv
    for (let j = 0; j < uv.count; j++) uv.setXY(j, (i % COLS + uv.getX(j)) / COLS, 1 - (Math.floor(i / COLS) + 1 - uv.getY(j)) / rows)
    const p = new Mesh(geo, mat)
    p.rotation.x = -Math.PI / 2
    p.position.set(at.x, box.max.y + 0.004, at.z)
    k.add(p)
  })
  return tex
}
