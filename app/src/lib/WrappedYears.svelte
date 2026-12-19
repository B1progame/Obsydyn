<script lang="ts">
  // "Wrapped 2026" (and earlier years that have data): always reachable from the stats page.
  import Icon from './Icon.svelte'
  import { tr, tf as tf0, raw } from './lang.svelte'
  /** exact lookup, marked as translated (see Wrapped.svelte) */
  const tf = (key: string, ...parts: unknown[]): string => raw(tf0(key, ...parts))
  import { stats, loadLog } from './stats.svelte'
  import { loadTrophies } from './trophies.svelte'
  import { wrappedYears, openWrapped, buildWrapped } from './wrapdata.svelte'
  import { app } from './state.svelte'

  $effect(() => { app.games.length; loadLog(); loadTrophies() })
  // only years that really have enough to tell a story
  const years = $derived(stats.loaded ? wrappedYears().filter(y => !!buildWrapped(y)) : [])
  // the current year is always reachable: when it is not ready yet, its page says what is missing
  const now = new Date().getFullYear()
  const withNow = $derived(stats.loaded && !years.includes(now) ? [...years, now] : years)
  const allTime = $derived(stats.loaded && !!buildWrapped(0))
</script>

{#if withNow.length || allTime}
  <div class="wy">
    {#each withNow as y}
      <button class="lg-pill sm" data-f onclick={() => openWrapped(y)}><Icon name="star" size={22} />{tf('Wrapped {0}', y)}</button>
    {/each}
    {#if allTime}<button class="lg-pill sm" data-f onclick={() => openWrapped(0)}><Icon name="star" size={22} />{tf('Wrapped all time')}</button>{/if}
  </div>
{/if}

<style>
  .wy { display: flex; gap: 12px; flex-wrap: wrap; }
</style>
