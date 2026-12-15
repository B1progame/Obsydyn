<script lang="ts">
  // "Wrapped 2026" (and earlier years that have data): always reachable from the stats page.
  import Icon from './Icon.svelte'
  import { tr, tf } from './lang.svelte'
  import { stats, loadLog } from './stats.svelte'
  import { loadTrophies } from './trophies.svelte'
  import { wrappedYears, openWrapped, buildWrapped } from './wrapdata.svelte'
  import { app } from './state.svelte'

  $effect(() => { app.games.length; loadLog(); loadTrophies() })
  // only years that really have enough to tell a story
  const years = $derived(stats.loaded ? wrappedYears().filter(y => !!buildWrapped(y)) : [])
</script>

{#if years.length}
  <div class="wy">
    {#each years as y}
      <button class="lg-pill sm" data-f onclick={() => openWrapped(y)}><Icon name="star" size={22} />{tf('Wrapped {0}', y)}</button>
    {/each}
  </div>
{/if}

<style>
  .wy { display: flex; gap: 12px; flex-wrap: wrap; }
</style>
