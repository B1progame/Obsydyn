<script lang="ts">
  // Weekday by time of day, one cell per two hours. One hue, light to strong: the more play, the stronger.
  // Each cell can be focused and reads out its value in words.
  import { locale, tf } from './lang.svelte'
  import { hrs } from './stats.svelte'
  import { tr } from './lang.svelte'
  let { grid, label }: { grid: number[][]; label: string } = $props()

  let w = $state(640)
  let readout = $state('')
  const L = 46, T = 6, B = 26, gap = 3
  const cw = $derived((Math.max(200, w - L) - gap * 11) / 12)
  const ch = 30
  const H = T + 7 * (ch + gap) + B
  const max = $derived(Math.max(0, ...grid.flat()))
  const day = (i: number) => new Date(2024, 0, 1 + i).toLocaleDateString(locale(), { weekday: 'short' })
  const longDay = (i: number) => new Date(2024, 0, 1 + i).toLocaleDateString(locale(), { weekday: 'long' })
  const hh = (b: number) => String(b * 2).padStart(2, '0') + ':00'
  // five steps of one hue; nothing is the faint base
  const step = (v: number) => (v < 30 || !max ? 0 : Math.min(5, 1 + Math.floor((v / max) * 4.999)))
  const tip = (r: number, c: number) => { const v = grid[r][c]; return tf('{0} {1} to {2}: {3}', longDay(r), hh(c), String((c * 2 + 2) % 24).padStart(2, '0') + ':00', v >= 30 ? hrs(v) : tr('no play')) }
</script>

<div class="hm">
  <div class="ro" class:idle={!readout} aria-live="polite">{readout || tr('Darker means more play')}</div>
  <div class="plot" style:height="{H}px" bind:clientWidth={w} role="group" aria-label={label}>
    <svg width={w} height={H} viewBox="0 0 {w} {H}" aria-hidden="true">
      {#each grid as row, r}
        <text class="yt" x={L - 10} y={T + r * (ch + gap) + ch / 2 + 4} text-anchor="end">{day(r)}</text>
        {#each row as v, c}
          <rect x={L + c * (cw + gap)} y={T + r * (ch + gap)} width={cw} height={ch} rx="6" class="c s{step(v)}" />
        {/each}
      {/each}
      {#each [0, 4, 8, 12, 16, 20] as b}
        <text class="xt" x={L + (b / 2) * (cw + gap)} y={H - 8}>{String(b).padStart(2, '0')}</text>
      {/each}
    </svg>
    {#each grid as row, r}
      {#each row as _, c}
        <button class="hit plain" data-f aria-label={tip(r, c)} style:left="{L + c * (cw + gap)}px" style:top="{T + r * (ch + gap)}px" style:width="{cw}px" style:height="{ch}px"
          onfocus={() => (readout = tip(r, c))} onblur={() => (readout = '')} onmouseenter={() => (readout = tip(r, c))} onmouseleave={() => (readout = '')}></button>
      {/each}
    {/each}
  </div>
  <div class="key" aria-hidden="true"><span>{tr('Less')}</span>{#each [1, 2, 3, 4, 5] as s}<i class="c s{s}"></i>{/each}<span>{tr('More')}</span></div>
</div>

<style>
  .hm { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
  .ro { min-height: 1.5em; font-size: 1.05rem; font-weight: 650; font-variant-numeric: tabular-nums; }
  .ro.idle { color: var(--dim); font-weight: 500; font-size: 0.95rem; }
  .plot { position: relative; width: 100%; }
  svg { position: absolute; inset: 0; overflow: visible; }
  .yt, .xt { fill: var(--dim); font-size: 12.5px; }
  .c.s0 { fill: rgba(255, 255, 255, 0.06); }
  .c.s1 { fill: color-mix(in srgb, var(--ac) 28%, #12141f); }
  .c.s2 { fill: color-mix(in srgb, var(--ac) 46%, #12141f); }
  .c.s3 { fill: color-mix(in srgb, var(--ac) 64%, #12141f); }
  .c.s4 { fill: color-mix(in srgb, var(--ac) 82%, #12141f); }
  .c.s5 { fill: var(--ac); }
  .hit { position: absolute; padding: 0; border: 0; background: transparent; border-radius: 6px; cursor: pointer; }
  .hit:focus { outline: none; box-shadow: 0 0 0 3px #fff; z-index: 2; }
  .hit:hover { box-shadow: 0 0 0 2px rgba(255, 255, 255, 0.6); }
  .key { display: flex; align-items: center; gap: 6px; justify-content: flex-end; color: var(--dim); font-size: 0.85rem; }
  .key i { width: 22px; height: 12px; border-radius: 4px; }
  .key .c.s1 { background: color-mix(in srgb, var(--ac) 28%, #12141f); } .key .c.s2 { background: color-mix(in srgb, var(--ac) 46%, #12141f); }
  .key .c.s3 { background: color-mix(in srgb, var(--ac) 64%, #12141f); } .key .c.s4 { background: color-mix(in srgb, var(--ac) 82%, #12141f); }
  .key .c.s5 { background: var(--ac); }
</style>
