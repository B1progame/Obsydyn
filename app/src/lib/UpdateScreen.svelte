<script lang="ts">
  // The update, without an installer window. On the way out, light streams in toward the logo while a
  // ring fills with the download; installing, the ring turns. Coming back, the ring closes with a soft
  // flash and the new version says what it brings.
  import { app, gs } from './state.svelte'
  import { api } from './api'
  let { mode, ondone }: { mode: 'out' | 'back'; ondone?: () => void } = $props()
  let pct = $state(app.updFile ? 1 : 0)
  let shown = $state(0)
  let ver = $state('')
  let leaving = $state(false)
  // a big download without a number: say that it goes on
  let long = $state(false)
  $effect(() => { if (mode !== 'out' || pct < 1) return; const t = setTimeout(() => (long = true), 30000); return () => clearTimeout(t) })
  let cv: HTMLCanvasElement
  const heads: string[] = (() => { try { return JSON.parse(gs('upd_notes', '[]')) } catch { return [] } })()

  $effect(() => {
    if (mode !== 'out') return
    let un = () => {}
    api.onUpdProgress(p => (pct = p)).then(u => (un = u))
    return () => un()
  })
  $effect(() => {
    if (mode !== 'back') return
    api.appVersion().then(v => (ver = v)).catch(() => {})
    const a = setTimeout(() => (leaving = true), heads.length > 5 ? 6800 : heads.length ? 4200 : 2800)
    const b = setTimeout(() => ondone?.(), heads.length > 5 ? 7600 : heads.length ? 5000 : 3600)
    return () => { clearTimeout(a); clearTimeout(b) }
  })

  // the number counts smoothly toward the real progress
  $effect(() => {
    let raf = 0
    const step = () => { shown += ((mode === 'back' ? 1 : pct) - shown) * 0.08; raf = requestAnimationFrame(step) }
    raf = requestAnimationFrame(step)
    return () => cancelAnimationFrame(raf)
  })

  // streaming light: particles fall in toward the centre, faster as the download goes on
  $effect(() => {
    const ctx = cv.getContext('2d')!
    const W = 1920, H = 1080, cx = W / 2, cy = H / 2 - 40
    const ac = getComputedStyle(cv).getPropertyValue('--ac').trim() || '#8b7bff'
    type P = { a: number; d: number; s: number; w: number }
    const ps: P[] = Array.from({ length: 260 }, () => ({ a: Math.random() * Math.PI * 2, d: 200 + Math.random() * 900, s: 0.4 + Math.random(), w: Math.random() }))
    let raf = 0, last = performance.now()
    const loop = (t: number) => {
      raf = requestAnimationFrame(loop)
      const dt = Math.min(0.05, (t - last) / 1000); last = t
      ctx.clearRect(0, 0, W, H)
      const speed = mode === 'back' ? 0.15 : 0.35 + Math.min(1, pct) * 1.6
      ctx.globalCompositeOperation = 'lighter'
      for (const p of ps) {
        p.d -= (40 + p.s * 120) * speed * dt * (1 + 300 / p.d)
        p.a += 0.08 * dt * (1 + 200 / p.d)
        if (p.d < 120) { p.d = 700 + Math.random() * 500; p.a = Math.random() * Math.PI * 2 }
        const x = cx + Math.cos(p.a) * p.d, y = cy + Math.sin(p.a) * p.d * 0.92
        const tail = 10 + p.s * 26 * speed
        const tx = cx + Math.cos(p.a - 0.02) * (p.d + tail), ty = cy + Math.sin(p.a - 0.02) * (p.d + tail) * 0.92
        const fade = Math.min(1, (p.d - 120) / 140) * Math.min(1, (1300 - p.d) / 300)
        ctx.strokeStyle = p.w > 0.7 ? `rgba(255,255,255,${0.5 * fade})` : ac
        ctx.globalAlpha = p.w > 0.7 ? 1 : 0.55 * fade
        ctx.lineWidth = 1 + p.s * 1.2
        ctx.beginPath(); ctx.moveTo(tx, ty); ctx.lineTo(x, y); ctx.stroke()
      }
      ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over'
    }
    raf = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(raf)
  })

  const installing = $derived(mode === 'out' && pct >= 1)
  const text = $derived(mode === 'back' ? 'Obsydyn is up to date' : installing ? 'Installing' : 'Updating Obsydyn')
  const sub = $derived(mode === 'back' ? (ver ? 'Version ' + ver : '') : installing ? long ? 'Still working. On a slow connection this can take several minutes.' : 'Obsydyn is back in a moment. Your games and settings stay.' : app.updRel ? 'Version ' + app.updRel.version : '')
  const R = 128, C = 2 * Math.PI * R
</script>

<div class="us" class:leaving class:back={mode === 'back'} data-ov>
  <canvas bind:this={cv} width="1920" height="1080"></canvas>
  <div class="glow"></div>
  <div class="mid">
    <div class="orb" class:spin={installing}>
      <svg viewBox="0 0 300 300" width="300" height="300">
        <defs><linearGradient id="ug" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff" /><stop offset="1" stop-color="var(--ac)" /></linearGradient></defs>
        <circle cx="150" cy="150" r={R} class="track" />
        <circle cx="150" cy="150" r={R} class="fill" stroke-dasharray={C} stroke-dashoffset={installing ? C * 0.72 : C * (1 - Math.min(1, shown))} />
      </svg>
      <img class="logo" src="/icon.png" alt="" draggable="false" />
      {#if mode === 'back'}<span class="flash"></span>{/if}
    </div>
    <div class="h1">{text}</div>
    <div class="sub">{sub}</div>
    {#if mode === 'out' && !installing}<div class="pct">{Math.round(Math.min(1, shown) * 100)}%</div>{/if}
    {#if mode === 'back' && heads.length}
      <div class="new">{#each heads as h, i}<span style:animation-delay="{0.9 + i * 0.12}s">{h}</span>{/each}</div>
    {/if}
  </div>
</div>

<style>
  .us { position: absolute; inset: 0; z-index: 200; background: radial-gradient(ellipse at 50% 46%, #0d0f1d, #04050a 70%); display: grid; place-items: center; animation: in 0.7s var(--ease); transition: opacity 0.8s ease; overflow: hidden; }
  .us.leaving { opacity: 0; }
  @keyframes in { from { opacity: 0; } }
  canvas { position: absolute; inset: 0; width: 100%; height: 100%; }
  .glow { position: absolute; width: 900px; height: 900px; border-radius: 50%; top: calc(50% - 490px); left: calc(50% - 450px); background: radial-gradient(circle, color-mix(in srgb, var(--ac) 34%, transparent), transparent 62%); animation: breathe 4.5s ease-in-out infinite; }
  @keyframes breathe { 50% { transform: scale(1.1); opacity: 0.75; } }
  .mid { position: relative; display: flex; flex-direction: column; align-items: center; gap: 14px; }
  .orb { position: relative; width: 300px; height: 300px; display: grid; place-items: center; margin-bottom: 14px; }
  .orb svg { position: absolute; inset: 0; transform: rotate(-90deg); }
  .orb.spin svg { animation: turn 1.4s linear infinite; }
  @keyframes turn { to { transform: rotate(270deg); } }
  .track { fill: none; stroke: rgba(255, 255, 255, 0.08); stroke-width: 6; }
  .fill { fill: none; stroke: url(#ug); stroke-width: 6; stroke-linecap: round; filter: drop-shadow(0 0 10px var(--ac)); transition: stroke-dashoffset 0.25s linear; }
  .logo { width: 168px; height: 168px; border-radius: 44px; box-shadow: 0 30px 80px rgba(0, 0, 0, 0.6), 0 0 60px color-mix(in srgb, var(--ac) 30%, transparent); animation: float 4s ease-in-out infinite; }
  @keyframes float { 50% { transform: translateY(-6px) scale(1.015); } }
  .flash { position: absolute; inset: 40px; border-radius: 50%; background: radial-gradient(circle, rgba(255, 255, 255, 0.9), transparent 65%); animation: flash 1.2s ease-out forwards; pointer-events: none; }
  @keyframes flash { from { opacity: 0.9; transform: scale(0.6); } to { opacity: 0; transform: scale(2.2); } }
  .h1 { font-size: 3rem; }
  .sub { font-size: 1.375rem; color: var(--dim); min-height: 1.6em; }
  .pct { font-size: 1.125rem; font-weight: 700; letter-spacing: 0.08em; color: var(--faint); font-variant-numeric: tabular-nums; }
  .new { display: flex; flex-wrap: wrap; justify-content: center; gap: 10px; max-width: 900px; margin-top: 16px; }
  .new span { padding: 10px 20px; border-radius: 22px; font-size: 1.0625rem; font-weight: 650; background: rgba(255, 255, 255, 0.08); border: 1px solid var(--line); opacity: 0; animation: pop 0.5s var(--ease) forwards; }
  @keyframes pop { from { opacity: 0; transform: translateY(10px); } to { opacity: 1; transform: none; } }
</style>
