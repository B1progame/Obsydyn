<script lang="ts">
  // The shelves chosen for Home: one quiet line, each opens its games.
  import Art from './Art.svelte'
  import Icon from './Icon.svelte'
  import { app, pv } from './state.svelte'
  import { tr } from './lang.svelte'
  import { meta, shelfKeys, shelfGames, lookOfShelf, openShelves } from './shelves.svelte'
  import { nameOf } from './shelfcalc'

  // big text: three fit on the line with readable names
  const most = $derived(parseFloat(pv('text_scale', '1')) >= 1.2 ? 3 : 5)
  const items = $derived(shelfKeys().filter(k => meta().home.includes(k)).slice(0, most).map(k => {
    const look = lookOfShelf(k), games = shelfGames(k)
    return { k, color: look.color, pic: look.game ? app.games.find(g => g.id === look.game) : undefined, n: games.length }
  }))
</script>

{#if items.length}
  <div class="hs" role="group" aria-label={tr('Shelves')}>
    {#each items as it (it.k)}
      <button class="s lg-inset quiet" data-f onclick={() => openShelves(it.k)}>
        <span class="mk" style:--c={it.color}>{#if it.pic}<Art g={it.pic} />{:else}<Icon name={it.k.startsWith('r:') ? 'wand' : 'library'} size={18} />{/if}</span>
        <b data-raw>{nameOf(it.k)}</b>
        <small>{it.n}</small>
      </button>
    {/each}
  </div>
{/if}

<style>
  .hs { display: flex; gap: 12px; padding: 8px; margin: -8px; max-width: 1240px; }
  .s { display: flex; align-items: center; gap: 12px; height: 60px; padding: 0 20px 0 10px; border-radius: 30px; min-width: 0; max-width: 380px; flex: 0 1 auto; }
  .mk { position: relative; width: 40px; height: 40px; flex: none; border-radius: 50%; overflow: hidden; display: grid; place-items: center; background: color-mix(in srgb, var(--c) 45%, rgba(10, 12, 22, 0.6)); box-shadow: 0 0 0 2px var(--c); }
  b { font-size: 1.0625rem; font-weight: 640; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0; }
  small { font-size: 0.9375rem; opacity: 0.65; }
</style>
