<script lang="ts">
  // One small chart drawn in SVG: bars (one per slot), bars placed on a time axis, or a line with markers.
  // Every mark has a focusable hit button over it (data-f), so keys and the pad step through the values;
  // the focused (or hovered) value is read out above the chart, in text, not only in colour.
  import { niceMax, type Item } from './stats.svelte'
  let { kind = 'bar', items, unit = 'time', height = 240, idle = '', label, domain, ticks = [], yTop }: {
    kind?: 'bar' | 'time' | 'line'
    items: Item[]
    unit?: 'time' | 'count'
    height?: number
    /** the readout while nothing is focused */
    idle?: string
    label: string
    /** time kinds: left and right end of the axis (Unix seconds) */
    domain?: [number, number]
    ticks?: { at: number; label: string }[]
    yTop?: number
  } = $props()

  let w = $state(640)
  let readout = $state('')
  const L = 52, R = 10, T = 12, B = 30
  const iw = $derived(Math.max(100, w - L - R))
  const ih = $derived(height - T - B)

  const top = $derived(Math.max(0, yTop ?? 0, ...items.map(i => i.v)))
  // seconds are drawn in minutes or hours, counts as they are
  const div = $derived(unit === 'time' ? (top >= 7200 ? 3600 : 60) : 1)
  const suffix = $derived(unit === 'time' ? (div === 3600 ? ' h' : ' min') : '')
  const nice = $derived(niceMax(top / div))
  const yOf = (v: number) => T + ih - (v / div / nice.max) * ih
  const gridLines = $derived(Array.from({ length: Math.round(nice.max / nice.step) + 1 }, (_, i) => i * nice.step))
  const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1)) + suffix

  const slot = $derived(iw / Math.max(1, items.length))
  const bw = $derived(Math.min(34, Math.max(5, slot * 0.66)))
  const t0 = $derived(domain?.[0] ?? 0)
  const span = $derived(Math.max(1, (domain?.[1] ?? 1) - t0))
  const xOf = (i: number, it: Item) => (kind === 'bar' ? L + slot * i + slot / 2 : L + (((it.at ?? 0) - t0) / span) * iw)
  const pts = $derived(items.map((it, i) => ({ it, x: xOf(i, it), y: yOf(it.v) })))
  // a bar with a 4px rounded top end, flat on the baseline
  function barPath(x: number, y: number, bw: number, base: number) {
    const h = base - y
    if (h <= 0.5) return ''
    const r = Math.min(4, h, bw / 2)
    return `M${x - bw / 2},${base} V${y + r} Q${x - bw / 2},${y} ${x - bw / 2 + r},${y} H${x + bw / 2 - r} Q${x + bw / 2},${y} ${x + bw / 2},${y + r} V${base} Z`
  }
  const base = $derived(T + ih)
  const line = $derived(pts.map((p, i) => `${i ? 'L' : 'M'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' '))
  const area = $derived(pts.length ? `${line} L${pts[pts.length - 1].x.toFixed(1)},${base} L${pts[0].x.toFixed(1)},${base} Z` : '')
  const show = (s: string) => (readout = s)
</script>

<div class="ch">
  <div class="ro" class:idle={!readout} aria-live="polite">{readout || idle}</div>
  <div class="plot" style:height="{height}px" bind:clientWidth={w} role="group" aria-label={label}>
    <svg width={w} height={height} viewBox="0 0 {w} {height}" aria-hidden="true">
      {#each gridLines as g}
        <line class="grid" class:zero={g === 0} x1={L} x2={w - R} y1={yOf(g * div)} y2={yOf(g * div)} />
        <text class="yt" x={L - 10} y={yOf(g * div) + 4} text-anchor="end">{fmt(g)}</text>
      {/each}
      {#if kind === 'bar'}
        {#each pts as p, i}
          {#if p.it.tick}<text class="xt" x={p.x} y={height - 9} text-anchor="middle">{p.it.tick}</text>{/if}
          <path class="bar" d={barPath(p.x, p.y, bw, base)} />
        {/each}
      {:else}
        {#each ticks as t}
          <text class="xt" x={L + ((t.at - t0) / span) * iw} y={height - 9} text-anchor="middle">{t.label}</text>
        {/each}
        {#if kind === 'time'}
          {#each pts as p}<path class="bar" d={barPath(p.x, p.y, 5, base)} />{/each}
        {:else if pts.length}
          <path class="area" d={area} />
          <path class="ln" d={line} />
          {#each pts as p}<circle class="dot" cx={p.x} cy={p.y} r="4.5" />{/each}
        {/if}
      {/if}
    </svg>
    {#each pts as p}
      <button class="hit plain" data-f aria-label={p.it.tip}
        style:left="{kind === 'bar' ? p.x - slot / 2 : p.x - 9}px" style:width="{kind === 'bar' ? slot : 18}px" style:top="{T}px" style:height="{ih}px"
        onfocus={() => show(p.it.tip)} onblur={() => show('')} onmouseenter={() => show(p.it.tip)} onmouseleave={() => show('')}></button>
    {/each}
  </div>
</div>

<style>
  .ch { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
  .ro { min-height: 1.5em; font-size: 1.05rem; font-weight: 650; color: var(--ink); font-variant-numeric: tabular-nums; }
  .ro.idle { color: var(--dim); font-weight: 500; font-size: 0.95rem; }
  .plot { position: relative; width: 100%; }
  svg { position: absolute; inset: 0; overflow: visible; }
  .grid { stroke: rgba(255, 255, 255, 0.09); stroke-width: 1; }
  .grid.zero { stroke: rgba(255, 255, 255, 0.26); }
  .yt, .xt { fill: var(--dim); font-size: 12.5px; font-variant-numeric: tabular-nums; }
  .bar { fill: var(--ac); }
  .ln { fill: none; stroke: var(--ac); stroke-width: 2; stroke-linejoin: round; }
  .area { fill: color-mix(in srgb, var(--ac) 14%, transparent); stroke: none; }
  .dot { fill: var(--ac); stroke: #0b0d16; stroke-width: 2; }
  .hit { position: absolute; padding: 0; border: 0; background: transparent; border-radius: 6px; cursor: pointer; }
  .hit:focus { outline: none; background: rgba(255, 255, 255, 0.1); box-shadow: inset 0 0 0 2px #fff; }
  .hit:hover { background: rgba(255, 255, 255, 0.07); }
</style>
