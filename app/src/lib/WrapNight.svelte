<script lang="ts">
  // The longest session as a line through the hours: the day's clock on a track, the nights shaded darker, and the
  // session drawn from the minute it began to the minute it ended. When it ran past midnight, midnight is marked.
  import { clock, hourLabel } from './wrapfmt'
  import { locale } from './lang.svelte'
  let { start, end, still = false }: { start: number; end: number; still?: boolean } = $props()
  const HOUR = 3600
  /** local hour start at or before t */
  const floorH = (t: number) => { const d = new Date(t * 1000); d.setMinutes(0, 0, 0); return d.getTime() / 1000 }
  const axis = $derived.by(() => {
    let a = floorH(start) - 2 * HOUR, b = floorH(end) + 3 * HOUR
    while (b - a < 10 * HOUR) { a -= HOUR; b += HOUR }
    const span = b - a, hours = Math.round(span / HOUR)
    const step = hours <= 10 ? 1 : hours <= 18 ? 2 : 3
    const segs: { x: number; w: number; night: boolean }[] = []
    const ticks: { x: number; label: string; mid: boolean; edge: string }[] = []
    let mid = -1
    for (let t = a; t <= b; t += HOUR) {
      const h = new Date(t * 1000).getHours()
      const x = ((t - a) / span) * 100
      if (t < b) segs.push({ x, w: (HOUR / span) * 100, night: h >= 22 || h < 5 })
      if (h === 0 && t < b) mid = x
      if (h % step === 0 || h === 0) ticks.push({ x, label: hourLabel(h), mid: h === 0, edge: x < 0.5 ? "l" : x > 99.5 ? "r" : "" })
    }
    return { a, b, span, segs, ticks, mid }
  })
  const x0 = $derived(((start - axis.a) / axis.span) * 100), x1 = $derived(((end - axis.a) / axis.span) * 100)
  const crosses = $derived(new Date(start * 1000).getDate() !== new Date(end * 1000).getDate())
  const nextDay = $derived(new Date(end * 1000).toLocaleDateString(locale(), { weekday: 'long' }))
</script>

<div class="night" class:still>
  <div class="track" aria-hidden="true">
    {#each axis.segs as s}<i class="sg" class:night={s.night} style:left="{s.x}%" style:width="{s.w}%"></i>{/each}
    {#if axis.mid >= 0}<i class="mid" style:left="{axis.mid}%"></i>{/if}
    <i class="beam" style:left="{x0}%" style:width="{Math.max(0.6, x1 - x0)}%"></i>
  </div>
  <i class="dot s" style:left="{x0}%"></i>
  <i class="dot e" style:left="{x1}%"></i>
  <div class="tix" aria-hidden="true">{#each axis.ticks as t}<span class:zero={t.mid} class:el={t.edge === "l"} class:er={t.edge === "r"} style:left="{t.x}%">{t.label}</span>{/each}</div>
  <span class="when s" style:left="{x0}%">{clock(start)}</span>
  <span class="when e" style:left="{x1}%">{clock(end)}{#if crosses}<em>{nextDay}</em>{/if}</span>
</div>

<style>
  .night { position: relative; width: 100%; height: 250px; }
  .track { position: absolute; left: 0; right: 0; top: 74px; height: 120px; border-radius: 40px; overflow: hidden; background: rgba(255, 255, 255, 0.07); box-shadow: inset 0 0 0 1.5px rgba(255, 255, 255, 0.16); }
  .sg { position: absolute; top: 0; bottom: 0; }
  .sg.night { background: rgba(6, 8, 24, 0.62); }
  .mid { position: absolute; top: 0; bottom: 0; width: 2px; background: rgba(255, 255, 255, 0.38); }
  .beam { position: absolute; top: 50px; height: 20px; border-radius: 10px; background: linear-gradient(90deg, #fff, var(--wa)); box-shadow: 0 0 38px color-mix(in srgb, var(--wa) 80%, transparent); transform-origin: left center; animation: wn-beam 1.8s 0.9s cubic-bezier(0.22, 1, 0.36, 1) both; }
  .dot { position: absolute; top: 134px; width: 40px; height: 40px; margin: -20px 0 0 -20px; border-radius: 50%; background: #fff; box-shadow: 0 0 0 8px color-mix(in srgb, var(--wa) 40%, transparent), 0 0 34px var(--wa); animation: wn-dot 0.8s cubic-bezier(0.22, 1, 0.36, 1) both; }
  .dot.s { animation-delay: 0.8s; }
  .dot.e { animation-delay: 2.4s; }
  .tix { position: absolute; left: 0; right: 0; top: 210px; height: 30px; }
  .tix span { position: absolute; transform: translateX(-50%); font-size: 22px; font-weight: 620; color: #fff; white-space: nowrap; text-shadow: 0 0 6px #000, 0 0 14px rgba(0,0,0,0.9), 0 1px 3px #000; }
  .tix span.el { transform: none; } .tix span.er { transform: translateX(-100%); }
  .tix span.zero { color: #fff; font-weight: 750; }
  .when { position: absolute; top: 0; transform: translateX(-50%); font-size: 40px; font-weight: 780; letter-spacing: -0.02em; white-space: nowrap; display: flex; flex-direction: column; align-items: center; line-height: 1.05; animation: wn-fade 0.8s both; }
  .when.s { animation-delay: 1s; } .when.e { animation-delay: 2.5s; }
  .when em { font-style: normal; font-size: 22px; font-weight: 620; color: #fff; text-shadow: 0 0 6px #000, 0 0 14px rgba(0,0,0,0.9); margin-top: 4px; }
  @keyframes wn-beam { from { transform: scaleX(0); } to { transform: none; } }
  @keyframes wn-dot { from { opacity: 0; transform: scale(0.3); } to { opacity: 1; transform: none; } }
  @keyframes wn-fade { from { opacity: 0; } to { opacity: 1; } }
  .still .beam, .still .dot, .still .when { animation: none; }
</style>
