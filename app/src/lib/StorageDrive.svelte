<script lang="ts">
  // One drive: used space split into games, everything else, and the free rest.
  import Icon from './Icon.svelte'
  import { tr, tf } from './lang.svelte'
  import type { DriveInfo, GameSize } from './api'
  import { driveUse, gb } from './storage-calc'
  let { d, games, compact = false }: { d: DriveInfo; games: GameSize[]; compact?: boolean } = $props()
  const u = $derived(driveUse(d, games))
  const pct = (n: number) => (d.total > 0 ? (n / d.total) * 100 : 0)
  const usedPct = $derived(d.total > 0 ? (d.total - d.free) / d.total : 0)
</script>

<div class="drive lg-inset quiet" class:compact>
  <div class="dt">
    <span class="dm"><Icon name="drive" size={compact ? 22 : 26} /></span>
    <div class="dn"><b>{d.label ? tr(d.label) : d.mount}</b><small>{d.label ? d.mount : d.name}</small></div>
    <span class="pct" class:full={usedPct > 0.9}>{Math.round(usedPct * 100)}%</span>
  </div>
  <div class="bar" role="img" aria-label={tf('{0} used, {1} free of {2}', gb(d.total - d.free), gb(d.free), gb(d.total))}>
    <i class="g" style:width="{pct(u.games)}%"></i><i class="r" style:width="{pct(u.rest)}%"></i>
  </div>
  <div class="dl">
    <span><i class="k g"></i>{tf('Games {0}', gb(u.games))}{u.partial ? ' +' : ''}</span>
    <span><i class="k r"></i>{tf('Everything else {0}', gb(u.rest))}</span>
    <span><i class="k f"></i>{tf('{0} free of {1}', gb(d.free), gb(d.total))}</span>
  </div>
</div>

<style>
  .drive { padding: 22px 28px; border-radius: 30px; display: flex; flex-direction: column; gap: 14px; min-width: 0; }
  .drive.compact { padding: 16px 22px; border-radius: 26px; gap: 10px; }
  .dt { display: flex; align-items: center; gap: 16px; }
  .dm { width: 48px; height: 48px; border-radius: 16px; display: grid; place-items: center; background: rgba(255, 255, 255, 0.09); flex: none; }
  .compact .dm { width: 40px; height: 40px; border-radius: 14px; }
  .dn { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
  .dn b { font-size: 1.375rem; font-weight: 680; overflow-wrap: anywhere; }
  .compact .dn b { font-size: 1.1875rem; }
  .dn small { font-size: 1rem; color: var(--dim); overflow-wrap: anywhere; }
  .pct { font-size: 1.75rem; font-weight: 720; letter-spacing: -0.02em; font-variant-numeric: tabular-nums; }
  .compact .pct { font-size: 1.375rem; }
  .pct.full { color: #ffb25b; }
  .bar { height: 14px; border-radius: 7px; background: rgba(255, 255, 255, 0.08); overflow: hidden; display: flex; gap: 2px; }
  .bar i { display: block; height: 100%; transition: width 0.6s var(--ease); min-width: 0; }
  .bar i.g { background: linear-gradient(90deg, var(--ac), var(--ac2)); border-radius: 7px 3px 3px 7px; }
  .bar i.r { background: rgba(255, 255, 255, 0.34); border-radius: 3px; }
  .dl { display: flex; flex-wrap: wrap; gap: 6px 22px; font-size: 1.0625rem; color: var(--dim); }
  .compact .dl { font-size: 1rem; }
  .k { display: inline-block; width: 10px; height: 10px; border-radius: 5px; margin-right: 8px; vertical-align: 0; }
  .k.g { background: var(--ac); } .k.r { background: rgba(255, 255, 255, 0.34); } .k.f { background: rgba(255, 255, 255, 0.1); box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.28); }
  @media (prefers-reduced-motion: reduce) { .bar i { transition: none; } }
</style>
