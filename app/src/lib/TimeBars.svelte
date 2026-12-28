<script lang="ts">
  // Calm bars for play time: one bar per day or week, the running one in the accent. A scale on the left (0, half, top), the
  // day or week under every bar, and a short mark where a day's limit is. Values are shown above the bars when there is
  // room (few bars) or only for the highest one and the running one (many bars).
  import { tr, tf } from './lang.svelte'
  import { span } from './pcapps.svelte'
  export type Bar = { label: string; secs: number; limit?: number | null; cur?: boolean; name?: string }
  let { bars, height = 190, dense = false, hint = '' }: { bars: Bar[]; height?: number; dense?: boolean; hint?: string } = $props()
  const peak = $derived.by(() => { const m = Math.max(3600, ...bars.map(b => b.secs), ...bars.map(b => b.limit ?? 0)); return m > 7200 ? Math.ceil(m / 7200) * 7200 : Math.ceil(m / 3600) * 3600 })
  const top = $derived(Math.max(...bars.map(b => b.secs)))
  const dur = (s: number) => span(s) || tf('{0} min', 0)
  const hours = (s: number) => tf('{0} h', Math.round(s / 3600))
  const hasLimit = $derived(bars.some(b => b.limit))
</script>

<div class="plot" class:dense style:--h="{height}px">
  <div class="axis" aria-hidden="true">
    <span class="av"></span>
    <div class="ay"><b style:bottom="100%">{hours(peak)}</b><b style:bottom="50%">{peak % 7200 === 0 ? hours(peak / 2) : ''}</b><b style:bottom="0">0</b></div>
    <span class="ad"></span>
  </div>
  <div class="tb" role="list" aria-label={hint}>
    {#each bars as b}
      <div class="col" role="listitem" aria-label="{b.name ?? b.label}: {dur(b.secs)}">
        <span class="v" class:on={b.cur}>{b.secs && (!dense || b.secs === top || b.cur) ? dur(b.secs) : ''}</span>
        <div class="well">
          <i class:cur={b.cur} class:z={!b.secs} style:height="{Math.max(b.secs ? 4 : 2, (b.secs / peak) * 100)}%"></i>
          {#if b.limit}<u style:bottom="{(b.limit / peak) * 100}%"></u>{/if}
        </div>
        <span class="d" class:cur={b.cur}>{b.label}</span>
      </div>
    {/each}
  </div>
</div>
{#if hasLimit}<div class="key"><u></u>{tr('Limit')}</div>{/if}

<style>
  .plot { display: flex; gap: 12px; align-items: stretch; }
  .axis { width: 44px; flex: none; display: flex; flex-direction: column; gap: 8px; }
  .av, .ad { min-height: 1.3em; }
  .ay { position: relative; height: var(--h); }
  .ay b { position: absolute; right: 0; transform: translateY(50%); font-size: 0.875rem; font-weight: 600; color: var(--dim); font-variant-numeric: tabular-nums; white-space: nowrap; }
  .tb { flex: 1; min-width: 0; display: flex; gap: 14px; align-items: stretch; }
  .dense .tb { gap: 5px; }
  .col { flex: 1 1 0; min-width: 0; display: flex; flex-direction: column; align-items: center; gap: 8px; }
  .well { position: relative; width: 100%; height: var(--h); display: flex; align-items: flex-end; justify-content: center; background: linear-gradient(rgba(255, 255, 255, 0.06), rgba(255, 255, 255, 0.06)) 0 0 / 100% 1px no-repeat, linear-gradient(rgba(255, 255, 255, 0.06), rgba(255, 255, 255, 0.06)) 0 50% / 100% 1px no-repeat, linear-gradient(rgba(255, 255, 255, 0.12), rgba(255, 255, 255, 0.12)) 0 100% / 100% 1px no-repeat; }
  i { display: block; width: 100%; max-width: 76px; border-radius: 14px 14px 5px 5px; background: rgba(255, 255, 255, 0.2); transition: height 0.5s var(--ease); }
  .dense i { max-width: 20px; border-radius: 7px 7px 3px 3px; }
  i.cur { background: var(--ac); box-shadow: 0 8px 28px color-mix(in srgb, var(--ac) 45%, transparent); }
  i.z { background: rgba(255, 255, 255, 0.08); }
  u { position: absolute; left: 14%; right: 14%; height: 3px; border-radius: 3px; background: rgba(255, 255, 255, 0.85); box-shadow: 0 0 0 1px rgba(0, 0, 0, 0.35); pointer-events: none; }
  .dense u { left: 0; right: 0; }
  .v { font-size: 0.9375rem; font-weight: 650; color: var(--ink); min-height: 1.3em; font-variant-numeric: tabular-nums; white-space: nowrap; }
  .v.on { color: color-mix(in srgb, var(--ac) 55%, #fff); }
  .d { font-size: 0.9375rem; color: var(--dim); white-space: nowrap; min-height: 1.3em; }
  .d.cur { color: var(--ink); font-weight: 700; }
  .key { display: flex; align-items: center; gap: 10px; font-size: 0.9375rem; color: var(--dim); padding-left: 56px; }
  .key u { position: static; width: 26px; left: auto; right: auto; }
  @media (prefers-reduced-motion: reduce) { i { transition: none; } }
</style>
