// "Reduce effects": the liquid glass material drops its blur and the lens band (data-fx='low' on the stage).
// Setting `reduce_fx`: auto (default), on, off. Auto goes up a ladder (fxladder.ts): first the landscape stands
// still, then the blur goes too. A software or very weak graphics renderer is at the top at once.
import { pv, app } from './state.svelte'
import { api } from './api'
import { climb, fresh, pack, unpack } from './fxladder'

export const fxAuto = $state({ weak: false, step: 0 })

/** True for software renderers: no GPU to blur with. */
export function weakGpu(): boolean {
  try {
    const gl = document.createElement('canvas').getContext('webgl')
    const ext = gl?.getExtension('WEBGL_debug_renderer_info')
    const r = ext && gl ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : ''
    return /swiftshader|llvmpipe|softpipe|basic render|software/i.test(r)
  } catch { return false }
}

const auto = () => pv('reduce_fx', 'auto') === 'auto'
export const fxLow = () => { const v = pv('reduce_fx', 'auto'); return v === 'on' || (v === 'auto' && (fxAuto.weak || fxAuto.step >= 2)) }
/** Auto, step 1 and up: the landscape is one still picture. */
export const fxStill = () => auto() && fxAuto.step >= 1

const KEY = 'obs-fx'
let ladder = fresh(), version = ''
let started = false
/** Call once: checks the renderer, then measures now and then while idle and while the focus is moved around. */
export function initFxLevel() {
  if (started) return
  started = true
  fxAuto.weak = weakGpu()
  // what was found last time counts at once; a new version of the app forgets it as soon as it says who it is
  const read = () => { try { return localStorage.getItem(KEY) } catch { return null } }
  ladder = unpack(read(), '', Date.now()); fxAuto.step = ladder.step
  api.appVersion().then(v => {
    version = v
    const s = read()
    if (s && s.split('|')[2] && s.split('|')[2] !== v) { ladder = fresh(); fxAuto.step = 0 }
  }).catch(() => {})

  const may = () => auto() && !fxAuto.weak && ladder.step < 2 && !app.running.length && !app.launching && !app.intro && !document.hidden && document.hasFocus()
  let busy = false, timer: ReturnType<typeof setTimeout> | undefined, moved = -6000, idle = 0
  const later = (ms: number) => { clearTimeout(timer); timer = setTimeout(() => sample(false), ms) }
  function sample(moving: boolean) {
    if (busy || !may()) { if (!moving) later(10000); return }
    busy = true
    const ms: number[] = [], long = moving ? 2000 : 3000
    let t0 = 0, last = 0
    const f = (t: number) => {
      // a game, another window or a hidden one spoils the whole measurement
      if (!may()) { busy = false; if (!moving) later(10000); return }
      if (last) ms.push(t - last); else t0 = t
      last = t
      if (t - t0 < long) { requestAnimationFrame(f); return }
      busy = false
      const was = ladder.step, known = ladder.hz30
      ladder = climb(ladder, ms, moving)
      fxAuto.step = ladder.step
      if (ladder.step !== was || ladder.hz30 !== known) try { localStorage.setItem(KEY, pack(ladder, version, Date.now())) } catch { /* measured again next time */ }
      // after a step (or a doubt) look again soon, otherwise rarely
      if (ladder.step !== was) later(8000); else if (!moving) later(++idle < 3 ? 60000 : 300000)
    }
    requestAnimationFrame(f)
  }
  // keyboard and controller move the focus: that is when stutter is seen
  document.addEventListener('focusin', () => { if (performance.now() - moved > 6000 && !busy && may()) { moved = performance.now(); sample(true) } })
  later(6000)
}
