<script lang="ts">
  // Live controller test: every button, both sticks, both triggers, rumble.
  import { onMount } from 'svelte'
  import Icon from './Icon.svelte'
  import { app, closeOv, toast } from './state.svelte'
  import { backHandlers } from './nav'
  import { api } from './api'
  import { tp } from './touchpad.svelte'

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
  // the motion sensors of a PlayStation controller: how it is tilted (from gravity) and how fast it turns
  let mo = $state<{ pitch: number; roll: number; turn: number } | null>(null)
  $effect(() => {
    let off: (() => void) | undefined, gone = false
    api.onPadMotion(m => {
      const [x, y, z] = m.accel
      const deg = (r: number) => (r * 180) / Math.PI
      const n = { pitch: deg(Math.atan2(z, Math.hypot(x, y))), roll: deg(Math.atan2(x, Math.hypot(y, z))), turn: Math.hypot(...m.gyro) }
      // smoothed a little so the drawing glides instead of shivering
      mo = mo ? { pitch: mo.pitch + (n.pitch - mo.pitch) * 0.4, roll: mo.roll + (n.roll - mo.roll) * 0.4, turn: n.turn } : n
    }).then(u => { if (gone) u(); else off = u })
    return () => { gone = true; off?.() }
  })

  async function rumble(strong: number, weak: number) {
    // straight to the controller first: the web view's own rumble often never arrives
    if (await api.padRumble(strong, weak, 600).catch(() => false)) return
    const p = [...(navigator.getGamepads?.() ?? [])].find(x => x && x.connected) as any
    const a = p?.vibrationActuator
    if (!a) { toast(on ? 'This controller does not report rumble to the app.' : 'Connect a controller first.'); return }
    a.playEffect('dual-rumble', { duration: 600, strongMagnitude: strong, weakMagnitude: weak })
  }
  const dead = (v: number) => (Math.abs(v) < 0.08 ? 0 : v)
  // the touchpad on the drawing: x 380 to 620, y 176 to 286
  const tx = (v: number) => 386 + v * 228, ty = (v: number) => 182 + v * 98
  const fmt = (v: number) => (dead(v) >= 0 ? ' ' : '') + dead(v).toFixed(2)
</script>

<div class="pt" data-ov>
  <header>
    <div>
      <div class="h1">Controller test</div>
      <div class="sub">Press buttons, move the sticks and pull the triggers. Everything lights up as it reacts.</div>
    </div>
    <div class="who" class:ok={on}><i></i>{on ? name : 'Waiting for a controller'}</div>
  </header>

  <div class="stage">
    <div class="art" class:idle={!on}>
      <svg viewBox="0 0 1000 640" class="pad" aria-hidden="true" style:transform={mo ? `perspective(1600px) rotateX(${Math.max(-40, Math.min(40, mo.pitch))}deg) rotateZ(${Math.max(-40, Math.min(40, -mo.roll))}deg)` : undefined}>
        <defs>
          <linearGradient id="pt-body" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3a4166"/><stop offset="0.55" stop-color="#262b48"/><stop offset="1" stop-color="#171a2e"/></linearGradient>
          <linearGradient id="pt-key" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2f3556"/><stop offset="1" stop-color="#1d2138"/></linearGradient>
          <linearGradient id="pt-fill" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="#8b7bff"/><stop offset="1" stop-color="#4fb6ff"/></linearGradient>
          <clipPath id="pt-lt"><rect x="205" y="52" width="160" height="96" rx="30"/></clipPath>
          <clipPath id="pt-rt"><rect x="635" y="52" width="160" height="96" rx="30"/></clipPath>
        </defs>

{#if ps}
        <!-- triggers -->
        <rect x="205" y="52" width="160" height="96" rx="30" class="k" />
        <rect x="205" y={52 + 96 * (1 - b[6])} width="160" height={96 * b[6]} fill="url(#pt-fill)" clip-path="url(#pt-lt)" />
        <text x="285" y="94" class="lbl">L2</text>
        <rect x="635" y="52" width="160" height="96" rx="30" class="k" />
        <rect x="635" y={52 + 96 * (1 - b[7])} width="160" height={96 * b[7]} fill="url(#pt-fill)" clip-path="url(#pt-rt)" />
        <text x="715" y="94" class="lbl">R2</text>
        <rect x="180" y="128" width="220" height="50" rx="24" class="k" class:lit={lit(4)} />
        <text x="290" y="160" class="lbl" class:dark={lit(4)}>L1</text>
        <rect x="600" y="128" width="220" height="50" rx="24" class="k" class:lit={lit(5)} />
        <text x="710" y="160" class="lbl" class:dark={lit(5)}>R1</text>

        <path class="body" d="M330 166 L670 166 C760 166 822 196 852 266 C882 336 922 446 937 516 C952 586 902 626 852 606 C812 591 772 546 732 506 C702 476 662 461 622 461 L378 461 C338 461 298 476 268 506 C228 546 188 591 148 606 C98 626 48 586 63 516 C78 446 118 336 148 266 C178 196 240 166 330 166 Z" />

        <!-- touchpad: lights when pressed, shows each finger -->
        <rect x="380" y="176" width="240" height="110" rx="20" class="k pad-t" class:lit={lit(17)} />
        {#each tp.points as f, i (i)}{#if f}<circle cx={tx(f[0])} cy={ty(f[1])} r="13" class="finger" />{/if}{/each}
        <!-- create, options, PS, mute -->
        <rect x="342" y="190" width="22" height="40" rx="11" class="k" class:lit={lit(8)} />
        <rect x="636" y="190" width="22" height="40" rx="11" class="k" class:lit={lit(9)} />
        <circle cx="500" cy="326" r="22" class="k guide" class:lit={lit(16)} />
        <rect x="484" y="358" width="32" height="12" rx="6" class="k flat-l" />

        <!-- d-pad, up left -->
        <g transform="translate(270 296)">
          <circle r="64" class="well soft" />
          <rect x="-18" y="-52" width="36" height="40" rx="8" class="k" class:lit={lit(12)} />
          <rect x="-18" y="12" width="36" height="40" rx="8" class="k" class:lit={lit(13)} />
          <rect x="-52" y="-18" width="40" height="36" rx="8" class="k" class:lit={lit(14)} />
          <rect x="12" y="-18" width="40" height="36" rx="8" class="k" class:lit={lit(15)} />
          <rect x="-18" y="-18" width="36" height="36" class="k flat" />
        </g>
        <!-- face buttons with their drawn shapes -->
        <g transform="translate(730 296)">
          <circle r="80" class="well soft" />
          <circle cy="-44" r="27" class="k fb" class:lit-tri={lit(3)} /><path d="M0 -56 L11 -36 L-11 -36 Z" class="sym tri" class:dark={lit(3)} />
          <circle cx="44" r="27" class="k fb" class:lit-cir={lit(1)} /><circle cx="44" r="11" class="sym cir" class:dark={lit(1)} />
          <circle cy="44" r="27" class="k fb" class:lit-crs={lit(0)} /><path d="M-10 34 L10 54 M10 34 L-10 54" class="sym crs" class:dark={lit(0)} />
          <circle cx="-44" r="27" class="k fb" class:lit-sqr={lit(2)} /><rect x="-54" y="-10" width="20" height="20" rx="2" class="sym sqr" class:dark={lit(2)} />
        </g>
        <!-- sticks, both low -->
        {#each [[390, 0, 1, 10], [610, 2, 3, 11]] as [x, ix, iy, bi]}
          <g transform="translate({x} 412)">
            <circle r="58" class="well" />
            <circle cx={dead(ax[ix]) * 22} cy={dead(ax[iy]) * 22} r="38" class="cap" class:lit={lit(bi)} />
            <circle cx={dead(ax[ix]) * 22} cy={dead(ax[iy]) * 22} r="25" class="cap-in" class:lit={lit(bi)} />
          </g>
        {/each}
        {:else}
        <!-- triggers: fill as they are pulled -->
        <rect x="205" y="52" width="160" height="96" rx="30" class="k" />
        <rect x="205" y={52 + 96 * (1 - b[6])} width="160" height={96 * b[6]} fill="url(#pt-fill)" clip-path="url(#pt-lt)" />
        <text x="285" y="94" class="lbl">LT</text>
        <rect x="635" y="52" width="160" height="96" rx="30" class="k" />
        <rect x="635" y={52 + 96 * (1 - b[7])} width="160" height={96 * b[7]} fill="url(#pt-fill)" clip-path="url(#pt-rt)" />
        <text x="715" y="94" class="lbl">RT</text>
        <!-- bumpers -->
        <rect x="180" y="128" width="220" height="50" rx="24" class="k" class:lit={lit(4)} />
        <text x="290" y="160" class="lbl" class:dark={lit(4)}>LB</text>
        <rect x="600" y="128" width="220" height="50" rx="24" class="k" class:lit={lit(5)} />
        <text x="710" y="160" class="lbl" class:dark={lit(5)}>RB</text>

        <!-- body -->
        <path class="body" d="M330 166 L670 166 C760 166 822 196 852 266 C882 336 922 446 937 516 C952 586 902 626 852 606 C812 591 772 546 732 506 C702 476 662 461 622 461 L378 461 C338 461 298 476 268 506 C228 546 188 591 148 606 C98 626 48 586 63 516 C78 446 118 336 148 266 C178 196 240 166 330 166 Z" />

        <!-- centre: view, guide, menu -->
        <rect x="402" y="232" width="52" height="24" rx="12" class="k" class:lit={lit(8)} />
        <circle cx="500" cy="236" r="28" class="k guide" class:lit={lit(16)} />
        <rect x="546" y="232" width="52" height="24" rx="12" class="k" class:lit={lit(9)} />

        <!-- left stick -->
        <g transform="translate(290 300)">
          <circle r="62" class="well" />
          <circle cx={dead(ax[0]) * 24} cy={dead(ax[1]) * 24} r="40" class="cap" class:lit={lit(10)} />
          <circle cx={dead(ax[0]) * 24} cy={dead(ax[1]) * 24} r="26" class="cap-in" class:lit={lit(10)} />
        </g>
        <!-- right stick -->
        <g transform="translate(610 392)">
          <circle r="62" class="well" />
          <circle cx={dead(ax[2]) * 24} cy={dead(ax[3]) * 24} r="40" class="cap" class:lit={lit(11)} />
          <circle cx={dead(ax[2]) * 24} cy={dead(ax[3]) * 24} r="26" class="cap-in" class:lit={lit(11)} />
        </g>

        <!-- d-pad -->
        <g transform="translate(390 392)">
          <circle r="64" class="well soft" />
          <rect x="-18" y="-52" width="36" height="40" rx="8" class="k" class:lit={lit(12)} />
          <rect x="-18" y="12" width="36" height="40" rx="8" class="k" class:lit={lit(13)} />
          <rect x="-52" y="-18" width="40" height="36" rx="8" class="k" class:lit={lit(14)} />
          <rect x="12" y="-18" width="40" height="36" rx="8" class="k" class:lit={lit(15)} />
          <rect x="-18" y="-18" width="36" height="36" class="k flat" />
        </g>

        <!-- face buttons -->
        <g transform="translate(710 300)">
          <circle r="80" class="well soft" />
          <circle cy="-44" r="27" class="k fb" class:lit-y={lit(3)} /><text y="-35" class="fl y" class:dark={lit(3)}>Y</text>
          <circle cy="44" r="27" class="k fb" class:lit-a={lit(0)} /><text y="53" class="fl a" class:dark={lit(0)}>A</text>
          <circle cx="-44" r="27" class="k fb" class:lit-x={lit(2)} /><text x="-44" y="9" class="fl x" class:dark={lit(2)}>X</text>
          <circle cx="44" r="27" class="k fb" class:lit-b={lit(1)} /><text x="44" y="9" class="fl bb" class:dark={lit(1)}>B</text>
        </g>
        {/if}
      </svg>
      {#if !on}
        <div class="wait glass">
          <span class="ring"><Icon name="pad" size={40} /></span>
          <div class="h3">Press any button on your controller</div>
          <div class="muted">Plugged in or paired, it shows up here as soon as it sends a press.</div>
        </div>
      {/if}
    </div>

    <aside>
      <div class="card glass">
        <div class="cap">Sticks</div>
        <div class="sticks">
          {#each [[0, 1, 'Left', 10], [2, 3, 'Right', 11]] as [x, y, l, btn]}
            <div class="st">
              <div class="radar" class:lit={lit(btn as number)}><i style:transform="translate({dead(ax[x as number]) * 46}px, {dead(ax[y as number]) * 46}px)"></i></div>
              <div class="sv"><span>{l}</span><b>{fmt(ax[x as number])}</b><b>{fmt(ax[y as number])}</b></div>
            </div>
          {/each}
        </div>
      </div>
      <div class="card glass">
        <div class="cap">Triggers</div>
        {#each [[6, ps ? 'L2' : 'LT'], [7, ps ? 'R2' : 'RT']] as [i, l]}
          <div class="trg"><span>{l}</span><i><u style:width="{b[i as number] * 100}%"></u></i><b>{Math.round(b[i as number] * 100)}%</b></div>
        {/each}
      </div>
      {#if ps}
        <div class="card glass">
          <div class="cap">Touchpad</div>
          <div class="tpv">{#each tp.points as f, i (i)}<span>{i === 0 ? 'Finger 1' : 'Finger 2'}<b>{f ? `${Math.round(f[0] * 100)} , ${Math.round(f[1] * 100)}` : '-'}</b></span>{/each}</div>
          {#if !tp.kind}<div class="muted">Touch positions need the Obsydyn app; pressing the pad works everywhere.</div>{/if}
        </div>
        <div class="card glass">
          <div class="cap">Motion</div>
          {#if mo}
            <div class="tpv"><span>Tilt forward<b>{Math.round(mo.pitch)}°</b></span><span>Tilt sideways<b>{Math.round(mo.roll)}°</b></span><span>Turning<b>{Math.round(mo.turn)}°/s</b></span></div>
          {:else}<div class="muted">{tp.kind ? 'Move the controller; the drawing follows it.' : 'Motion needs the Obsydyn app.'}</div>{/if}
        </div>
      {/if}
      <div class="card glass">
        <div class="cap">Last presses</div>
        <div class="log">{#each log as l, i (l + i)}<span class="pill" class:new={i === 0}>{l}</span>{:else}<span class="muted">Nothing yet</span>{/each}</div>
      </div>
      <div class="acts">
        <button class="btn" data-f data-default onclick={() => rumble(0.9, 0.2)}><Icon name="bolt" size={22} />Strong rumble</button>
        <button class="btn" data-f onclick={() => rumble(0.2, 0.9)}>Light rumble</button>
        <button class="btn" data-f onclick={() => closeOv('padtest')}><Icon name="check" size={22} />Done</button>
      </div>
      <div class="hint">Hold View and Menu for one second to leave with the controller.</div>
    </aside>
  </div>
</div>

<style>
  .pt { position: absolute; inset: 0; z-index: 95; background: radial-gradient(90% 80% at 32% 45%, #18204a 0%, #0a0d1f 55%, #05060d 100%); display: flex; flex-direction: column; padding: 72px 96px 64px; gap: 24px; animation: in 0.4s var(--ease); }
  @keyframes in { from { opacity: 0; transform: scale(1.02); } }
  header { display: flex; align-items: flex-start; justify-content: space-between; gap: 30px; }
  .h1 { font-size: 3.25rem; }
  .sub { color: var(--dim); font-size: 1.125rem; margin-top: 8px; }
  .who { display: flex; align-items: center; gap: 12px; padding: 12px 22px; border-radius: 26px; background: rgba(255, 255, 255, 0.06); border: 1px solid var(--line); font-size: 1.125rem; font-weight: 600; color: var(--dim); margin-top: 6px; }
  .who i { width: 11px; height: 11px; border-radius: 50%; background: #8a8fa8; animation: blink 1.4s ease-in-out infinite; }
  .who.ok { color: var(--ink); } .who.ok i { background: #4ade80; box-shadow: 0 0 14px #4ade80; animation: none; }
  @keyframes blink { 50% { opacity: 0.3; } }
  .stage { flex: 1; min-height: 0; display: grid; grid-template-columns: 1fr 600px; gap: 56px; align-items: center; }
  .art { position: relative; display: grid; place-items: center; }
  .pad { width: 100%; max-width: 1080px; filter: drop-shadow(0 50px 70px rgba(0, 0, 0, 0.55)); transition: opacity 0.4s, filter 0.4s; }
  .art.idle .pad { opacity: 0.35; filter: grayscale(0.4) drop-shadow(0 50px 70px rgba(0, 0, 0, 0.55)); }
  .body { fill: url(#pt-body); stroke: rgba(255, 255, 255, 0.2); stroke-width: 2; }
  .k { fill: url(#pt-key); stroke: rgba(255, 255, 255, 0.18); stroke-width: 2; transition: fill 0.06s, filter 0.06s; }
  .k.flat { stroke: none; }
  .k.lit { fill: #fff; filter: drop-shadow(0 0 16px rgba(160, 190, 255, 0.9)); }
  .k.guide.lit { fill: #a5b4fc; }
  .fb.lit-a { fill: #4ade80; filter: drop-shadow(0 0 16px #4ade80); }
  .fb.lit-b { fill: #f87171; filter: drop-shadow(0 0 16px #f87171); }
  .fb.lit-x { fill: #60a5fa; filter: drop-shadow(0 0 16px #60a5fa); }
  .fb.lit-y { fill: #fbbf24; filter: drop-shadow(0 0 16px #fbbf24); }
  .pad-t.lit { fill: #dfe6ff; }
  .finger { fill: url(#pt-fill); stroke: #fff; stroke-width: 3; filter: drop-shadow(0 0 10px rgba(120, 150, 255, 0.9)); }
  .flat-l { fill: rgba(255, 255, 255, 0.1); stroke: none; }
  .sym { fill: none; stroke-width: 4; stroke-linecap: round; stroke-linejoin: round; pointer-events: none; }
  .sym.tri { stroke: #34d399; } .sym.cir { stroke: #f87171; } .sym.crs { stroke: #60a5fa; } .sym.sqr { stroke: #f472b6; }
  .sym.dark { stroke: #0a0c14; }
  .fb.lit-tri { fill: #34d399; filter: drop-shadow(0 0 16px #34d399); }
  .fb.lit-cir { fill: #f87171; filter: drop-shadow(0 0 16px #f87171); }
  .fb.lit-crs { fill: #60a5fa; filter: drop-shadow(0 0 16px #60a5fa); }
  .fb.lit-sqr { fill: #f472b6; filter: drop-shadow(0 0 16px #f472b6); }
  .tpv { display: grid; grid-template-columns: repeat(auto-fit, minmax(120px, 1fr)); gap: 10px; }
  .tpv span { display: flex; flex-direction: column; gap: 4px; color: var(--dim); font-size: 0.95rem; }
  .tpv b { color: var(--ink); font-size: 1.125rem; font-variant-numeric: tabular-nums; }
  .lbl { fill: rgba(255, 255, 255, 0.55); font: 700 20px Inter, sans-serif; text-anchor: middle; pointer-events: none; }
  .fl { font: 800 26px Inter, sans-serif; text-anchor: middle; pointer-events: none; }
  .fl.a { fill: #4ade80; } .fl.bb { fill: #f87171; } .fl.x { fill: #60a5fa; } .fl.y { fill: #fbbf24; }
  .lbl.dark, .fl.dark { fill: #0a0c14; }
  .well { fill: #0d1022; stroke: rgba(255, 255, 255, 0.1); stroke-width: 2; }
  .well.soft { fill: rgba(10, 12, 26, 0.45); stroke: rgba(255, 255, 255, 0.05); }
  .cap { fill: #2c3254; stroke: rgba(255, 255, 255, 0.28); stroke-width: 2; transition: fill 0.06s; }
  .cap-in { fill: #22284a; stroke: rgba(255, 255, 255, 0.12); stroke-width: 2; }
  .cap.lit, .cap-in.lit { fill: #fff; }
  .wait { position: absolute; display: flex; flex-direction: column; align-items: center; gap: 12px; padding: 34px 44px; border-radius: 34px; text-align: center; max-width: 560px; }
  .ring { width: 84px; height: 84px; border-radius: 50%; display: grid; place-items: center; background: rgba(139, 123, 255, 0.18); box-shadow: 0 0 0 0 rgba(139, 123, 255, 0.5); animation: ping 2s ease-out infinite; margin-bottom: 6px; }
  @keyframes ping { 0% { box-shadow: 0 0 0 0 rgba(139, 123, 255, 0.45); } 100% { box-shadow: 0 0 0 26px rgba(139, 123, 255, 0); } }
  .h3 { font-size: 1.5rem; font-weight: 700; }
  aside { display: flex; flex-direction: column; gap: 16px; }
  .card { border-radius: 28px; padding: 22px 26px; display: flex; flex-direction: column; gap: 14px; }
  .cap { font-size: 0.85rem; font-weight: 700; letter-spacing: 0.14em; text-transform: uppercase; color: var(--faint); }
  .sticks { display: grid; grid-template-columns: 1fr 1fr; gap: 18px; }
  .st { display: flex; align-items: center; gap: 16px; }
  .radar { position: relative; width: 112px; height: 112px; flex: none; border-radius: 50%; background: radial-gradient(circle, rgba(255, 255, 255, 0.06) 0 1px, transparent 1.5px) 0 0 / 14px 14px, rgba(8, 10, 22, 0.6); border: 1px solid rgba(255, 255, 255, 0.14); display: grid; place-items: center; }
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
  .pill { padding: 7px 15px; border-radius: 16px; background: rgba(255, 255, 255, 0.1); font-weight: 650; font-size: 0.95rem; }
  .pill.new { background: #fff; color: #0a0c14; }
  .acts { display: flex; gap: 12px; flex-wrap: wrap; margin-top: 4px; }
  .hint { color: var(--faint); font-size: 0.95rem; }
</style>
