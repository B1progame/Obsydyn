<script lang="ts">
  // Ambient particles that follow the theme. They react to the mouse pointer.
  // Snow is its own drawing: three depths of soft flakes, and a blanket that slowly grows on top of
  // the cards and bars, follows their rounded corners, and slides off as powder when they move. It can be touched: the
  // pointer ploughs through it, selecting something under it knocks it down, the right stick shakes it off.
  import { slowly, steps } from './slow'
  import { app } from './state.svelte'
  // `rest`: a menu lies over them, they wait where they are
  let { mode, settle = false, rest = false }: { mode: string; settle?: boolean; rest?: boolean } = $props()
  let resting = false
  $effect(() => { resting = rest })
  let cv: HTMLCanvasElement
  let top: HTMLCanvasElement
  let air: HTMLCanvasElement
  type P = { x: number; y: number; vx: number; vy: number; r: number; a: number; ph: number; rot: number }
  const W = 960, H = 540

  /** Canvases as sharp as the screen, drawn in a fixed coordinate system. */
  function fit(c: HTMLCanvasElement, w: number) {
    const b = c.getBoundingClientRect(), px = Math.round(Math.min(2560, b.width * (window.devicePixelRatio || 1)))
    if (!px) return false
    const fresh = c.width !== px
    if (fresh) { c.width = px; c.height = Math.round(px * 9 / 16) }
    c.getContext('2d')!.setTransform(px / w, 0, 0, px / w, 0, 0)
    return fresh
  }

  $effect(() => {
    const m = mode
    if (m === 'off') return
    fit(cv, W); if (m === 'snow') { fit(top, 1920); fit(air, 1920) }
    cv.getContext('2d')!.clearRect(0, 0, W, H); top.getContext('2d')!.clearRect(0, 0, 1920, 1080); air.getContext('2d')!.clearRect(0, 0, 1920, 1080)
    return m === 'snow' ? snow(settle) : motes(m)
  })

  // ---------------------------------------------------------------- snow
  type Surf = { el: Element; x: number; y: number; w: number; rad: number; seed: number; born: number; gone: number; k: Float32Array }
  // powder in the air. v is the speed it settles into; `from` is what it was knocked off, so it doesn't land
  // right back there. With a life it only fades (snow sliding off as a page changes), without one it falls all the way
  type Dust = { x: number; y: number; vx: number; vy: number; r: number; v: number; ph: number; from?: Surf; born: number; life: number }
  function snow(sticky: boolean) {
    const ctx = cv.getContext('2d')!, tctx = top.getContext('2d')!, actx = air.getContext('2d')!
    const SW = 1920, SH = 1080
    // one soft round flake, drawn once and stamped: sharp in the middle distance, blurred up close
    const stamp = (soft: number) => {
      const c = document.createElement('canvas'); c.width = c.height = 64
      const g = c.getContext('2d')!, rg = g.createRadialGradient(32, 32, 0, 32, 32, 32)
      rg.addColorStop(0, 'rgba(255,255,255,1)'); rg.addColorStop(1 - soft, `rgba(250,252,255,${soft > 0.8 ? 0.8 : 0.95})`)
      rg.addColorStop(1 - soft * 0.45, 'rgba(240,246,255,0.28)'); rg.addColorStop(1, 'rgba(240,246,255,0)')
      g.fillStyle = rg; g.fillRect(0, 0, 64, 64); return c
    }
    const mid = stamp(0.6), blur = stamp(0.96)
    // far: many, tiny, slow. middle: the snow you notice. near: a few large ones out of focus
    const LAYERS = [
      { n: 110, r: [1.3, 2.1], v: [16, 26], a: [0.22, 0.5], sway: 7, img: mid },
      { n: 60, r: [2.4, 4], v: [34, 54], a: [0.6, 0.92], sway: 15, img: mid },
      { n: 11, r: [11, 22], v: [70, 105], a: [0.07, 0.15], sway: 30, img: blur },
    ]
    const R = (p: number[]) => p[0] + Math.random() * (p[1] - p[0])
    const ps = LAYERS.flatMap((l, d) => Array.from({ length: l.n }, () => ({ d, x: Math.random() * SW, y: Math.random() * SH, r: R(l.r), v: R(l.v), a: R(l.a), ph: Math.random() * 6.28, w: 0.25 + Math.random() * 0.4, vx: 0, vy: 0, in: 1 })))

    let mx = -9999, my = -9999, lx = -9999, ly = -9999, mvx = 0, mvy = 0, movedT = 0
    const onMove = (e: PointerEvent) => { const b = cv.getBoundingClientRect(); mx = ((e.clientX - b.left) / b.width) * SW; my = ((e.clientY - b.top) / b.height) * SH; movedT = performance.now() }
    /** The air around the pointer: a moving hand sweeps flakes along with it, a resting one parts them. `g` is how light the flake is. */
    const blow = (p: { vx: number; vy: number }, x: number, y: number, g: number, dt: number, calm: number) => {
      // distance to the way the pointer took since the last frame, so a fast hand misses nothing
      const wx = mx - lx, wy = my - ly, q = Math.max(0, Math.min(1, ((x - lx) * wx + (y - ly) * wy) / (wx * wx + wy * wy || 1)))
      const dx = x - lx - wx * q, dy = y - ly - wy * q, d = Math.hypot(dx, dy)
      if (d > 190) return
      const f = (1 - d / 190) ** 2 * g, take = Math.min(0.6, f * dt * 9 * Math.min(1, Math.hypot(mvx, mvy) / 250))
      p.vx += (mvx * 0.55 - p.vx) * take + (dx / (d + 1)) * 950 * f * dt * calm
      p.vy += (mvy * 0.55 - p.vy) * take + (dy / (d + 1)) * 950 * f * dt * calm
    }
    // ---- touching it. Each surface keeps how much snow is left along its edge: 1 is untouched, 0 is
    // bare, more than 1 is a heap pushed together. Bare places fill up again by themselves.
    const COL = 6
    const puff = (s: Surf, x: number, y: number, vx: number, n: number, t: number) => {
      for (let i = 0; i < n && dust.length < 700; i++) {
        const r = 1.5 + Math.random() ** 2 * 2.5
        dust.push({ x: x + (Math.random() - 0.5) * 26, y: y - Math.random() * 9, vx: vx * (0.15 + Math.random() * 0.5) + (Math.random() - 0.5) * 60, vy: -Math.random() * 45, r, v: 34 + r * 12 + Math.random() * 26, ph: Math.random() * 6.28, from: s, born: t, life: Infinity })
      }
    }
    /** Takes snow away around x and pushes part of it to the side the hand moves to. */
    const plough = (s: Surf, x: number, wide: number, push: number, t: number) => {
      const g = grown(s, t), c = (x - s.x) / COL, w = wide / COL
      let took = 0
      for (let i = Math.max(0, Math.floor(c - w)); i <= Math.min(s.k.length - 1, Math.ceil(c + w)); i++) {
        const f = Math.max(0, 1 - Math.abs(i - c) / w), cut = s.k[i] * Math.min(1, f * 1.7)
        s.k[i] -= cut; took += cut
      }
      if (took < 0.15 || g < 0.05) return
      if (push) for (let j = 0, left = took * 0.5; j < 7; j++) {
        const i = Math.round(c + Math.sign(push) * (w + j)); if (i < 2 || i > s.k.length - 3) break
        const put = Math.min(2.3 - s.k[i], left * 0.3); if (put > 0) { s.k[i] += put; left -= put }
      }
      // loose snow settles into soft shapes, never steps
      for (let p = 0; p < 2; p++) for (let i = 1; i < s.k.length - 1; i++) s.k[i] = (s.k[i - 1] + s.k[i] * 2 + s.k[i + 1]) / 4
      puff(s, x, s.y - 2, push, Math.min(16, Math.ceil(took * 2.4 * g)), t)
      touched = t
    }
    let px = -9999, py = -9999, touched = 0
    const onWipe = (e: PointerEvent) => {
      const b = cv.getBoundingClientRect(), x = ((e.clientX - b.left) / b.width) * SW, y = ((e.clientY - b.top) / b.height) * SH, t = performance.now()
      if (px > -999) for (const s of surfs) {
        if (s.gone || Math.min(y, py) > s.y + 16 || Math.max(y, py) < s.y - 30 || Math.max(x, px) < s.x - 20 || Math.min(x, px) > s.x + s.w + 20) continue
        // a fast hand skips pixels: walk the whole way it took
        const n = Math.max(1, Math.ceil(Math.abs(x - px) / 22)), push = Math.max(-420, Math.min(420, (x - px) * 9))
        for (let i = 1; i <= n; i++) { const q = i / n, yy = py + (y - py) * q; if (yy > s.y - 30 && yy < s.y + 16) plough(s, px + (x - px) * q, 20, push, t) }
      }
      px = x; py = y
    }
    // a click on it, or selecting a button right under it, knocks a piece down
    const onPress = (e: PointerEvent) => { onWipe(e); const t = performance.now(); for (const s of surfs) if (!s.gone && Math.abs(py - s.y) < 34 && px > s.x && px < s.x + s.w) { plough(s, px, 64, 0, t); puff(s, px, s.y - 3, 0, 22, t) } }
    const knock = (el: EventTarget | null) => {
      if (!(el instanceof Element)) return
      const s = surfs.find(s => !s.gone && s.el !== el && s.el.contains(el)); if (!s) return
      const p = where(el); if (p.w < 10 || p.y > s.y + 30) return
      plough(s, p.x + p.w / 2, Math.min(70, p.w * 0.42), 0, performance.now())
    }
    const onFocus = (e: FocusEvent) => knock(e.target), onObs = (e: Event) => knock((e as CustomEvent).detail)
    const onShake = (e: Event) => {
      const dir = (e as CustomEvent).detail as number, t = performance.now()
      for (const s of surfs) if (!s.gone) {
        const g = grown(s, t)
        for (let i = 0; i < s.k.length; i += 3) if (s.k[i] > 0.15 && g > 0.1) puff(s, s.x + i * COL, s.y - 2, dir * 260, Math.random() < 0.75 ? 1 : 2, t)
        s.k.fill(0); touched = t
      }
    }
    if (sticky) {
      window.addEventListener('pointermove', onWipe); window.addEventListener('pointerdown', onPress); window.addEventListener('obs-shake', onShake)
      window.addEventListener('focusin', onFocus); window.addEventListener('obs-focus', onObs)
    }
    const letGo = () => {
      window.removeEventListener('pointermove', onMove); window.removeEventListener('pointermove', onWipe); window.removeEventListener('pointerdown', onPress); window.removeEventListener('obs-shake', onShake)
      window.removeEventListener('focusin', onFocus); window.removeEventListener('obs-focus', onObs)
    }
    window.addEventListener('pointermove', onMove)

    let surfs: Surf[] = [], dust: Dust[] = [], last = performance.now(), scanT = 0, drawT = 0, wiped = true, airy = false
    const MELT = 350
    const where = (el: Element) => {
      const b = cv.getBoundingClientRect(), r = el.getBoundingClientRect(), k = SW / (b.width || 1)
      return { x: (r.left - b.left) * k, y: (r.top - b.top) * k, w: r.width * k, h: r.height * k, r, b }
    }
    const shed = (s: Surf, t: number) => {
      s.gone = t
      const g = grown(s, t); if (g < 0.15) return
      for (let i = 0, n = Math.min(26, s.w / 14) * g; i < n; i++) dust.push({ x: s.x + s.w * (0.08 + Math.random() * 0.84), y: s.y - Math.random() * 5, vx: (Math.random() - 0.5) * 34, vy: -12 + Math.random() * 30, r: 1 + Math.random() * 2.1, v: 120, ph: 0, born: t, life: 700 + Math.random() * 900 })
    }
    const covered = (el: Element, r: DOMRect) => { const o = document.elementFromPoint(r.left + r.width / 2, r.top + 5); return !!o && !el.contains(o) && !o.contains(el) }
    const scan = (t: number) => {
      // a page or panel opened over it: the snow fades away with the surface
      for (const s of surfs) if (!s.gone && covered(s.el, s.el.getBoundingClientRect())) s.gone = t
      for (const el of document.querySelectorAll('.card, .tab-capsule')) {
        if (surfs.some(s => s.el === el && !s.gone)) continue
        const p = where(el)
        if (p.w < 90 || p.h < 50 || p.y < 14 || p.y > SH - 30 || p.x < 0 || p.x + p.w > SW + 4) continue
        const cs = getComputedStyle(el)
        if (cs.visibility === 'hidden' || el.closest('[inert], .away, [data-nosnow], [data-ov]')) continue
        if (covered(el, p.r)) continue
        surfs.push({ el, x: p.x, y: p.y, w: p.w, rad: Math.min(p.h / 2, p.w / 2, parseFloat(cs.borderTopLeftRadius) || 0), seed: Math.random() * 1000, born: t + Math.random() * 2500, gone: 0, k: new Float32Array(Math.ceil(p.w / COL) + 1).fill(1) })
      }
    }
    /** 0 to 1: how much has settled. Quick at first, full after about a minute. */
    const grown = (s: Surf, t: number) => t < s.born ? 0 : 1 - Math.exp(-(t - s.born) / 20000)

    const hash = (n: number) => { const v = Math.sin(n * 127.1) * 43758.5453; return v - Math.floor(v) }
    const noise = (x: number) => { const i = Math.floor(x), f = x - i, u = f * f * (3 - 2 * f); return hash(i) * (1 - u) + hash(i + 1) * u }
    const ease = (v: number) => { const c = Math.max(0, Math.min(1, v)); return c * c * (3 - 2 * c) }

    const blanket = (s: Surf, t: number) => {
      const g = grown(s, t); if (g <= 0.01) return
      const alpha = ease(g * 4) * (s.gone ? Math.max(0, 1 - (t - s.gone) / MELT) : 1)
      if (alpha <= 0) return
      // snow holds on the flat part and a little way down each rounded corner, then thins out
      const from = s.rad * 0.22, len = s.w - from * 2, n = Math.max(12, Math.round(len / 6))
      const tall = Math.min(15, 8 + s.w * 0.012) * g, tail = Math.min(len * 0.34, 110)
      const up: [number, number][] = [], low: [number, number][] = []
      for (let i = 0; i <= n; i++) {
        const dx = from + (len * i) / n, c = Math.min(dx, s.w - dx)
        const edge = c < s.rad ? s.rad - Math.sqrt(Math.max(0, s.rad * s.rad - (s.rad - c) ** 2)) : 0
        const thin = ease((c - from) / tail)
        const at = dx / COL, a0 = Math.floor(at), left = s.k[a0] + ((s.k[a0 + 1] ?? s.k[a0]) - s.k[a0]) * (at - a0)
        const h = left * tall * (0.34 + 0.6 * noise(s.seed + dx / 78) + 0.16 * noise(s.seed * 2 + dx / 24)) * thin
        const hang = (1.4 + 3.4 * noise(s.seed * 3 + dx / 42) ** 2) * g * thin * Math.min(1, left)
        up.push([s.x + dx, s.y + edge - h]); low.push([s.x + dx, s.y + edge + hang])
      }
      const line = (pts: [number, number][]) => { for (let i = 1; i < pts.length - 1; i++) tctx.quadraticCurveTo(pts[i][0], pts[i][1], (pts[i][0] + pts[i + 1][0]) / 2, (pts[i][1] + pts[i + 1][1]) / 2); const e = pts[pts.length - 1]; tctx.lineTo(e[0], e[1]) }
      tctx.globalAlpha = alpha
      tctx.beginPath(); tctx.moveTo(up[0][0], up[0][1]); line(up); line([...low].reverse()); tctx.closePath()
      const lg = tctx.createLinearGradient(0, s.y - tall, 0, s.y + 5)
      lg.addColorStop(0, '#ffffff'); lg.addColorStop(0.5, '#eef4fd'); lg.addColorStop(1, '#b9c9e2')
      tctx.shadowColor = 'rgba(3,8,22,0.5)'; tctx.shadowBlur = 9; tctx.shadowOffsetY = 4
      tctx.fillStyle = lg; tctx.fill()
      tctx.shadowColor = 'transparent'; tctx.shadowBlur = 0; tctx.shadowOffsetY = 0
      // loose powder along both edges, so the outline is soft like snow and not cut out
      for (let i = 1; i < n; i++) {
        const j = s.seed + i * 3.7, deep = low[i][1] - up[i][1]
        // grains never larger than the snow is deep, or a thin layer looks like a string of beads
        if (deep < 2.6) continue
        const r = Math.min(1.8 + hash(j) * 2.6, deep * 0.34), x = up[i][0] + (hash(j + 1) - 0.5) * 6
        tctx.globalAlpha = alpha * (0.35 + hash(j + 2) * 0.4) * Math.min(1, deep / 8)
        tctx.drawImage(mid, x - r * 1.5, up[i][1] - r * 0.95, r * 3, r * 3)
        if (hash(j + 3) > 0.55) { const q = r * 0.75; tctx.globalAlpha = alpha * 0.4; tctx.drawImage(mid, x - q * 1.5, low[i][1] - q * 2, q * 3, q * 3) }
      }
      tctx.globalAlpha = 1
    }

    const loop = (t: number) => {
      const dt = Math.min(0.05, (t - last) / 1000); last = t
      // nothing to draw for while a game is in front or the window is hidden
      if (app.running.length || document.hidden) return
      if (t - scanT > 500) { scanT = t; if (fit(cv, SW)) drawT = 0; if (fit(top, SW)) drawT = 0; fit(air, SW); if (sticky) scan(t) }
      let moving = false
      for (const s of surfs) if (!s.gone) {
        const p = where(s.el)
        if (!s.el.isConnected || Math.abs(p.x - s.x) > 1.5 || Math.abs(p.y - s.y) > 1.5 || Math.abs(p.w - s.w) > 2 || s.el.closest('[inert], .away')) shed(s, t)
      }
      // what was wiped away comes back, slowly
      for (const s of surfs) for (let i = 0; i < s.k.length; i++) s.k[i] += (1 - s.k[i]) * dt / 16
      if (t - touched < 250) moving = true
      if (surfs.some(s => s.gone)) { moving = true; surfs = surfs.filter(s => !s.gone || t - s.gone < MELT) }

      ctx.clearRect(0, 0, SW, SH)
      if (lx < -999) { lx = mx; ly = my }
      const cap = (v: number) => Math.max(-1500, Math.min(1500, v)), m8 = Math.min(1, dt * 18)
      mvx += (cap((mx - lx) / (dt || 0.016)) - mvx) * m8; mvy += (cap((my - ly) / (dt || 0.016)) - mvy) * m8
      // a pointer nobody has moved for a while (playing with the controller) no longer parts the snow
      const calm = Math.max(0, Math.min(1, 1 - (t - movedT - 2500) / 1500))
      const gust = Math.sin(t / 9000) * 14 + Math.sin(t / 3700) * 6
      for (const p of ps) {
        const l = LAYERS[p.d]
        blow(p, p.x + Math.sin(t / 1000 * p.w + p.ph) * l.sway, p.y, 0.6 + p.d * 0.3, dt, calm)
        p.vx *= 1 - Math.min(1, dt * 1.7); p.vy *= 1 - Math.min(1, dt * 1.7)
        const before = p.y
        p.y = Math.max(-40, p.y + (p.v + p.vy) * dt); p.x += (gust * (0.4 + p.d * 0.5) + p.vx) * dt
        p.in = Math.min(1, p.in + dt * 1.5)
        const x = p.x + Math.sin(t / 1000 * p.w + p.ph) * l.sway, y = p.y
        // the middle flakes land on what stands in their way
        if (p.d === 1 && surfs.some(s => !s.gone && before < s.y && p.y >= s.y && x > s.x + 8 && x < s.x + s.w - 8)) { p.y = -20; p.x = Math.random() * SW; p.vx = p.vy = 0; continue }
        if (p.y > SH + 30) { p.y = -30; p.x = Math.random() * SW; p.vx = p.vy = 0 }
        if (p.x < -40) p.x += SW + 80; else if (p.x > SW + 40) p.x -= SW + 80
        ctx.globalAlpha = p.a * p.in
        ctx.drawImage(l.img, x - p.r * 1.5, y - p.r * 1.5, p.r * 3, p.r * 3)
      }
      ctx.globalAlpha = 1

      if (!sticky) { lx = mx; ly = my; return }
      // what was knocked off drifts down like every other flake, and lands like them too
      if (dust.length || airy) {
        actx.clearRect(0, 0, SW, SH); airy = dust.length > 0
        for (const d of dust) {
          const age = (t - d.born) / 1000, before = d.y
          blow(d, d.x, d.y, 0.8 * Math.max(0, Math.min(1, age * 1.6 - 0.3)), dt, calm)
          d.vy += (d.v - d.vy) * Math.min(1, dt * 1.6); d.vx += (gust * 0.9 - d.vx) * Math.min(1, dt * 1.5)
          d.x += (d.vx + Math.cos(age * 1.3 + d.ph) * 13 * Math.min(1, age)) * dt; d.y += d.vy * dt
          if (d.from) for (const s of surfs) if (s !== d.from && !s.gone && before < s.y && d.y >= s.y && d.x > s.x + 8 && d.x < s.x + s.w - 8) {
            const i = Math.round((d.x - s.x) / COL)
            for (let j = Math.max(0, i - 2); j <= Math.min(s.k.length - 1, i + 2); j++) s.k[j] = Math.min(1.8, s.k[j] + 0.05)
            d.y = SH + 99; break
          }
          actx.globalAlpha = 0.85 * (d.life < Infinity ? Math.max(0, 1 - (t - d.born) / d.life) : 1)
          actx.drawImage(mid, d.x - d.r * 1.5, d.y - d.r * 1.5, d.r * 3, d.r * 3)
        }
        actx.globalAlpha = 1
        dust = dust.filter(d => t - d.born < d.life && d.y < SH + 10)
      }

      lx = mx; ly = my

      // the blanket changes slowly: redrawn a few times a second, every frame only while it is being touched
      if (!moving && t - drawT < 160 && !wiped) return
      drawT = t; wiped = moving
      tctx.clearRect(0, 0, SW, SH)
      for (const s of surfs) blanket(s, t)
    }
    fit(cv, SW)
    const stop = slowly(loop)
    return () => { stop(); letGo() }
  }

  // ---------------------------------------------------------------- the other moods
  function motes(m: string) {
    const ctx = cv.getContext('2d')!
    const n = { motes: 70, petals: 46, leaves: 42, fireflies: 34, stars: 110, embers: 56 }[m] ?? 70
    const ps: P[] = Array.from({ length: n }, () => ({ x: Math.random() * W, y: Math.random() * H, vx: 0, vy: 0, r: Math.random(), a: Math.random(), ph: Math.random() * 6.28, rot: Math.random() * 6.28 }))
    let mx = -999, my = -999, mvx = 0, mvy = 0, last = 0, left = 0
    const onMove = (e: PointerEvent) => {
      const b = cv.getBoundingClientRect(), x = ((e.clientX - b.left) / b.width) * W, y = ((e.clientY - b.top) / b.height) * H
      if (mx > -900) { mvx = Math.max(-24, Math.min(24, x - mx)); mvy = Math.max(-24, Math.min(24, y - my)) }
      mx = x; my = y
    }
    window.addEventListener('pointermove', onMove)
    const accent = () => getComputedStyle(cv).getPropertyValue('--ac').trim() || '#8aa4ff'
    let ac = accent(); let frame = 0

    const loop = (t: number) => {
      const dt = last ? t - last : 17; last = t
      if (app.running.length || document.hidden) return
      if (++frame % 120 === 0) { ac = accent(); fit(cv, W) }
      ctx.clearRect(0, 0, W, H)
      // the same speed on every screen: moved in sixtieths of a second, however often it is drawn
      let n: number; [n, left] = steps(dt, left)
      while (n-- > 0) { mvx *= 0.9; mvy *= 0.9; for (const p of ps) move(p, t) }
      for (const p of ps) paint(p, t)
    }
    const move = (p: P, t: number) => {
        // push away from the pointer
        const dx = p.x - mx, dy = p.y - my, d = Math.hypot(dx, dy)
        if (d < 70) { const f = 1 - d / 70; p.vx += mvx * 0.2 * f + (dx / (d + 1)) * 0.5 * f; p.vy += mvy * 0.2 * f + (dy / (d + 1)) * 0.5 * f }
        const wind = Math.sin(t / 5000) * 0.12 + Math.sin(t / 1700 + p.ph) * 0.1
        if (m === 'petals') { p.vx += (wind + 0.25 - p.vx) * 0.02; p.vy += (0.25 + p.r * 0.3 - p.vy) * 0.02; p.rot += 0.02 }
        else if (m === 'leaves') { p.vx += (wind * 2 + Math.sin(t / 900 + p.ph) * 0.5 - p.vx) * 0.03; p.vy += (0.35 + p.r * 0.4 - p.vy) * 0.03; p.rot += 0.03 }
        else if (m === 'embers') { p.vx += (wind - p.vx) * 0.02; p.vy += (-0.35 - p.r * 0.4 - p.vy) * 0.03 }
        else if (m === 'fireflies') { p.vx += (Math.sin(t / 1300 + p.ph) * 0.35 - p.vx) * 0.04; p.vy += (Math.cos(t / 1700 + p.ph) * 0.3 - p.vy) * 0.04 }
        else if (m === 'motes') { p.vx += (wind * 0.6 - p.vx) * 0.02; p.vy += (-0.05 - p.r * 0.1 - p.vy) * 0.02 }
        else { p.vx *= 0.9; p.vy *= 0.9 }
        p.x += p.vx; p.y += p.vy
        if (p.x < -10) p.x += W + 20; if (p.x > W + 10) p.x -= W + 20
        if (p.y > H + 10) { p.y = -8; p.x = Math.random() * W } if (p.y < -12) { p.y = H + 8; p.x = Math.random() * W }
    }
    const paint = (p: P, t: number) => {
        if (m === 'petals' || m === 'leaves') { ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot); ctx.fillStyle = m === 'petals' ? `rgba(255,${190 + p.a * 30 | 0},${215 + p.a * 20 | 0},.85)` : `hsla(${12 + p.a * 36},85%,${44 + p.r * 14}%,.9)`; ctx.beginPath(); ctx.ellipse(0, 0, 3 + p.r * 3.5, 1.6 + p.r * 1.6, 0, 0, 7); ctx.fill(); ctx.restore() }
        else if (m === 'fireflies') { const a = 0.25 + 0.75 * Math.abs(Math.sin(t / 700 + p.ph)); ctx.fillStyle = `rgba(255,240,150,${a * 0.2})`; ctx.beginPath(); ctx.arc(p.x, p.y, 8, 0, 7); ctx.fill(); ctx.fillStyle = `rgba(255,248,190,${a})`; ctx.beginPath(); ctx.arc(p.x, p.y, 1.8, 0, 7); ctx.fill() }
        else if (m === 'stars') { const a = 0.2 + 0.8 * Math.abs(Math.sin(t / 1500 + p.ph)); ctx.fillStyle = `rgba(255,255,255,${a * 0.8})`; ctx.fillRect(p.x, p.y, 1 + p.r * 1.4, 1 + p.r * 1.4) }
        else if (m === 'embers') { ctx.fillStyle = `rgba(255,${130 + p.a * 80 | 0},60,${0.3 + p.a * 0.6})`; ctx.beginPath(); ctx.arc(p.x, p.y, 0.8 + p.r * 1.8, 0, 7); ctx.fill() }
        else { ctx.fillStyle = ac; ctx.globalAlpha = 0.1 + p.a * 0.3; ctx.beginPath(); ctx.arc(p.x, p.y, 1 + p.r * 2.4, 0, 7); ctx.fill(); ctx.globalAlpha = 1 }
    }
    const stop = slowly(t => { if (!resting) loop(t) })
    return () => { stop(); window.removeEventListener('pointermove', onMove) }
  }
</script>

<canvas aria-hidden="true" class:off={mode === 'off'} bind:this={cv}></canvas>
<canvas aria-hidden="true" class="top" class:off={mode !== 'snow'} bind:this={top}></canvas>
<canvas aria-hidden="true" class="top" class:off={mode !== 'snow'} bind:this={air}></canvas>

<style>
  canvas { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; z-index: 2; }
  canvas.top { z-index: 59; }
  /* three full-screen layers cost the graphics card something even when they are empty */
  canvas.off { display: none; }
</style>
