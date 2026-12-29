// The controllers' surroundings, made in code: a dim room with a few soft boxes to reflect, the fine grain
// of the plastic, and the soft spot under a controller in its own shape.
import { BackSide, CanvasTexture, Mesh, MeshBasicMaterial, PlaneGeometry, PMREMGenerator, Scene, SphereGeometry, Vector3, WebGLRenderer, Color } from 'three'
import type { P2 } from './mesh'

export function studio(renderer: WebGLRenderer) {
  const scene = new Scene()
  const made: { dispose(): void }[] = []
  const add = (geo: any, mat: any) => { made.push(geo, mat); const m = new Mesh(geo, mat); scene.add(m); return m }
  add(new SphereGeometry(20, 32, 16), new MeshBasicMaterial({ color: new Color(0.11, 0.115, 0.135), side: BackSide }))
  const flat = new PlaneGeometry(1, 1)
  const soft = (x: number, y: number, z: number, w: number, h: number, power: number, tint = [1, 1, 1]) => {
    // three layers, so that the light has no hard border
    for (const [k, part] of [[1.5, 0.12], [1.2, 0.3], [0.9, 1]]) {
      const m = add(flat, new MeshBasicMaterial({ color: new Color(tint[0] * power * part, tint[1] * power * part, tint[2] * power * part) }))
      m.position.set(x, y, z).multiplyScalar(1 + (k - 0.9) * 0.02)
      m.scale.set(w * k, h * k, 1)
      m.lookAt(new Vector3())
    }
  }
  soft(-3, 9, 2, 8, 5, 2.2)
  soft(-9, 2.5, 1, 2, 9, 2.6)
  soft(9, 3.5, -1, 1.6, 9, 1.9, [0.9, 0.93, 1])
  soft(1, 5, -9, 12, 1.4, 2.4)
  soft(2, 3, 9, 10, 2.2, 1.3)
  soft(-6, 7, -6, 5, 2, 1.8)
  soft(0, -8, 3, 10, 6, 0.22)
  const pmrem = new PMREMGenerator(renderer)
  const env = pmrem.fromScene(scene, 0.02)
  pmrem.dispose()
  for (const t of made) t.dispose()
  return env
}

export function shadowOf(outline: P2[], wide: number, deep: number) {
  const c = document.createElement('canvas')
  c.width = c.height = 256
  const g = c.getContext('2d')!
  const path = () => {
    g.beginPath()
    outline.forEach(([x, v], i) => g[i ? 'lineTo' : 'moveTo'](128 + (x / 100 / wide) * 256, 128 - (v / 100 / deep) * 256))
    g.closePath()
  }
  for (const [blur, alpha] of [[16, 0.55], [6, 0.35]]) {
    g.filter = `blur(${blur}px)`
    g.fillStyle = `rgba(0,0,0,${alpha})`
    path(); g.fill()
  }
  return new CanvasTexture(c)
}
