<script lang="ts">
  import HintText from './HintText.svelte'
  // Draw your own picture. With a controller: the left stick or D-pad moves the brush, A paints, X undoes,
  // Y changes the colour, LB and RB change the size, Start keeps it, B leaves. With a mouse or a finger: just draw.
  // The picture is small, stays on this PC and is stored with the profile like a photo.
  import { onMount } from 'svelte'
  import Icon from './Icon.svelte'
  import { app } from './state.svelte'
  import { tr } from './lang.svelte'
  import { getPads } from './padsrc.svelte'
  let { onpick, oncancel }: { onpick: (v: string) => void; oncancel: () => void } = $props()

  const N = 256
  const BG = '#10131d'
  const COLORS = ['#f4f6ff', '#7aa2ff', '#b69cff', '#ff8fb1', '#ffb454', '#f5d36b', '#5eead4', '#b6f06a', '#ff6b6b', '#1c2236']
  const SIZES = [8, 18, 34]
  let canvas: HTMLCanvasElement | undefined = $state()
  let ci = $state(0)
  let si = $state(1)
  let mirror = $state(true)
  let cx = $state(N / 2), cy = $state(N / 2)
  let down = false
  let last: [number, number] | null = null
  const undo: ImageData[] = []
  let canUndo = $state(false)
  let usedPad = $state(false)

  const ctx = () => canvas!.getContext('2d', { willReadFrequently: true })!
  onMount(() => {
    const c = ctx(); c.fillStyle = BG; c.fillRect(0, 0, N, N)
    // the controller drives this screen, not the menus behind it
    app.padTest = true
    let raf = requestAnimationFrame(loop), prev = performance.now()
    const was = [false, false, false, false, false, false, false]
    function loop(t: number) {
      raf = requestAnimationFrame(loop)
      const dt = Math.min(0.05, (t - prev) / 1000); prev = t
      const p = getPads()[0]
      if (!p) return
      const ax = Math.abs(p.axes[0] ?? 0) > 0.18 ? p.axes[0] : 0, ay = Math.abs(p.axes[1] ?? 0) > 0.18 ? p.axes[1] : 0
      const dx = ax + ((p.buttons[15]?.pressed ? 1 : 0) - (p.buttons[14]?.pressed ? 1 : 0)), dy = ay + ((p.buttons[13]?.pressed ? 1 : 0) - (p.buttons[12]?.pressed ? 1 : 0))
      if (dx || dy) { usedPad = true; move(Math.max(0, Math.min(N, cx + dx * 120 * dt)), Math.max(0, Math.min(N, cy + dy * 120 * dt))) }
      const b = (i: number) => !!p.buttons[i]?.pressed
      const hit = (k: number, i: number) => { const on = b(i); const fire = on && !was[k]; was[k] = on; return fire }
      const a = b(0)
      if (a && !down) { begin(); down = true; last = null; usedPad = true; stamp(cx, cy) }
      else if (!a && down) { down = false; last = null }
      if (hit(1, 2)) back()
      if (hit(2, 3)) ci = (ci + 1) % COLORS.length
      if (hit(3, 4)) si = Math.max(0, si - 1)
      if (hit(4, 5)) si = Math.min(SIZES.length - 1, si + 1)
      if (hit(5, 9)) keep()
      if (hit(6, 1)) oncancel()
    }
    return () => { cancelAnimationFrame(raf); app.padTest = false }
  })

  function begin() {
    const c = ctx()
    undo.push(c.getImageData(0, 0, N, N)); if (undo.length > 24) undo.shift()
    canUndo = true
  }
  function back() {
    const s = undo.pop()
    if (s) ctx().putImageData(s, 0, 0)
    canUndo = undo.length > 0
  }
  function dot(x: number, y: number) {
    const c = ctx(); c.fillStyle = COLORS[ci]; c.beginPath(); c.arc(x, y, SIZES[si] / 2, 0, Math.PI * 2); c.fill()
  }
  function stamp(x: number, y: number) { dot(x, y); if (mirror) dot(N - x, y) }
  function line(x0: number, y0: number, x1: number, y1: number) {
    const d = Math.hypot(x1 - x0, y1 - y0), n = Math.max(1, Math.ceil(d / 2))
    for (let i = 1; i <= n; i++) stamp(x0 + ((x1 - x0) * i) / n, y0 + ((y1 - y0) * i) / n)
  }
  function move(x: number, y: number) {
    if (down && last) line(last[0], last[1], x, y)
    cx = x; cy = y
    if (down) last = [x, y]
  }
  const at = (e: PointerEvent): [number, number] => { const r = canvas!.getBoundingClientRect(); return [((e.clientX - r.left) / r.width) * N, ((e.clientY - r.top) / r.height) * N] }
  function pdown(e: PointerEvent) {
    canvas!.setPointerCapture(e.pointerId)
    const [x, y] = at(e); begin(); down = true; last = null; cx = x; cy = y; stamp(x, y); last = [x, y]
  }
  function pmove(e: PointerEvent) { if (down) { const [x, y] = at(e); move(x, y) } }
  function pup() { down = false; last = null }
  function clear() { begin(); const c = ctx(); c.fillStyle = BG; c.fillRect(0, 0, N, N) }
  function keep() { onpick(canvas!.toDataURL('image/jpeg', 0.9)) }
</script>

<div class="ad lg-scrim">
  <div class="panel lg" data-ov role="dialog" aria-modal="true" aria-label={tr('Draw your picture')}>
    <header class="lg-rise" style:--i="0">
      <span class="lg-orb"><Icon name="pen" size={30} sw={1.5} /></span>
      <div class="ttl">
        <div class="lg-title">Draw your picture</div>
        <div class="lg-sub">Draw with the mouse, a finger or the controller. It stays on this PC.</div>
      </div>
    </header>
    <div class="work lg-rise" style:--i="1">
      <div class="stage">
        <canvas bind:this={canvas} width={N} height={N} onpointerdown={pdown} onpointermove={pmove} onpointerup={pup} onpointercancel={pup}></canvas>
        {#if usedPad}<i class="cur" style:left="{(cx / N) * 100}%" style:top="{(cy / N) * 100}%" style:width="{(SIZES[si] / N) * 100}%" style:height="{(SIZES[si] / N) * 100}%" style:border-color={COLORS[ci]}></i>{/if}
      </div>
      <div class="tools">
        <div class="cols" role="group" aria-label={tr('Colour')}>{#each COLORS as c, i}<button class="dotc" class:on={i === ci} data-f data-default={i === 1 ? '' : undefined} style:background={c} aria-label={tr('Colour') + ' ' + (i + 1)} onclick={() => (ci = i)}></button>{/each}</div>
        <div class="sizes" role="group" aria-label={tr('Brush size')}>{#each SIZES as s, i}<button class="sz lg-pill sm" class:pri={i === si} data-f aria-label={tr('Brush size') + ' ' + (i + 1)} onclick={() => (si = i)}><i style:width="{4 + i * 5}px" style:height="{4 + i * 5}px"></i></button>{/each}</div>
        <div class="tgl">
          <button class="lg-pill sm" class:pri={mirror} data-f aria-pressed={mirror} onclick={() => (mirror = !mirror)}><Icon name="swap" size={22} />{tr('Mirror')}</button>
          <button class="lg-pill sm" data-f disabled={!canUndo} onclick={back}><Icon name="undo" size={22} />{tr('Undo')}</button>
          <button class="lg-pill sm" data-f onclick={clear}><Icon name="x" size={22} />{tr('Clear')}</button>
        </div>
        {#if usedPad}<div class="keys muted"><HintText text={`[a] ${tr('paints')}. [x] ${tr('undoes')}. [y] ${tr('colour')}. [lb] [rb] ${tr('size')}. [menu] ${tr('keeps it')}. [b] ${tr('leaves')}.`} /></div>{/if}
      </div>
    </div>
    <div class="acts">
      <button class="lg-pill pri" data-f onclick={keep}><Icon name="check" size={24} />{tr('Use this picture')}</button>
      <button class="lg-pill sm quiet" data-f onclick={oncancel}>{tr('Cancel')}</button>
    </div>
  </div>
</div>

<style>
  .ad { z-index: 74; }
  .panel { width: 1120px; padding: 40px 48px 36px; display: flex; flex-direction: column; gap: 26px; }
  header { display: flex; align-items: center; gap: 22px; }
  header .lg-orb { --s: 64px; }
  .ttl { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
  .work { display: flex; gap: 44px; align-items: center; justify-content: center; }
  .stage { position: relative; width: 400px; height: 400px; flex: none; border-radius: 50%; overflow: hidden; box-shadow: 0 0 0 2px rgba(255, 255, 255, 0.14), 0 24px 50px -14px rgba(0, 0, 0, 0.6); }
  canvas { width: 100%; height: 100%; display: block; touch-action: none; cursor: crosshair; }
  .cur { position: absolute; translate: -50% -50%; border-radius: 50%; border: 2px solid; box-shadow: 0 0 0 1.5px rgba(0, 0, 0, 0.55); pointer-events: none; box-sizing: border-box; }
  .tools { display: flex; flex-direction: column; gap: 22px; min-width: 0; }
  .cols { display: grid; grid-template-columns: repeat(5, 56px); gap: 14px; padding: 8px; margin: -8px; }
  .dotc { width: 56px; height: 56px; border-radius: 50%; border: 3px solid rgba(255, 255, 255, 0.16); transition: transform 0.25s var(--spring); }
  .dotc:focus { transform: scale(1.14); border-color: #fff; }
  .dotc.on { border-color: #fff; }
  .sizes, .tgl { display: flex; gap: 12px; flex-wrap: wrap; }
  .sz { width: 72px; padding: 0; display: grid; place-items: center; }
  .sz i { border-radius: 50%; background: currentColor; display: block; }
  .keys { font-size: 1rem; line-height: 1.5; max-width: 420px; }
  .acts { display: flex; gap: 14px; justify-content: space-between; align-items: center; padding-top: 22px; border-top: 1px solid rgba(255, 255, 255, 0.1); }
</style>
