// One live landscape on screen, whichever way it is drawn: the ones inside the app in the page itself, the ones from
// GitHub in a frame of their own without any rights (no origin, no network, no commands of the app).
import type { Build, Quality } from './kit'

export type Live = {
  el: HTMLElement; ms: number
  draw(t: number): void; size(w: number, h: number): void
  /** the picture of this moment, to be shown while the graphics card is given back */
  still(t: number): Promise<CanvasImageSource & { width: number; height: number }>
  dispose(): void
}
type Open = { box: HTMLElement; q: Quality; w: number; h: number; gone: () => boolean; lost: () => void }

export async function inPage(b: Build, o: Open): Promise<Live | undefined> {
  const el = document.createElement('canvas')
  el.className = 'live'
  let shut = false
  el.addEventListener('webglcontextlost', e => { e.preventDefault(); if (!shut) o.lost() })
  const { stage } = await import('./kit')
  const s = await stage(el, b, o.q, o.gone)
  if (!s || o.gone()) { shut = true; s?.dispose(); return }
  s.size(o.w, o.h)
  const ms = s.cost()
  o.box.append(el); s.draw(20)
  return { el, ms, draw: s.draw, size: s.size, still: async t => { s.draw(t); return el }, dispose() { if (shut) return; shut = true; s.dispose(); el.remove() } }
}

const RULES = "default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval'; style-src 'unsafe-inline'; img-src data: blob:"
export const page = (player: string) => `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${RULES}"><style>html,body{margin:0;height:100%;overflow:hidden;background:#000}canvas{position:fixed;inset:0;width:100%;height:100%}</style><body><script>${player.replace(/<\/(script)/gi, '<\\/$1').replace(/<!--/g, '<\\!--')}</script>`

export async function inFrame(code: string, o: Open): Promise<Live | undefined> {
  const { default: player } = await import('virtual:land-player')
  if (o.gone()) return
  const f = document.createElement('iframe')
  f.className = 'live'; f.setAttribute('sandbox', 'allow-scripts'); f.inert = true; f.tabIndex = -1; f.title = ''
  f.srcdoc = page(player)
  let shut = false, busy = false, open = false
  const wait: { key: string; ok: (m: any) => void; no: (e: Error) => void }[] = []
  const hear = (e: MessageEvent) => {
    if (e.source !== f.contentWindow) return
    const m = e.data ?? {}
    if (m.drawn) { busy = false; return }
    if (m.lost) { if (!shut) o.lost(); return }
    if (m.error) { console.warn('landscape', m.error); busy = false; wait.splice(0).forEach(x => x.no(new Error(m.error))); if (open && !shut) o.lost(); return }
    const i = wait.findIndex(x => x.key in m)
    if (i >= 0) wait.splice(i, 1)[0].ok(m)
  }
  const next = (key: string, ms: number) => new Promise<any>((ok, no) => {
    const x = { key, ok, no }; wait.push(x)
    setTimeout(() => { const i = wait.indexOf(x); if (i >= 0) { wait.splice(i, 1); no(new Error('no answer: ' + key)) } }, ms)
  })
  const tell = (m: object) => f.contentWindow?.postMessage(m, '*')
  const dispose = () => { if (shut) return; shut = true; removeEventListener('message', hear); f.remove() }
  addEventListener('message', hear)
  try {
    const ready = next('ready', 8000)
    o.box.append(f)
    await ready
    const opened = next('open', 20000)
    tell({ do: 'open', code, q: o.q, w: o.w, h: o.h })
    const { ms } = await opened
    if (o.gone()) { dispose(); return }
    open = true
    return {
      el: f, ms: Number(ms) || 0, dispose,
      draw(t) { if (busy) return; busy = true; tell({ do: 'draw', t }) },
      size(w, h) { tell({ do: 'size', w, h }) },
      async still(t) { const got = next('picture', 3000); tell({ do: 'still', t }); return (await got).picture },
    }
  } catch (e) { dispose(); throw e }
}
