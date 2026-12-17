<script lang="ts">
  // The year as a wave: one thin bar for every day, as tall as you played. The longest run of days in a row is lit
  // and a band of light sweeps along it.
  import { locale } from './lang.svelte'
  import type { Wrap } from './wrapcalc'
  let { w, still = false }: { w: Wrap; still?: boolean } = $props()
  const W = 1640, H = 190, BASE = 170
  const n = $derived(w.grid.length)
  const step = $derived(W / n)
  const max = $derived(Math.max(3600, ...w.grid))
  const from = $derived(w.streak.best ? Math.round((w.streak.from - w.gridStart) / 86400) : -1)
  const to = $derived(from >= 0 ? from + w.streak.best - 1 : -2)
  const bars = $derived(w.grid.map((v, i) => ({ i, x: i * step, h: v >= 60 ? 8 + Math.sqrt(v / max) * (BASE - 8) : 0, run: i >= from && i <= to })))
  const months = $derived(Array.from({ length: 12 }, (_, m) => ({ m, x: Math.round((new Date(w.year, m, 1).getTime() - w.gridStart * 1000) / 86400000) * step, t: new Date(w.year, m, 1).toLocaleDateString(locale(), { month: 'short' }) })))
</script>

<div class="wave" class:still>
  <svg viewBox="0 0 {W} {H + 40}" role="img" aria-label={w.year + ': ' + w.days}>
    <rect class="band" x={from * step - 4} y="0" width={w.streak.best * step + 8} height={H} rx="14" />
    {#each bars as b (b.i)}
      <rect class="bar" class:run={b.run} x={b.x} y={BASE - b.h} width={Math.max(2, step - 1.6)} height={Math.max(3, b.h)} rx="1.4" opacity={b.h ? 1 : 0.35} />
    {/each}
    {#each months as m}<text class="tk" x={m.x} y={H + 28}>{m.t}</text>{/each}
  </svg>
</div>

<style>
  .wave svg { width: 100%; height: auto; display: block; overflow: visible; }
  .bar { fill: rgba(255, 255, 255, 0.28); }
  .bar.run { fill: #fff; }
  .band { fill: color-mix(in srgb, var(--wa) 38%, transparent); stroke: color-mix(in srgb, var(--wa) 80%, transparent); stroke-width: 1.5; transform-box: fill-box; transform-origin: left center; animation: ww-band 1.6s 1.2s cubic-bezier(0.22, 1, 0.36, 1) both; }
  .wave { animation: ww-in 1s 0.7s both; }
  .tk { fill: rgba(244, 246, 251, 0.96); font-size: 22px; font-weight: 560; paint-order: stroke; stroke: rgba(0,0,0,0.7); stroke-width: 4px; }
  @keyframes ww-band { from { transform: scaleX(0); } to { transform: none; } }
  @keyframes ww-in { from { opacity: 0; } to { opacity: 1; } }
  .still, .still .band { animation: none; }
</style>
