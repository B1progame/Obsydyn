<script lang="ts">
  // Live controller test: every button, both sticks, both triggers, rumble.
  import { onMount } from 'svelte'
  import Icon from './Icon.svelte'
  import { app, closeOv, toast } from './state.svelte'
  import { backHandlers } from './nav'

  let name = $state('')
  let on = $state(false)
  let b = $state<number[]>(Array(17).fill(0))
  let ax = $state<number[]>([0, 0, 0, 0])
  let log = $state<string[]>([])
  let hold = 0
  const NAMES = ['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'Select', 'Start', 'L3', 'R3', 'Up', 'Down', 'Left', 'Right', 'Guide']
  let prev: number[] = Array(17).fill(0)
  const lit = (i: number) => b[i] > 0.5

  onMount(() => {
    app.padTest = true
    let raf = 0, t0 = performance.now()
    const loop = (t: number) => {
      const p = [...(navigator.getGamepads?.() ?? [])].find(x => x && x.connected)
      if (p) {
        on = true; name = p.id.replace(/\(.*\)/, '').trim().slice(0, 48)
        const nb = NAMES.map((_, i) => (p.buttons[i]?.value ?? 0))
        nb.forEach((v, i) => { if (v > 0.5 && prev[i] <= 0.5) log = [NAMES[i], ...log].slice(0, 8) })
        prev = nb; b = nb; ax = [p.axes[0] ?? 0, p.axes[1] ?? 0, p.axes[2] ?? 0, p.axes[3] ?? 0]
        if (nb[8] > 0.5 && nb[9] > 0.5) { hold += t - t0; if (hold > 1000) { closeOv('padtest'); return } } else hold = 0
      } else on = false
      t0 = t; raf = requestAnimationFrame(loop)
    }
    raf = requestAnimationFrame(loop)
    return () => { cancelAnimationFrame(raf); app.padTest = false }
  })
  $effect(() => { backHandlers.padtest = () => closeOv('padtest'); return () => { delete backHandlers.padtest } })

  async function rumble(strong: number, weak: number) {
    const p = [...(navigator.getGamepads?.() ?? [])].find(x => x && x.connected) as any
    const a = p?.vibrationActuator
    if (!a) { toast(on ? 'This controller does not report rumble to the app.' : 'Connect a controller first.'); return }
    a.playEffect('dual-rumble', { duration: 600, strongMagnitude: strong, weakMagnitude: weak })
  }
  const dead = (v: number) => (Math.abs(v) < 0.08 ? 0 : v)
</script>

<div class="pt" data-ov>
  <div class="top">
    <div class="h1">Controller test</div>
    <div class="who" class:ok={on}><i></i>{on ? name : 'No controller found. Press any button on it.'}</div>
  </div>

  <svg viewBox="0 0 900 520" class="pad" aria-hidden="true">
    <defs>
      <linearGradient id="bd" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3b4263"/><stop offset="1" stop-color="#171a2c"/></linearGradient>
    </defs>
    <!-- triggers and bumpers -->
    <rect x="150" y="30" width="150" height="46" rx="20" class="k" class:lit={lit(6)} style:opacity={0.55 + b[6] * 0.45}/>
    <rect x="600" y="30" width="150" height="46" rx="20" class="k" class:lit={lit(7)} style:opacity={0.55 + b[7] * 0.45}/>
    <rect x="130" y="92" width="190" height="34" rx="17" class="k" class:lit={lit(4)}/>
    <rect x="580" y="92" width="190" height="34" rx="17" class="k" class:lit={lit(5)}/>
    <!-- body -->
    <path d="M250 135h400c70 0 110 40 140 130l50 170c14 48-40 78-80 48l-120-96c-18-14-40-22-62-22H322c-22 0-44 8-62 22L140 483c-40 30-94 0-80-48l50-170c30-90 70-130 140-130z" fill="url(#bd)" stroke="rgba(255,255,255,.22)" stroke-width="2"/>
    <!-- d-pad -->
    <g transform="translate(250 290)">
      <rect x="-22" y="-62" width="44" height="46" rx="10" class="k" class:lit={lit(12)}/>
      <rect x="-22" y="16" width="44" height="46" rx="10" class="k" class:lit={lit(13)}/>
      <rect x="-62" y="-22" width="46" height="44" rx="10" class="k" class:lit={lit(14)}/>
      <rect x="16" y="-22" width="46" height="44" rx="10" class="k" class:lit={lit(15)}/>
    </g>
    <!-- face buttons -->
    <g transform="translate(650 290)">
      <circle cx="0" cy="-52" r="26" class="k fb y" class:lit={lit(3)}/><text x="0" y="-44" class="t">Y</text>
      <circle cx="0" cy="52" r="26" class="k fb a" class:lit={lit(0)}/><text x="0" y="60" class="t">A</text>
      <circle cx="-52" cy="0" r="26" class="k fb x" class:lit={lit(2)}/><text x="-52" y="8" class="t">X</text>
      <circle cx="52" cy="0" r="26" class="k fb bb" class:lit={lit(1)}/><text x="52" y="8" class="t">B</text>
    </g>
    <!-- centre -->
    <circle cx="450" cy="215" r="22" class="k" class:lit={lit(16)}/>
    <rect x="370" y="205" width="46" height="20" rx="10" class="k" class:lit={lit(8)}/>
    <rect x="484" y="205" width="46" height="20" rx="10" class="k" class:lit={lit(9)}/>
    <!-- sticks -->
    <g transform="translate(340 390)"><circle r="62" class="well"/><circle r="62" class="ring" class:lit={lit(10)}/><circle cx={dead(ax[0]) * 34} cy={dead(ax[1]) * 34} r="30" class="cap" class:lit={lit(10)}/></g>
    <g transform="translate(560 390)"><circle r="62" class="well"/><circle r="62" class="ring" class:lit={lit(11)}/><circle cx={dead(ax[2]) * 34} cy={dead(ax[3]) * 34} r="30" class="cap" class:lit={lit(11)}/></g>
  </svg>

  <div class="side">
    <div class="box glass">
      <div class="eyebrow">Sticks and triggers</div>
      <div class="num"><span>Left</span><b>{dead(ax[0]).toFixed(2)}</b><b>{dead(ax[1]).toFixed(2)}</b></div>
      <div class="num"><span>Right</span><b>{dead(ax[2]).toFixed(2)}</b><b>{dead(ax[3]).toFixed(2)}</b></div>
      <div class="trg"><span>LT</span><i><u style:width="{b[6] * 100}%"></u></i></div>
      <div class="trg"><span>RT</span><i><u style:width="{b[7] * 100}%"></u></i></div>
    </div>
    <div class="box glass">
      <div class="eyebrow">Last presses</div>
      <div class="log">{#each log as l, i (l + i)}<span class="pill">{l}</span>{:else}<span class="muted">Nothing yet</span>{/each}</div>
    </div>
    <div class="acts">
      <button class="btn" data-f data-default onclick={() => rumble(0.9, 0.2)}><Icon name="bolt" size={24} />Strong rumble</button>
      <button class="btn" data-f onclick={() => rumble(0.2, 0.9)}>Light rumble</button>
      <button class="btn" data-f onclick={() => closeOv('padtest')}><Icon name="check" size={24} />Done</button>
    </div>
    <div class="muted hint">Hold Select and Start for one second to leave with the controller.</div>
  </div>
</div>

<style>
  .pt { position: absolute; inset: 0; z-index: 95; background: radial-gradient(110% 90% at 30% 20%, #141a36, #05060d); display: grid; grid-template-columns: 1100px 1fr; align-content: center; padding: 0 96px; gap: 40px; animation: in 0.4s var(--ease); }
  @keyframes in { from { opacity: 0; transform: scale(1.02); } }
  .top { grid-column: 1 / -1; position: absolute; left: 96px; top: 70px; right: 96px; display: flex; align-items: center; justify-content: space-between; }
  .h1 { font-size: 3.5rem; }
  .who { display: flex; align-items: center; gap: 12px; font-size: 1.25rem; color: var(--dim); } .who i { width: 12px; height: 12px; border-radius: 50%; background: #666; } .who.ok { color: var(--ink); } .who.ok i { background: #4ade80; box-shadow: 0 0 14px #4ade80; }
  .pad { width: 1100px; margin-top: 90px; filter: drop-shadow(0 40px 60px rgba(0, 0, 0, 0.6)); }
  .k { fill: #262b46; stroke: rgba(255, 255, 255, 0.2); stroke-width: 2; transition: fill 0.06s, filter 0.06s; }
  .k.lit { fill: #fff; filter: drop-shadow(0 0 14px rgba(160, 190, 255, 0.9)); }
  .fb.a.lit { fill: #4ade80; } .fb.bb.lit { fill: #f87171; } .fb.x.lit { fill: #60a5fa; } .fb.y.lit { fill: #fbbf24; }
  .t { fill: rgba(255, 255, 255, 0.6); font: 700 22px Inter, sans-serif; text-anchor: middle; pointer-events: none; }
  .well { fill: #0d1020; stroke: rgba(255, 255, 255, 0.14); stroke-width: 2; }
  .ring { fill: none; stroke: transparent; stroke-width: 4; } .ring.lit { stroke: #fff; }
  .cap { fill: #3a4166; stroke: rgba(255, 255, 255, 0.35); stroke-width: 2; } .cap.lit { fill: #fff; }
  .side { display: flex; flex-direction: column; gap: 18px; margin-top: 90px; }
  .box { border-radius: 30px; padding: 24px 28px; display: flex; flex-direction: column; gap: 12px; }
  .num { display: flex; gap: 16px; align-items: center; font-size: 1.1875rem; font-variant-numeric: tabular-nums; } .num span { width: 70px; color: var(--dim); } .num b { width: 80px; }
  .trg { display: flex; align-items: center; gap: 16px; } .trg span { width: 70px; color: var(--dim); } .trg i { flex: 1; height: 10px; border-radius: 5px; background: rgba(255, 255, 255, 0.14); overflow: hidden; } .trg u { display: block; height: 100%; background: linear-gradient(90deg, var(--ac), var(--ac2)); }
  .log { display: flex; gap: 8px; flex-wrap: wrap; min-height: 42px; }
  .pill { padding: 8px 16px; border-radius: 18px; background: rgba(255, 255, 255, 0.14); font-weight: 650; }
  .acts { display: flex; gap: 12px; flex-wrap: wrap; }
  .hint { font-size: 1rem; }
</style>
