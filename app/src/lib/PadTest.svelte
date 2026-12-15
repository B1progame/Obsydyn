<script lang="ts">
  // Live controller test: every button, both sticks, both triggers, rumble.
  import { onMount } from 'svelte'
  import Icon from './Icon.svelte'
  import { app, closeOv, toast, pbool } from './state.svelte'
  import { backHandlers } from './nav'
  import { api } from './api'
  import { tp } from './touchpad.svelte'
  import PadArt from './PadArt.svelte'

  let name = $state('')
  let on = $state(false)
  let b = $state<number[]>(Array(18).fill(0))
  // PlayStation controllers get their own drawing, names and the touchpad
  let ps = $state(false)
  let ax = $state<number[]>([0, 0, 0, 0])
  let log = $state<string[]>([])
  let hold = 0
  const XBOX = ['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'View', 'Menu', 'L3', 'R3', 'Up', 'Down', 'Left', 'Right', 'Guide', 'Share']
  const PS = ['Cross', 'Circle', 'Square', 'Triangle', 'L1', 'R1', 'L2', 'R2', 'Create', 'Options', 'L3', 'R3', 'Up', 'Down', 'Left', 'Right', 'PS', 'Touchpad']
  const NAMES = $derived(ps ? PS : XBOX)
  let prev: number[] = Array(18).fill(0)
  const lit = (i: number) => b[i] > 0.5

  onMount(() => {
    app.padTest = true
    let raf = 0, t0 = performance.now()
    const loop = (t: number) => {
      const p = [...(navigator.getGamepads?.() ?? [])].find(x => x && x.connected)
      if (p) {
        on = true; name = p.id.replace(/\(.*\)/, '').trim().slice(0, 48) || 'Controller'
        ps = /054c|dualsense|dualshock|playstation|wireless controller/i.test(p.id) || !!tp.kind
        const nb = XBOX.map((_, i) => (p.buttons[i]?.value ?? 0))
        nb.forEach((v, i) => { if (v > 0.5 && prev[i] <= 0.5) log = [NAMES[i], ...log].slice(0, 10) })
        prev = nb; b = nb; ax = [p.axes[0] ?? 0, p.axes[1] ?? 0, p.axes[2] ?? 0, p.axes[3] ?? 0]
        if (nb[8] > 0.5 && nb[9] > 0.5) { hold += t - t0; if (hold > 1000) { closeOv('padtest'); return } } else hold = 0
      } else on = false
      t0 = t; raf = requestAnimationFrame(loop)
    }
    raf = requestAnimationFrame(loop)
    return () => { cancelAnimationFrame(raf); app.padTest = false }
  })
  $effect(() => { backHandlers.padtest = () => closeOv('padtest'); return () => { delete backHandlers.padtest } })
  // the motion sensors of a PlayStation controller: how it is tilted (from gravity) and how fast it turns.
  // The tilt is shown relative to "level": the first moments of the test (or a tap on "Set as level") record how
  // the controller rests, so lying still reads about 0 instead of the angle of the table or the hands.
  const inApp = typeof window !== 'undefined' && !!(window as any).__TAURI_INTERNALS__
  let mo = $state<{ pitch: number; roll: number; turn: number } | null>(null)
  let raw = { pitch: 0, roll: 0 }
  let off = $state({ pitch: 0, roll: 0 })
  let leveled = $state(false)
  let seed: { p: number; r: number; n: number } | null = { p: 0, r: 0, n: 0 }
  const setLevel = () => { off = { ...raw }; leveled = true; seed = null; if (mo) mo = { ...mo, pitch: 0, roll: 0 }; toast('Level set. The tilt now reads from here.') }
  $effect(() => {
    let off2: (() => void) | undefined, gone = false
    api.onPadMotion(m => {
      const [x, y, z] = m.accel
      const deg = (r: number) => (r * 180) / Math.PI
      const turn = Math.hypot(...m.gyro)
      const n = { pitch: deg(Math.atan2(z, Math.hypot(x, y))), roll: deg(Math.atan2(x, Math.hypot(y, z))) }
      // smoothed a little so the drawing glides instead of shivering
      raw = mo ? { pitch: raw.pitch + (n.pitch - raw.pitch) * 0.4, roll: raw.roll + (n.roll - raw.roll) * 0.4 } : n
      // auto level: average the first ~25 still samples
      if (seed) {
        if (turn < 20) { seed.p += n.pitch; seed.r += n.roll; seed.n++ }
        if (seed.n >= 25) { off = { pitch: seed.p / seed.n, roll: seed.r / seed.n }; leveled = true; seed = null }
      }
      mo = { pitch: raw.pitch - off.pitch, roll: raw.roll - off.roll, turn }
    }).then(u => { if (gone) u(); else off2 = u })
    return () => { gone = true; off2?.() }
  })

  async function rumble(strong: number, weak: number) {
    // the Vibration switch in Settings decides, for the test too
    if (!pbool('haptics', true)) { toast('Vibration is off. Turn it on in Settings, Controllers.'); return }
    // straight to the controller first: the web view's own rumble often never arrives
    if (await api.padRumble(strong, weak, 600).catch(() => false)) return
    const p = [...(navigator.getGamepads?.() ?? [])].find(x => x && x.connected) as any
    const a = p?.vibrationActuator
    if (!a) { toast(on ? 'This controller does not report rumble to the app.' : 'Connect a controller first.'); return }
    a.playEffect('dual-rumble', { duration: 600, strongMagnitude: strong, weakMagnitude: weak })
  }
  const dead = (v: number) => (Math.abs(v) < 0.08 ? 0 : v)
  const fmt = (v: number) => (dead(v) >= 0 ? ' ' : '') + dead(v).toFixed(2)
</script>

<div class="pt" data-ov>
  <header>
    <div>
      <div class="h1">Controller test</div>
      <div class="sub">Press buttons, move the sticks and pull the triggers. Everything lights up as it reacts.</div>
    </div>
    <div class="who lg-inset quiet" class:ok={on}><i></i>{on ? name : 'Waiting for a controller'}</div>
  </header>

  <div class="stage">
    <div class="art" class:idle={!on}>
      <PadArt {ps} {b} {ax} idle={!on} tilt={mo ? `perspective(1600px) rotateX(${Math.max(-40, Math.min(40, mo.pitch))}deg) rotateZ(${Math.max(-40, Math.min(40, -mo.roll))}deg)` : undefined} />
      {#if !on}
        <div class="wait lg">
          <span class="ring"><Icon name="pad" size={40} /></span>
          <div class="h3">Press any button on your controller</div>
          <div class="muted">Plugged in or paired, it shows up here as soon as it sends a press.</div>
        </div>
      {/if}
    </div>

    <aside>
      <div class="card lg-inset">
        <div class="cap lg-cap">Sticks</div>
        <div class="sticks">
          {#each [[0, 1, 'Left', 10], [2, 3, 'Right', 11]] as [x, y, l, btn]}
            <div class="st">
              <div class="radar" class:lit={lit(btn as number)}><i style:transform="translate(calc({dead(ax[x as number])} * var(--tr)), calc({dead(ax[y as number])} * var(--tr)))"></i></div>
              <div class="sv"><span>{l}</span><b>{fmt(ax[x as number])}</b><b>{fmt(ax[y as number])}</b></div>
            </div>
          {/each}
        </div>
      </div>
      <div class="card lg-inset">
        <div class="cap lg-cap">Triggers</div>
        {#each [[6, ps ? 'L2' : 'LT'], [7, ps ? 'R2' : 'RT']] as [i, l]}
          <div class="trg"><span>{l}</span><i><u style:width="{b[i as number] * 100}%"></u></i><b>{Math.round(b[i as number] * 100)}%</b></div>
        {/each}
      </div>
      {#if ps}
        <div class="card lg-inset">
          <div class="cap lg-cap">Touchpad</div>
          <div class="tpv">{#each tp.points as f, i (i)}<span>{i === 0 ? 'Finger 1' : 'Finger 2'}<b>{f ? `${Math.round(f[0] * 100)} , ${Math.round(f[1] * 100)}` : '-'}</b></span>{/each}</div>
          {#if !tp.kind}<div class="muted">{inApp ? 'Rest a finger on the touchpad to see where it is.' : 'Touch positions need the Obsydyn app; pressing the pad works everywhere.'}</div>{/if}
        </div>
        <div class="card lg-inset">
          <div class="cap lg-cap">Motion</div>
          {#if mo}
            <div class="tpv"><span>Tilt forward<b>{Math.round(mo.pitch)}°</b></span><span>Tilt sideways<b>{Math.round(mo.roll)}°</b></span><span>Turning<b>{Math.round(mo.turn)}°/s</b></span></div>
            <div class="lvl"><button class="lg-pill sm" data-f onclick={setLevel}>Set as level</button><span class="muted">{leveled ? 'Level taken from how it rested at the start.' : 'Hold it still, it levels itself.'}</span></div>
          {:else}<div class="muted">{inApp || tp.kind ? 'Move the controller; the drawing follows it.' : 'Motion needs the Obsydyn app.'}</div>{/if}
        </div>
      {/if}
      <div class="card lg-inset">
        <div class="cap lg-cap">Last presses</div>
        <div class="log">{#each log as l, i (l + i)}<span class="pill lg-inset" class:new={i === 0}>{l}</span>{:else}<span class="muted">Nothing yet</span>{/each}</div>
      </div>
      <div class="acts">
        <button class="lg-pill sm" data-f data-default onclick={() => rumble(0.9, 0.2)}><Icon name="bolt" size={22} />Strong rumble</button>
        <button class="lg-pill sm" data-f onclick={() => rumble(0.2, 0.9)}>Light rumble</button>
        <button class="lg-pill sm pri" data-f onclick={() => closeOv('padtest')}><Icon name="check" size={22} />Done</button>
      </div>
      <div class="hint">Hold View and Menu for one second to leave with the controller.</div>
    </aside>
  </div>
</div>

<style>
  .pt { position: absolute; inset: 0; z-index: 95; overflow: hidden; background: radial-gradient(90% 80% at 32% 45%, #18204a 0%, #0a0d1f 55%, #05060d 100%); display: flex; flex-direction: column; padding: clamp(28px, 6.5vh, 72px) clamp(32px, 5vw, 96px) clamp(24px, 5.5vh, 64px); gap: clamp(12px, 2.2vh, 24px); animation: in 0.4s var(--ease); }
  @keyframes in { from { opacity: 0; transform: scale(1.02); } }
  header { display: flex; align-items: flex-start; justify-content: space-between; gap: 30px; flex: none; min-width: 0; }
  header > div:first-child { min-width: 0; flex: 1; }
  .h1 { font-size: clamp(2.2rem, 5.4vh, 3.25rem); }
  .sub { color: var(--dim); font-size: 1.125rem; margin-top: 8px; }
  .who { flex: none; display: flex; align-items: center; gap: 12px; padding: 12px 24px; border-radius: 30px; font-size: 1.125rem; font-weight: 600; color: var(--dim); margin-top: 6px; }
  .who i { width: 11px; height: 11px; border-radius: 50%; background: #8a8fa8; animation: blink 1.4s ease-in-out infinite; }
  .who.ok { color: var(--ink); } .who.ok i { background: var(--lg-ok, #4ade80); box-shadow: 0 0 14px #4ade80; animation: none; }
  @keyframes blink { 50% { opacity: 0.3; } }
  .stage { flex: 1; min-height: 0; min-width: 0; display: grid; grid-template-columns: minmax(0, 1fr) clamp(380px, 34vw, 600px); gap: clamp(24px, 3vw, 56px); align-items: center; }
  .art { position: relative; display: grid; place-items: center; min-width: 0; min-height: 0; height: 100%; }
  .art :global(svg.pad) { width: 100%; height: 100%; max-height: 100%; }
  .tpv { display: grid; grid-template-columns: repeat(auto-fit, minmax(120px, 1fr)); gap: 10px; }
  .tpv span { display: flex; flex-direction: column; gap: 4px; color: var(--dim); font-size: 0.95rem; }
  .tpv b { color: var(--ink); font-size: 1.125rem; font-variant-numeric: tabular-nums; }
  .wait { position: absolute; display: flex; flex-direction: column; align-items: center; gap: 12px; padding: 34px 44px; border-radius: 40px; text-align: center; max-width: 560px; }
  .ring { width: 84px; height: 84px; border-radius: 50%; display: grid; place-items: center; background: rgba(139, 123, 255, 0.18); box-shadow: 0 0 0 0 rgba(139, 123, 255, 0.5); animation: ping 2s ease-out infinite; margin-bottom: 6px; }
  @keyframes ping { 0% { box-shadow: 0 0 0 0 rgba(139, 123, 255, 0.45); } 100% { box-shadow: 0 0 0 26px rgba(139, 123, 255, 0); } }
  .h3 { font-size: 1.5rem; font-weight: 700; }
  aside { display: flex; flex-direction: column; gap: clamp(8px, 1.5vh, 16px); min-width: 0; max-height: 100%; }
  .card { border-radius: 32px; padding: clamp(12px, 2vh, 22px) clamp(18px, 1.6vw, 26px); display: flex; flex-direction: column; gap: clamp(8px, 1.3vh, 14px); }
  .lvl { display: flex; align-items: center; gap: 14px; flex-wrap: wrap; }
  .lvl .muted { font-size: 0.9rem; }
  .sticks { display: grid; grid-template-columns: 1fr 1fr; gap: 18px; }
  .st { display: flex; align-items: center; gap: 16px; }
  .radar { --sz: clamp(84px, 10.4vh, 112px); --tr: calc(var(--sz) * 0.41); position: relative; width: var(--sz); height: var(--sz); flex: none; border-radius: 50%; background: radial-gradient(circle, rgba(255, 255, 255, 0.06) 0 1px, transparent 1.5px) 0 0 / 14px 14px, rgba(8, 10, 22, 0.6); border: 1px solid rgba(255, 255, 255, 0.14); display: grid; place-items: center; }
  .radar::before, .radar::after { content: ''; position: absolute; background: rgba(255, 255, 255, 0.1); }
  .radar::before { left: 50%; top: 8px; bottom: 8px; width: 1px; } .radar::after { top: 50%; left: 8px; right: 8px; height: 1px; }
  .radar i { width: 18px; height: 18px; border-radius: 50%; background: linear-gradient(135deg, #8b7bff, #4fb6ff); box-shadow: 0 0 14px rgba(120, 150, 255, 0.8); z-index: 1; }
  .radar.lit { border-color: #fff; }
  .sv { display: flex; flex-direction: column; gap: 4px; font-variant-numeric: tabular-nums; }
  .sv span { color: var(--dim); font-size: 0.95rem; }
  .sv b { font-size: 1.125rem; white-space: pre; }
  .trg { display: grid; grid-template-columns: 44px 1fr 56px; align-items: center; gap: 14px; }
  .trg span { color: var(--dim); font-weight: 650; }
  .trg i { height: 10px; border-radius: 5px; background: rgba(255, 255, 255, 0.1); overflow: hidden; }
  .trg u { display: block; height: 100%; border-radius: inherit; background: linear-gradient(90deg, #8b7bff, #4fb6ff); }
  .trg b { text-align: right; font-variant-numeric: tabular-nums; }
  .log { display: flex; gap: 8px; flex-wrap: wrap; min-height: 42px; align-content: flex-start; }
  .pill { padding: 7px 15px; border-radius: 18px; font-weight: 650; font-size: 0.95rem; }
  .pill.new { background: linear-gradient(180deg, #fff, rgba(226, 233, 255, 0.82)); color: #0a0c14; }
  .acts { display: flex; gap: 8px; flex-wrap: wrap; margin-top: 2px; }
  .hint { color: var(--dim); font-size: 0.95rem; }
</style>
