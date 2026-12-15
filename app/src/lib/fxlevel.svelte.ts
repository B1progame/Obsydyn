// "Reduce effects": the liquid glass material drops its blur and the lens band (data-fx='low' on the stage).
// Setting `reduce_fx`: auto (default), on, off. Auto turns it on for a software or very weak graphics
// renderer, or when the interface itself measures well under 30 frames a second while nothing else runs.
import { pv, app } from './state.svelte'

export const fxAuto = $state({ weak: false, slow: false })

/** True for software renderers: no GPU to blur with. */
export function weakGpu(): boolean {
  try {
    const gl = document.createElement('canvas').getContext('webgl')
    const ext = gl?.getExtension('WEBGL_debug_renderer_info')
    const r = ext && gl ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : ''
    return /swiftshader|llvmpipe|softpipe|basic render|software/i.test(r)
  } catch { return false }
}

export const fxLow = () => { const v = pv('reduce_fx', 'auto'); return v === 'on' || (v === 'auto' && (fxAuto.weak || fxAuto.slow)) }

let started = false
/** Call once: checks the renderer, then samples the frame rate for 3 seconds a little after start (and again a minute later). */
export function initFxLevel() {
  if (started) return
  started = true
  fxAuto.weak = weakGpu()
  const sample = () => {
    if (pv('reduce_fx', 'auto') !== 'auto' || fxAuto.slow || app.running.length || document.hidden) return
    let n = 0, t0 = 0
    const f = (t: number) => {
      if (!t0) t0 = t
      n++
      if (t - t0 < 3000) { requestAnimationFrame(f); return }
      if ((n * 1000) / (t - t0) < 28) fxAuto.slow = true
    }
    requestAnimationFrame(f)
  }
  setTimeout(sample, 12000); setTimeout(sample, 70000)
}
