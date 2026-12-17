<script lang="ts">
  // The year as small lights: one for every day, lit by how long you played, grouped by month. The single best day
  // wears a ring. Each month is its own layer that fades in, so the build-up only moves transform and opacity.
  import { locale } from './lang.svelte'
  import type { Wrap } from './wrapcalc'
  let { w, acc, still = false }: { w: Wrap; acc: string; still?: boolean } = $props()
  const CELL = 18, GAP = 5, P = CELL + GAP, MG = 26, WIDTH = 1640
  const mname = (m: number) => new Date(w.year, m, 1).toLocaleDateString(locale(), { month: 'short' })
  const best = $derived(w.bestDayOfYear ? Math.round((w.bestDayOfYear.at - w.gridStart) / 86400) : -1)
  const blocks = $derived.by(() => {
    const used = w.grid.filter(v => v >= 60).sort((a, b) => a - b)
    const q = (p: number) => used[Math.min(used.length - 1, Math.floor(used.length * p))] ?? 0
    const [q1, q2, q3] = [q(0.25), q(0.5), q(0.75)]
    let day = 0
    return Array.from({ length: 12 }, (_, m) => {
      const n = new Date(w.year, m + 1, 0).getDate(), off = (new Date(w.year, m, 1).getDay() + 6) % 7
      const cells = Array.from({ length: n }, (_, d) => {
        const i = day + d, v = w.grid[i] ?? 0
        return { x: Math.floor((off + d) / 7) * P, y: ((off + d) % 7) * P, lv: v < 60 ? 0 : v <= q1 ? 1 : v <= q2 ? 2 : v <= q3 ? 3 : 4, best: i === best }
      })
      day += n
      return { m, cols: Math.floor((off + n - 1) / 7) + 1, cells, on: w.months[m] >= 60 }
    })
  })
  const A = [0.07, 0.3, 0.5, 0.74, 1]
  // one scale for all twelve months, so every light is the same size and the labels line up
  const k = $derived(Math.min(1.25, (WIDTH - 11 * MG) / blocks.reduce((n, b) => n + b.cols * P - GAP, 0)))
</script>

<div class="lights" role="img" aria-label={w.year + ': ' + w.days}>
  {#each blocks as b (b.m)}
    <div class="mb" class:still style:--i={b.m} style:width="{(b.cols * P - GAP) * k}px">
      <svg viewBox="0 0 {b.cols * P - GAP} {7 * P - GAP}" aria-hidden="true">
        {#each b.cells as c}
          {#if c.lv === 4}<rect x={c.x - 3} y={c.y - 3} width={CELL + 6} height={CELL + 6} rx="9" fill={acc} fill-opacity="0.22" />{/if}
          <rect x={c.x} y={c.y} width={CELL} height={CELL} rx="5.5" fill={c.lv ? acc : '#fff'} fill-opacity={A[c.lv]} />
          {#if c.best}<rect x={c.x - 3} y={c.y - 3} width={CELL + 6} height={CELL + 6} rx="9" fill="none" stroke="#fff" stroke-width="2" />{/if}
        {/each}
      </svg>
      <span class="ml" class:on={b.on}>{mname(b.m)}</span>
    </div>
  {/each}
</div>

<style>
  .lights { display: flex; gap: 26px; align-items: flex-start; width: 100%; }
  .mb { flex: none; display: flex; flex-direction: column; gap: 14px; animation: wl-in 1s calc(var(--i) * 85ms + 700ms) cubic-bezier(0.22, 1, 0.36, 1) both; }
  .mb svg { display: block; width: 100%; height: auto; overflow: visible; }
  .ml { font-size: 22px; font-weight: 560; color: rgba(244, 246, 251, 0.92); white-space: nowrap; text-shadow: 0 0 10px rgba(0,0,0,0.95), 0 1px 3px rgba(0,0,0,0.9); }
  .ml.on { color: rgba(244, 246, 251, 0.92); }
  @keyframes wl-in { from { opacity: 0; transform: translate3d(0, 26px, 0) scale(0.97); } to { opacity: 1; transform: none; } }
  .still { animation: none; }
</style>
