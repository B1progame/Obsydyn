<script lang="ts">
  import AskText from './AskText.svelte'
  import HintText from './HintText.svelte'
  // "Set up picture": test pictures on the screen's own pixels, the choices previewed in them only. Nothing
  // changes on the computer until "Apply", and that goes back by itself unless it is kept.
  import { onMount } from 'svelte'
  import { app, closeOv, gs, setG, pv, setP, toast } from './state.svelte'
  import { backHandlers } from './nav'
  import { getPads } from './padsrc.svelte'
  import { api, type CalibInfo } from './api'
  import { tr, tf, raw } from './lang.svelte'
  import { identity, clampValues, curve, corrected, correction, shift, steps, TARGETS, type Values } from './calibcalc'

  interface Item { label: string; value?: string; change?: (d: number) => void; act?: () => void }

  let info = $state<CalibInfo>({ display: null, record: null })
  let at = $state(0), sel = $state(0), vals = $state<Values>(identity()), method = $state('')
  let target = $state(2.2), level = $state([186, 186, 186]), neutral = $state(1), before = $state(false)
  let name = $state(''), icc = $state(''), confirm = $state(0), hz = $state(0), mode = $state('')
  let canvas: HTMLCanvasElement, W = $state(innerWidth), H = $state(innerHeight)

  const d = $derived(info.display)
  const hdr = $derived(!!d?.hdr)
  const sat = $derived(method === 'profile' && !!d?.saturation)
  const list = $derived(steps(!!method, sat, hdr))
  const step = $derived(list[Math.min(at, list.length - 1)])
  const k = $derived(Math.min(W / 1920, H / 1080))
  const safe = $derived(Number(gs('safe_area', '0')) || 0)

  async function load() {
    info = await api.calibInfo().catch(() => ({ display: null, record: null }))
    method = info.display?.methods.includes(method) ? method : info.display?.methods[0] ?? ''
    if (!name) name = info.record?.name ?? info.display?.name ?? ''
  }
  const to = (n: number) => { at = Math.max(0, Math.min(list.length - 1, n)); sel = 0 }
  function close() { closeOv('calib') }
  const next = () => (at >= list.length - 1 ? close() : to(at + 1))
  const back = () => (confirm ? undo() : at ? to(at - 1) : close())
  const num = (x: number) => (x > 0 ? '+' : '') + x
  const nudge = (x: number, d: number, by: number) => Math.round((x + d * by) * 1000) / 1000
  const set = (p: Partial<Values>) => (vals = clampValues({ ...vals, ...p }))
  const channel = (list: number[], i: number, x: number) => list.map((v, j) => (j === i ? x : v))

  async function start() {
    // measured through the player's own screen, so an earlier calibration of ours is taken off first
    if (info.record && d) { await api.calibSuspend(d.id).catch(e => toast(String(e))); await load() }
    vals = identity(); level = [186, 186, 186]; to(1)
  }
  // closed without a new one: the kept calibration comes back (a no-op when nothing was taken off)
  onMount(() => () => { if (d && info.record) void api.calibResume(d.id).catch(e => toast(String(e))) })
  async function removeAll() {
    if (!d || !info.record) { vals = identity(); return }
    try { await api.calibRemove(d.id); toast('The calibration was removed.') } catch (e) { toast(String(e)) }
    confirm = 0; clearInterval(count); vals = identity(); await load(); sel = 0
  }
  async function chooseFile() {
    const p = await api.pickPath(false, tr('Choose a colour profile (.icc, .icm)'))
    if (p) { icc = p; to(list.length - 1) }
  }

  let count: ReturnType<typeof setInterval>
  async function apply() {
    if (!d || !method) return
    try { await api.calibApply(d.id, method, name, clampValues(vals), icc || null) } catch (e) { toast(String(e)); return }
    confirm = 15; sel = 1
    clearInterval(count)
    count = setInterval(() => { if (--confirm <= 0) undo() }, 1000)
  }
  async function keep() {
    clearInterval(count)
    try { await api.calibKeep(d!.id); toast('The colours are saved for this screen.') } catch (e) { toast(String(e)) }
    confirm = 0; await load(); close()
  }
  async function undo() {
    clearInterval(count); confirm = 0; sel = 0
    await api.calibRemove(d!.id).catch(e => toast(String(e)))
    await load()
  }
  // Windows' newer way is taken by some graphics cards without showing anything: then the older one
  async function noChange() { await undo(); method = 'ramp'; await apply() }

  const WAYS: Record<string, () => string> = {
    profile: () => tr('Colour profile for this screen'), ramp: () => tr('Graphics card curve'),
    kde: () => tr('KDE colour management'), colord: () => tr('GNOME colour management'), xrandr: () => tr('X11 display setting'),
  }
  const WARN: Record<string, () => string> = {
    ramp: () => tr('This lasts until a restart, sleep or a full screen game takes it away.'),
    xrandr: () => tr('Only brightness and gamma can be set here, until the next sign-in.'),
    profile: () => tr('Stays after a restart and in full screen games, if the graphics card supports it.'),
  }
  const cycle = <T,>(all: T[], now: T, by: number) => all[(all.indexOf(now) + by + all.length) % all.length]
  const textSizes = ['1', '1.2', '1.4']

  const title = $derived(confirm ? tr('Keep these colours?') : ({
    intro: tr('Set up picture'), edges: tr('Edges'), black: tr('Black'), white: tr('White'), gamma: tr('Brightness curve'), balance: tr('White balance'),
    ramp: tr('Grey steps'), saturation: tr('Colour strength'), size: tr('Text size'), motion: tr('Sharpness and motion'), end: tr('Before and after'),
  })[step])
  const text = $derived(confirm ? tf('They go back in {0} seconds unless you keep them.', confirm) : ({
    intro: hdr ? tr('HDR is on, so Obsydyn does not touch the colours. Use the Windows HDR Calibration app.') : tr('This is done by eye; a measuring device is more exact.'),
    edges: tr('Make the frame smaller until all four corners are visible.'),
    black: tr('The first square should be barely visible. Set it on the TV or monitor first: Brightness, Black level or HDMI range.'),
    white: tr('All four squares should be visible. Set it on the TV or monitor first: Contrast or White level.'),
    gamma: tr('Lean back and squint. Change each grey until it looks as bright as the stripes beside it.'),
    balance: tr('Choose the grey that looks most neutral, neither reddish nor bluish. Then fine-tune if you like.'),
    ramp: tr('Every step should be different, and none should look tinted.'),
    saturation: tr('Skin should look natural and the colours clear, not glowing.'),
    size: tr('Choose a size you can read comfortably from your seat.'),
    motion: tr('No bright seams beside the lines: otherwise turn sharpness down on the TV. The bar should move smoothly.'),
    end: icc ? tr('Your own colour profile is used for this screen.') : tr('Switch between before and after, then apply.'),
  })[step])

  const items = $derived.by((): Item[] => {
    if (confirm) return [{ label: tr('Keep'), act: keep }, { label: tr('Put back'), act: undo }, ...(method === 'profile' ? [{ label: tr('I see no change'), act: noChange }] : [])]
    const go: Item = { label: tr('Continue'), act: next }, ret: Item = { label: at ? tr('Back') : tr('Close'), act: back }
    switch (step) {
      case 'intro': {
        const ways = d?.methods ?? []
        return [
          { label: tr('Start'), act: start },
          ...(ways.length > 1 ? [{ label: tr('Way'), value: WAYS[method](), change: (n: number) => (method = cycle(ways, method as (typeof ways)[number], n)) }] : []),
          ...(ways.length ? [{ label: tr('Use a colour profile file'), act: chooseFile }] : []),
          ...(info.record ? [{ label: tr('Remove calibration'), act: removeAll }] : []),
          ...(hdr ? [{ label: tr('Open Windows display settings'), act: () => void api.openOs('hdr') }] : []),
          ret,
        ]
      }
      case 'edges': return [{ label: tr('Frame'), value: safe + ' %', change: n => setG('safe_area', String(Math.max(0, Math.min(8, safe + n)))) }, go, ret]
      case 'black': return [{ label: tr('Dark tones'), value: num(Math.round(vals.black * 1000) / 10), change: n => set({ black: nudge(vals.black, n, 0.005) }) }, go, ret]
      case 'white': return [{ label: tr('White'), value: Math.round(vals.white * 100) + ' %', change: n => set({ white: nudge(vals.white, n, 0.01) }) }, go, ret]
      case 'gamma': return [
        ...[tr('Red'), tr('Green'), tr('Blue')].map((label, i): Item => ({ label, value: String(level[i]), change: n => { level = channel(level, i, Math.max(140, Math.min(225, level[i] + n * 2))); set({ gamma: channel(vals.gamma, i, correction(level[i], target)) }) } })),
        { label: tr('Target'), value: target.toFixed(1), change: n => { target = cycle(TARGETS, target, n); set({ gamma: level.map(l => correction(l, target)) }) } },
        go, ret,
      ]
      case 'balance': return [
        { label: tr('Most neutral'), value: String(neutral + 1), change: n => (neutral = (neutral + n + 3) % 3), act: () => { set({ balance: shift(vals.balance, neutral - 1) }); neutral = 1 } },
        ...[tr('Red'), tr('Green'), tr('Blue')].map((label, i): Item => ({ label, value: Math.round(vals.balance[i] * 100) + ' %', change: n => set({ balance: channel(vals.balance, i, nudge(vals.balance[i], n, 0.01)) }) })),
        go, ret,
      ]
      case 'saturation': return [{ label: tr('Colour strength'), value: Math.round(vals.sat * 100) + ' %', change: n => set({ sat: nudge(vals.sat, n, 0.02) }) }, go, ret]
      case 'size': return [{ label: tr('Text size'), value: Math.round(Number(pv('text_scale', '1')) * 100) + ' %', change: n => void setP('text_scale', cycle(textSizes, pv('text_scale', '1'), n)) }, go, ret]
      case 'end': return [
        ...(icc ? [] : [{ label: tr('Show'), value: before ? tr('Before') : tr('After'), change: () => (before = !before), act: () => (before = !before) }]),
        ...(method ? [{ label: tr('Apply to this screen'), act: apply }] : []),
        ...(method ? [{ label: tr('Change name'), act: () => (naming = true) }] : []),
        { label: tr('Start over'), act: () => { icc = ''; vals = identity(); to(0) } },
        ret,
      ]
      default: return [go, ret]
    }
  })

  // ---- the test pictures, on the screen's own pixels ----------------------------------------------------------
  let phase = 0
  function draw() {
    const g = canvas?.getContext('2d', { alpha: false })
    if (!g) return
    const dpr = devicePixelRatio || 1
    const w = canvas.width = Math.round(W * dpr), h = canvas.height = Math.round(H * dpr)
    const u = Math.min(w / 1920, h / 1080)
    const v = before ? identity() : vals
    const box = (x: number, y: number, bw: number, bh: number, c: string) => { g.fillStyle = c; g.fillRect(Math.round(x), Math.round(y), Math.round(bw), Math.round(bh)) }
    const col = (r: number, gr = r, b = r) => corrected(v, [r, gr, b])
    box(0, 0, w, h, step === 'white' ? col(255) : step === 'black' ? col(0) : '#000')
    const mid = h * 0.34
    if (step === 'edges') {
      const sx = w * safe / 100, sy = h * safe / 100, len = 90 * u, t = Math.max(2, Math.round(4 * u))
      for (const [x, dx] of [[sx, 1], [w - sx, -1]]) for (const [y, dy] of [[sy, 1], [h - sy, -1]]) { box(dx > 0 ? x : x - len, dy > 0 ? y : y - t, len, t, '#fff'); box(dx > 0 ? x : x - t, dy > 0 ? y : y - len, t, len, '#fff') }
    } else if (step === 'black' || step === 'white') {
      const levels = step === 'black' ? [2, 4, 6, 8, 12] : [253, 250, 245, 235]
      const s = 170 * u, gap = 60 * u, x0 = (w - levels.length * s - (levels.length - 1) * gap) / 2
      levels.forEach((l, i) => box(x0 + i * (s + gap), mid - s / 2, s, s, col(l)))
    } else if (step === 'gamma') {
      const s = Math.round(190 * u), x0 = (w - 3 * 2 * s - 2 * 80 * u) / 2
      for (let c = 0; c < 3; c++) {
        const x = Math.round(x0 + c * (2 * s + 80 * u)), y = Math.round(mid - s / 2)
        const only = (n: number) => `rgb(${[0, 1, 2].map(i => (i === c ? n : 0)).join(',')})`
        box(x, y, s, s, '#000')
        for (let l = 0; l < s; l += 2) box(x, y + l, s, 1, only(255))
        box(x + s, y, s, s, only(level[c]))
      }
    } else if (step === 'balance') {
      const s = 300 * u, gap = 70 * u, x0 = (w - 3 * s - 2 * gap) / 2
      for (let i = 0; i < 3; i++) {
        const b = shift(vals.balance, i - 1)
        box(x0 + i * (s + gap), mid - s / 2, s, s, corrected({ ...v, balance: b }, [180, 180, 180]))
        g.fillStyle = '#888'; g.font = Math.round(30 * u) + 'px system-ui'; g.textAlign = 'center'; g.fillText(String(i + 1), x0 + i * (s + gap) + s / 2, mid + s / 2 + 40 * u)
        if (i === neutral) box(x0 + i * (s + gap), mid - s / 2 - 16 * u, s, 5 * u, '#fff')
      }
    } else if (step === 'ramp' || step === 'end' || step === 'intro') {
      const bw = 1600 * u, x0 = (w - bw) / 2, y0 = mid - 170 * u
      for (let i = 0; i < 32; i++) box(x0 + i * bw / 32, y0, bw / 32 + 1, 130 * u, col(Math.round(i * 255 / 31)))
      for (let i = 0; i < 256; i++) box(x0 + i * bw / 256, y0 + 150 * u, bw / 256 + 1, 90 * u, col(i))
      if (step !== 'ramp') colours(box, v, x0, y0 + 260 * u, bw, 110 * u)
    } else if (step === 'saturation') colours(box, v, (w - 1600 * u) / 2, mid - 120 * u, 1600 * u, 240 * u)
    else if (step === 'motion') {
      const x0 = w / 2 - 500 * u, y0 = mid - 200 * u
      box(x0, y0, 1000 * u, 200 * u, '#808080')
      for (let i = 0; i < 24; i++) box(x0 + 40 * u + i * 9, y0 + 30 * u, 1, 140 * u, i % 2 ? '#000' : '#fff')
      box(x0 + 400 * u, y0 + 30 * u, 3, 140 * u, '#000'); box(x0 + 500 * u, y0 + 30 * u, 3, 140 * u, '#fff')
      for (let i = 0; i < 40; i++) for (let j = 0; j < 40; j++) box(x0 + 700 * u + i, y0 + 50 * u + j, 1, 1, (i + j) % 2 ? '#000' : '#fff')
      box(x0, y0 + 260 * u, 1000 * u, 90 * u, '#202020')
      box(x0 + phase * (1000 * u - 60 * u), y0 + 260 * u, 60 * u, 90 * u, '#fff')
    }
  }
  const SWATCH = [[244, 204, 174], [224, 172, 135], [190, 132, 96], [141, 90, 62], [92, 58, 42], [220, 40, 40], [40, 180, 70], [40, 80, 220], [40, 190, 200], [200, 60, 180], [235, 200, 50]]
  function colours(box: (x: number, y: number, w: number, h: number, c: string) => void, v: Values, x: number, y: number, w: number, h: number) {
    SWATCH.forEach((c, i) => box(x + i * w / SWATCH.length, y, w / SWATCH.length - 6, h, corrected(v, c)))
  }
  $effect(() => { void [step, safe, before, W, H, neutral, ...level, vals.black, vals.white, ...vals.gamma, ...vals.balance, vals.sat]; draw() })
  $effect(() => {
    if (step !== 'motion') return
    let raf = 0
    const run = (t: number) => { raf = requestAnimationFrame(run); const p = (t / 2500) % 2; phase = p <= 1 ? p : 2 - p; draw() }
    raf = requestAnimationFrame(run)
    api.displayInfo().then(i => { if (i.current) { mode = `${i.current.w} × ${i.current.h}`; hz = i.current.hz } }).catch(() => {})
    return () => cancelAnimationFrame(raf)
  })

  // ---- keys and controller ------------------------------------------------------------------------------------
  let naming = $state(false)
  function press(key: string) {
    const it = items[Math.min(sel, items.length - 1)]
    if (key === 'up') sel = Math.max(0, Math.min(sel, items.length - 1) - 1)
    else if (key === 'down') sel = Math.min(items.length - 1, sel + 1)
    else if (key === 'left' || key === 'right') it.change?.(key === 'left' ? -1 : 1)
    else if (key === 'ok') (it.act ?? next)()
    else if (key === 'back') back()
  }
  // Back acts when let go; held for three seconds it takes the calibration away
  let held: ReturnType<typeof setTimeout> | undefined, reset = false
  const backDown = () => { if (held) return; reset = false; held = setTimeout(() => { reset = true; removeAll() }, 3000) }
  const backUp = () => { if (!held) return; clearTimeout(held); held = undefined; if (!reset) back() }

  onMount(() => {
    load()
    document.body.dataset.noKeys = '1'; document.body.dataset.noPad = '1'
    ;(document.activeElement as HTMLElement | null)?.blur?.()
    const KEYS: Record<string, string> = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right', Enter: 'ok', ' ': 'ok' }
    const isBack = (e: KeyboardEvent) => e.key === 'Escape' || e.key === 'Backspace'
    const down = (e: KeyboardEvent) => {
      if (naming) return
      if (e.target instanceof HTMLInputElement && e.key !== 'Escape' && e.key !== 'Enter') return
      e.preventDefault(); e.stopImmediatePropagation()
      if (isBack(e)) backDown()
      else if (e.target instanceof HTMLInputElement) e.target.blur()
      else if (KEYS[e.key] && !(e.repeat && KEYS[e.key] === 'ok')) press(KEYS[e.key])
    }
    const up = (e: KeyboardEvent) => { if (!naming && isBack(e)) { e.preventDefault(); e.stopImmediatePropagation(); backUp() } }
    window.addEventListener('keydown', down, true); window.addEventListener('keyup', up, true)
    // the press that opened this screen does not count
    let was = new Set<string>(['ok', 'back']), since = 0
    const pads = setInterval(() => {
      const now = new Set<string>()
      for (const p of getPads()) {
        const b = (i: number) => !!p.buttons[i]?.pressed
        if (b(0)) now.add('ok')
        if (b(1)) now.add('back')
        if (b(12) || (p.axes[1] ?? 0) < -0.6) now.add('up')
        if (b(13) || (p.axes[1] ?? 0) > 0.6) now.add('down')
        if (b(14) || (p.axes[0] ?? 0) < -0.6) now.add('left')
        if (b(15) || (p.axes[0] ?? 0) > 0.6) now.add('right')
      }
      since++
      // the on-screen keys have the controller while they are up: from the moment the opening press is let go
      if (naming) { delete document.body.dataset.noKeys; if (!now.size) delete document.body.dataset.noPad; was = new Set(['ok', 'back']); return }
      document.body.dataset.noKeys = '1'; document.body.dataset.noPad = '1'
      for (const key of now) if (key !== 'back' && (!was.has(key) || (key !== 'ok' && since > 8))) { since = 0; press(key) }
      if (now.has('back') && !was.has('back')) backDown()
      if (!now.has('back') && was.has('back')) backUp()
      was = now
    }, 50)
    const size = () => { W = innerWidth; H = innerHeight }
    window.addEventListener('resize', size)
    backHandlers.calib = back
    return () => {
      clearInterval(pads); clearInterval(count); clearTimeout(held)
      window.removeEventListener('keydown', down, true); window.removeEventListener('keyup', up, true); window.removeEventListener('resize', size)
      delete document.body.dataset.noKeys; delete document.body.dataset.noPad
      delete backHandlers.calib; naming = false
    }
  })
</script>

<div class="calib" data-ov role="dialog" aria-modal="true" aria-label={tr('Set up picture')}>
  <canvas bind:this={canvas}></canvas>
  <div class="panel lg" style="transform: translateX(-50%) scale({k})">
    <h1>{title}</h1>
    <p>{text}</p>
    {#if step === 'intro' && !confirm}
      {#if d}<p class="dim">{raw(d.name)}{#if method && WARN[method]}&nbsp;·&nbsp;{WARN[method]()}{/if}</p>{/if}
      {#if d && !d.methods.length && !hdr}<p class="warn">{tr('This system offers no way to change the colours. The test pictures still help with the menu of the TV or monitor.')}</p>{/if}
      {#if d?.foreign && !info.record}<p class="warn">{tr('Something else is already changing the colours, for example f.lux or a tool of the screen maker. Close it first.')}</p>{/if}
      {#if info.record}<p class="dim">{tf('Active now: {0}', info.record.name)}</p>{/if}
    {/if}
    {#if step === 'size'}<p class="sample" style="font-size: {24 * Number(pv('text_scale', '1'))}px">{tr('The quick controller finds your next game.')}</p>{/if}
    {#if step === 'motion' && mode}<p class="dim">{tf('{0} at {1} Hz', mode, hz)}</p>{/if}
    {#if step === 'end' && !confirm && method}<input type="text" bind:value={name} maxlength="60" aria-label={tr('Name')} />{/if}
    <div class="items">
      {#each items as it, i (i)}
        <div class="item" class:sel={i === Math.min(sel, items.length - 1)} class:row={!!it.change}>
          {#if it.change}
            <span class="label">{raw(it.label)}</span>
            <button tabindex="-1" aria-label={tr('Less')} onclick={() => { sel = i; it.change!(-1) }}>‹</button>
            <button tabindex="-1" class="value" onclick={() => { sel = i; it.act?.() }}>{raw(it.value ?? '')}</button>
            <button tabindex="-1" aria-label={tr('More')} onclick={() => { sel = i; it.change!(1) }}>›</button>
          {:else}
            <button tabindex="-1" class="act" onclick={() => { sel = i; it.act?.() }}>{raw(it.label)}</button>
          {/if}
        </div>
      {/each}
    </div>
    <p class="hint"><HintText text='Hold [b] for three seconds to remove the calibration.' /></p>
  </div>
  <!-- inside the screen, so the controller's selection moves within the keys -->
  {#if naming}<AskText title={tr('Name')} value={name} raw onsave={v => (name = v.slice(0, 60))} onclose={() => (naming = false)} />{/if}
</div>

<style>
  .calib { position: fixed; inset: 0; z-index: 9000; background: #000; color: #eef1fb; }
  canvas { position: absolute; inset: 0; width: 100%; height: 100%; }
  .panel { position: absolute; left: 50%; bottom: 0; width: 1300px; max-height: 500px; transform-origin: 50% 100%; box-sizing: border-box; padding: 22px 40px 14px; border-radius: 30px 30px 0 0; display: flex; flex-direction: column; align-items: center; gap: 8px; text-align: center; background: rgba(16, 18, 26, 0.92); }
  h1 { font-size: 30px; font-weight: 760; margin: 0; }
  p { font-size: 20px; line-height: 1.35; margin: 0; }
  .dim, .hint { color: #9aa1b8; font-size: 17px; }
  .warn { color: #ffd9a0; font-size: 18px; }
  input { font: inherit; font-size: 20px; padding: 6px 16px; border-radius: 999px; border: 1px solid rgba(255, 255, 255, 0.18); background: rgba(255, 255, 255, 0.06); color: inherit; text-align: center; }
  .items { display: flex; flex-wrap: wrap; justify-content: center; gap: 10px; margin-top: 6px; }
  .item { display: flex; align-items: center; gap: 4px; border-radius: 999px; padding: 3px; border: 2px solid transparent; }
  .item.row { background: rgba(255, 255, 255, 0.06); padding-left: 18px; }
  .item.sel { border-color: #fff; }
  button { font: inherit; font-size: 20px; color: inherit; background: none; border: 0; border-radius: 999px; min-height: 44px; min-width: 44px; cursor: pointer; }
  .value { min-width: 90px; font-weight: 700; }
  .act { background: rgba(255, 255, 255, 0.1); padding: 0 24px; }
  .item.sel .act { background: #eef1fb; color: #0b0d14; }
  .label { font-size: 20px; margin-right: 6px; }
</style>
