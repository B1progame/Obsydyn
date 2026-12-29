// Runs inside the closed-off frame (frame.ts) and draws one landscape that came from GitHub. It has no way to the app,
// its commands or the network: it only gets the scene's code, a size and the moments to draw.
import * as three from 'three'
import * as geometry from 'three/addons/utils/BufferGeometryUtils.js'
import * as kit from './kit'
import * as plants from './plants'

const w = window as any
for (const k of ['__TAURI_INTERNALS__', '__TAURI__', '__TAURI_INVOKE__', 'ipc', 'chrome', 'webkit']) {
  try { delete w[k] } catch { /* fixed */ }
  try { if (w[k]) Object.defineProperty(w, k, { value: undefined }) } catch { /* fixed */ }
}
const parts: Record<string, unknown> = { three, 'three/addons/utils/BufferGeometryUtils.js': geometry, kit, plants }
const say = (m: object, move: Transferable[] = []) => parent.postMessage(m, '*', move)
let s: kit.Stage | undefined, el: HTMLCanvasElement
addEventListener('message', async e => {
  if (e.source !== parent) return
  const m = e.data
  try {
    if (m.do === 'open') {
      el = document.createElement('canvas'); document.body.append(el)
      el.addEventListener('webglcontextlost', x => { x.preventDefault(); if (s) say({ lost: true }) })
      const module: { exports: any } = { exports: {} }
      new Function('module', 'exports', 'require', m.code)(module, module.exports, (n: string) => { if (!(n in parts)) throw new Error('unknown part ' + n); return parts[n] })
      s = await kit.stage(el, module.exports.default ?? module.exports, m.q)
      s!.size(m.w, m.h)
      const ms = s!.cost()
      s!.draw(20)
      say({ open: true, ms })
    } else if (m.do === 'size') s?.size(m.w, m.h)
    else if (m.do === 'draw') { s?.draw(m.t); say({ drawn: true }) }
    else if (m.do === 'still' && s) { s.draw(m.t); const picture = await createImageBitmap(el); say({ picture }, [picture]) }
  } catch (x) { say({ error: String(x) }) }
})
say({ ready: true })
