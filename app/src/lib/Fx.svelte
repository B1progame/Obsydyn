<script lang="ts">
  // Ambient particles that follow the theme. They react to the mouse pointer.
  let { mode, settle = false }: { mode: string; settle?: boolean } = $props()
  let cv: HTMLCanvasElement
  let top: HTMLCanvasElement
  type P = { x: number; y: number; vx: number; vy: number; r: number; a: number; ph: number; rot: number }
  const W = 960, H = 540

  $effect(() => {
    const m = mode
    const ctx = cv.getContext('2d')!
    const tctx = top.getContext('2d')!
    ctx.clearRect(0, 0, W, H); tctx.clearRect(0, 0, W, H)
    if (m === 'off') return
    // snow that lands on the top edge of glass bars, tiles and cards, and stays until the surface moves
    const sticky = m === 'snow' && settle
    type Surf = { el: Element; x0: number; l: number; r: number; t: number; flakes: { x: number; y: number; s: number; born: number }[] }
    let surfs: Surf[] = []
    const SEL = '.tile, .card, .glass, .btn, .chipf, .lk, .st, .tab-capsule'
    const scan = () => {
      const b = cv.getBoundingClientRect(); if (!b.width) return
      const kx = W / b.width, ky = H / b.height, next: Surf[] = []
      for (const el of document.querySelectorAll(SEL)) {
        const r = el.getBoundingClientRect()
        if (r.width < 40 || r.height < 20 || r.bottom < b.top || r.top > b.bottom) continue
        if (getComputedStyle(el).visibility === 'hidden' || el.closest('[inert], .away, [data-nosnow]')) continue
        // no snow on a surface that something else covers (a bar, a panel over it)
        const over = document.elementFromPoint(r.left + r.width / 2, r.top + 3)
        if (over && !el.contains(over) && !over.contains(el)) continue
        const l = (r.left - b.left) * kx, rr = (r.right - b.left) * kx, t = (r.top - b.top) * ky
        if (t < 2) continue
        const old = surfs.find(s => s.el === el)
        // compare with the raw edge: l below has the end margin added
        const moved = !old || Math.abs(old.t - t) > 1.5 || Math.abs(old.x0 - l) > 1.5
        const m = Math.min(9, (rr - l) * 0.18)
        next.push({ el, x0: l, l: l + m, r: rr - m, t, flakes: moved ? [] : old!.flakes })
      }
      surfs = next
    }
    let scanT = 0, lastT = performance.now()
    const n = { motes: 70, snow: 150, petals: 46, leaves: 42, fireflies: 34, stars: 110, embers: 56 }[m] ?? 70
    const ps: P[] = Array.from({ length: n }, () => ({ x: Math.random() * W, y: Math.random() * H, vx: 0, vy: 0, r: Math.random(), a: Math.random(), ph: Math.random() * 6.28, rot: Math.random() * 6.28 }))
    let mx = -999, my = -999, mvx = 0, mvy = 0, raf = 0
    const onMove = (e: PointerEvent) => {
      const b = cv.getBoundingClientRect(), x = ((e.clientX - b.left) / b.width) * W, y = ((e.clientY - b.top) / b.height) * H
      if (mx > -900) { mvx = Math.max(-24, Math.min(24, x - mx)); mvy = Math.max(-24, Math.min(24, y - my)) }
      mx = x; my = y
    }
    window.addEventListener('pointermove', onMove)
    const accent = () => getComputedStyle(cv).getPropertyValue('--ac').trim() || '#8aa4ff'
    let ac = accent(); let frame = 0

    const loop = (t: number) => {
      raf = requestAnimationFrame(loop)
      if (++frame % 120 === 0) ac = accent()
      ctx.clearRect(0, 0, W, H)
      mvx *= 0.9; mvy *= 0.9
      if (sticky && t - scanT > 350) { scanT = t; scan() }
      // most flakes that would land fall behind the glass and are never drawn crossing an edge, so
      // surfaces also gather snow at a steady rate of their own, a little more on wide ones
      if (sticky) {
        const dt = Math.min(0.1, (t - lastT) / 1000)
        for (const s of surfs) {
          const w = s.r - s.l
          if (s.flakes.length < w * 1.4 && Math.random() < w * 0.014 * dt) s.flakes.push({ x: Math.random() * w, y: 0, s: 0.7 + Math.random() * 0.9, born: t })
        }
      }
      lastT = t
      for (const p of ps) {
        const py = p.y
        // push away from the pointer
        const dx = p.x - mx, dy = p.y - my, d = Math.hypot(dx, dy)
        if (d < 70) { const f = 1 - d / 70; p.vx += mvx * 0.2 * f + (dx / (d + 1)) * 0.5 * f; p.vy += mvy * 0.2 * f + (dy / (d + 1)) * 0.5 * f }
        const wind = Math.sin(t / 5000) * 0.12 + Math.sin(t / 1700 + p.ph) * 0.1
        if (m === 'snow') { p.vx += (wind - p.vx) * 0.03; p.vy += (0.3 + p.r * 0.5 - p.vy) * 0.03 }
        else if (m === 'petals') { p.vx += (wind + 0.25 - p.vx) * 0.02; p.vy += (0.25 + p.r * 0.3 - p.vy) * 0.02; p.rot += 0.02 }
        else if (m === 'leaves') { p.vx += (wind * 2 + Math.sin(t / 900 + p.ph) * 0.5 - p.vx) * 0.03; p.vy += (0.35 + p.r * 0.4 - p.vy) * 0.03; p.rot += 0.03 }
        else if (m === 'embers') { p.vx += (wind - p.vx) * 0.02; p.vy += (-0.35 - p.r * 0.4 - p.vy) * 0.03 }
        else if (m === 'fireflies') { p.vx += (Math.sin(t / 1300 + p.ph) * 0.35 - p.vx) * 0.04; p.vy += (Math.cos(t / 1700 + p.ph) * 0.3 - p.vy) * 0.04 }
        else if (m === 'motes') { p.vx += (wind * 0.6 - p.vx) * 0.02; p.vy += (-0.05 - p.r * 0.1 - p.vy) * 0.02 }
        else { p.vx *= 0.9; p.vy *= 0.9 }
        p.x += p.vx; p.y += p.vy
        if (sticky && p.vy > 0) for (const s of surfs) {
          if (py < s.t && p.y >= s.t && p.x > s.l && p.x < s.r && s.flakes.length < (s.r - s.l) * 1.4) {
            s.flakes.push({ x: p.x - s.l, y: Math.random() * 1.6, s: 0.7 + p.r * 0.9, born: t })
            p.y = -8; p.x = Math.random() * W; break
          }
        }
        if (p.x < -10) p.x += W + 20; if (p.x > W + 10) p.x -= W + 20
        if (p.y > H + 10) { p.y = -8; p.x = Math.random() * W } if (p.y < -12) { p.y = H + 8; p.x = Math.random() * W }
        if (m === 'snow') { const s = 0.6 + p.r * 1.8; ctx.fillStyle = `rgba(255,255,255,${0.1 + p.a * 0.12})`; ctx.beginPath(); ctx.arc(p.x, p.y, s * 2, 0, 7); ctx.fill(); ctx.fillStyle = `rgba(255,255,255,${0.5 + p.a * 0.5})`; ctx.beginPath(); ctx.arc(p.x, p.y, s, 0, 7); ctx.fill() }
        else if (m === 'petals' || m === 'leaves') { ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot); ctx.fillStyle = m === 'petals' ? `rgba(255,${190 + p.a * 30 | 0},${215 + p.a * 20 | 0},.85)` : `hsla(${12 + p.a * 36},85%,${44 + p.r * 14}%,.9)`; ctx.beginPath(); ctx.ellipse(0, 0, 3 + p.r * 3.5, 1.6 + p.r * 1.6, 0, 0, 7); ctx.fill(); ctx.restore() }
        else if (m === 'fireflies') { const a = 0.25 + 0.75 * Math.abs(Math.sin(t / 700 + p.ph)); ctx.fillStyle = `rgba(255,240,150,${a * 0.2})`; ctx.beginPath(); ctx.arc(p.x, p.y, 8, 0, 7); ctx.fill(); ctx.fillStyle = `rgba(255,248,190,${a})`; ctx.beginPath(); ctx.arc(p.x, p.y, 1.8, 0, 7); ctx.fill() }
        else if (m === 'stars') { const a = 0.2 + 0.8 * Math.abs(Math.sin(t / 1500 + p.ph)); ctx.fillStyle = `rgba(255,255,255,${a * 0.8})`; ctx.fillRect(p.x, p.y, 1 + p.r * 1.4, 1 + p.r * 1.4) }
        else if (m === 'embers') { ctx.fillStyle = `rgba(255,${130 + p.a * 80 | 0},60,${0.3 + p.a * 0.6})`; ctx.beginPath(); ctx.arc(p.x, p.y, 0.8 + p.r * 1.8, 0, 7); ctx.fill() }
        else { ctx.fillStyle = ac; ctx.globalAlpha = 0.1 + p.a * 0.3; ctx.beginPath(); ctx.arc(p.x, p.y, 1 + p.r * 2.4, 0, 7); ctx.fill(); ctx.globalAlpha = 1 }
      }
    }
    // settled snow: the flakes on a surface pile up into a soft layer along its top edge,
    // higher where more landed, melting away after a minute
    const drawTop = (t: number) => {
      tctx.clearRect(0, 0, W, H)
      if (!sticky) return
      for (const s of surfs) {
        s.flakes = s.flakes.filter(f => t - f.born < 60000)
        if (!s.flakes.length) continue
        const w = s.r - s.l, n = Math.max(2, Math.ceil(w / 3))
        const h = new Array(n + 1).fill(0)
        for (const f of s.flakes) {
          const life = Math.min(1, (t - f.born) / 400) * Math.min(1, (60000 - (t - f.born)) / 6000)
          const k = Math.round((f.x / w) * n)
          for (let d = -2; d <= 2; d++) if (h[k + d] !== undefined) h[k + d] += (1.1 - Math.abs(d) * 0.3) * life * f.s
        }
        // smooth it into drifts; the ends taper off like real snow on a ledge
        for (let pass = 0; pass < 3; pass++) for (let k = 1; k < n; k++) h[k] = (h[k - 1] + h[k] * 2 + h[k + 1]) / 4
        for (let k = 0; k <= n; k++) h[k] = Math.min(3.2, Math.sqrt(h[k]) * 0.9) * Math.min(1, k / 4, (n - k) / 4)
        const base = s.t + 2.6, X = (k: number) => s.l + (k / n) * w
        tctx.beginPath(); tctx.moveTo(X(0), base)
        for (let k = 0; k < n; k++) tctx.quadraticCurveTo(X(k), base - h[k], (X(k) + X(k + 1)) / 2, base - (h[k] + h[k + 1]) / 2)
        tctx.lineTo(X(n), base); tctx.closePath()
        const g = tctx.createLinearGradient(0, base - 3.2, 0, base)
        g.addColorStop(0, 'rgba(255,255,255,0.95)'); g.addColorStop(1, 'rgba(222,234,248,0.85)')
        tctx.shadowColor = 'rgba(0,10,30,0.25)'; tctx.shadowBlur = 2; tctx.shadowOffsetY = 0.6
        tctx.fillStyle = g; tctx.fill()
        tctx.shadowColor = 'transparent'
        // a few loose flakes on top
        for (const f of s.flakes.slice(-6)) {
          const k = Math.round((f.x / w) * n), a = Math.min(1, (t - f.born) / 400)
          tctx.fillStyle = 'rgba(255,255,255,' + (0.9 * a) + ')'
          tctx.beginPath(); tctx.arc(s.l + f.x, base - (h[k] ?? 0) - f.s * 0.2, f.s * 0.7, 0, 7); tctx.fill()
        }
      }
    }
    const loop2 = (t: number) => { drawTop(t); raf2 = requestAnimationFrame(loop2) }
    let raf2 = requestAnimationFrame(loop2)
    raf = requestAnimationFrame(loop)
    return () => { cancelAnimationFrame(raf2); cancelAnimationFrame(raf); window.removeEventListener('pointermove', onMove) }
  })
</script>

<canvas bind:this={cv} width={W} height={H}></canvas>
<canvas class="top" bind:this={top} width={W} height={H}></canvas>

<style>
  canvas { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; z-index: 2; }
  canvas.top { z-index: 59; }
</style>
