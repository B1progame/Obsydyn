<script lang="ts">
  // The calm page for a year (or all the time) with almost nothing in it: says plainly what is missing, never a made-up number.
  import { tr, locale, tf as tf0, raw } from './lang.svelte'
  /** exact lookup, marked as translated (see Wrapped.svelte) */
  const tf = (key: string, ...parts: unknown[]): string => raw(tf0(key, ...parts))
  import { hrs, fmt } from './wrapfmt'
  import type { WrapInfo } from './wrapdata.svelte'
  let { info, onall, onyear, onclose }: { info: WrapInfo; onall: () => void; onyear: (y: number) => void; onclose: () => void } = $props()
  const frac = $derived(Math.max(0, Math.min(1, info.have / Math.max(1, info.need))))
  const total = $derived(info.lifetime >= 600)
</script>

<div class="info" role="status">
  <div class="ring" aria-hidden="true"><svg viewBox="0 0 120 120"><circle cx="60" cy="60" r="52" class="t" /><circle cx="60" cy="60" r="52" class="p" style:--f={frac} /></svg><b class="lg-num">{fmt(Math.round(frac * 100))}<em>%</em></b></div>
  <h1>{info.year ? tf('Your {0} Wrapped is not ready yet.', info.year) : tf('Your all-time review is not ready yet.')}</h1>
  {#if info.year}
    <p class="lead">{info.have > 0 ? tf('Obsydyn has recorded {0} of play in {1}. It needs at least {2} to tell a year.', hrs(info.have), info.year, hrs(info.need)) : tf('Obsydyn has not recorded any play in {0} yet. It needs at least {1} to tell a year.', info.year, hrs(info.need))}</p>
    <p class="dim">{tf('It comes by itself as soon as enough is recorded, and the Wrapped of a year is always ready in December.')}</p>
  {:else}
    <p class="lead">{tf('There are no hours or trophies to look back on yet.')}</p>
  {/if}
  {#if total && info.year}<p class="dim">{tf('Time before Obsydyn started recording is only known as a total: {0} so far, over all the years.', hrs(info.lifetime))}</p>{/if}
  <div class="acts">
    {#if total && info.year}<button class="lg-pill pri" data-f data-default onclick={onall}>{tf('Look back on all time')}</button>{/if}
    {#each info.years.slice(0, 3) as y}<button class="lg-pill" data-f data-default={!total || !info.year ? '' : undefined} onclick={() => onyear(y)}>{tf('Wrapped {0}', y)}</button>{/each}
    <button class="lg-pill quiet" data-f data-default={!total && !info.years.length ? '' : undefined} onclick={onclose}>{tf('Close')}</button>
  </div>
</div>

<style>
  .info { position: absolute; inset: 0; z-index: 4; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 22px; text-align: center; padding: 0 230.4px; }
  h1 { font-size: 4.4rem; font-weight: 800; letter-spacing: -0.035em; line-height: 1.05; max-width: 1200px; text-wrap: balance; margin: 0; }
  .lead { font-size: 1.7rem; max-width: 900px; line-height: 1.4; color: rgba(244, 246, 251, 0.94); margin: 0; }
  .dim { font-size: 1.35rem; max-width: 820px; line-height: 1.45; color: rgba(244, 246, 251, 0.78); margin: 0; }
  .acts { display: flex; gap: 14px; flex-wrap: wrap; justify-content: center; margin-top: 18px; }
  .ring { position: relative; width: 150px; height: 150px; display: grid; place-items: center; }
  svg { position: absolute; inset: 0; transform: rotate(-90deg); }
  circle { fill: none; stroke-width: 7; }
  .t { stroke: rgba(255, 255, 255, 0.16); }
  .p { stroke: var(--wa); stroke-linecap: round; stroke-dasharray: 327; stroke-dashoffset: calc(327 - 327 * var(--f)); filter: drop-shadow(0 0 10px var(--wa)); }
  .ring b { font-size: 2.4rem; font-weight: 800; }
  .ring em { font-style: normal; font-size: 0.5em; opacity: 0.7; }
</style>
