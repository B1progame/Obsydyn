<script lang="ts">
  // Search the whole Steam store by name, with prices in the person's currency. Picking a result
  // opens its store page inside Obsydyn.
  import Icon from './Icon.svelte'
  import Keys from './Keys.svelte'
  import { app, closeOv, storeCc, openStoreItem } from './state.svelte'
  import { api, type StoreItem } from './api'
  import type { Card } from './catalog'

  let q = $state('')
  let res = $state<StoreItem[]>([])
  let busy = $state(false)
  let timer: ReturnType<typeof setTimeout> | undefined
  $effect(() => {
    const term = q.trim()
    clearTimeout(timer)
    if (term.length < 2) { res = []; return }
    busy = true
    timer = setTimeout(async () => {
      try { const r = await api.storeSearch(term, storeCc()); if (term === q.trim()) res = r } catch { res = [] }
      busy = false
    }, 350)
  })
  const own = (it: StoreItem) => app.games.some(g => g.source === 'steam' && 'steam:' + g.native_id === it.id)
  function pick(it: StoreItem) {
    const c: Card = { id: it.id, title: it.title, sub: it.sub, store: it.store, img: it.img, url: it.url, price: it.price, was: it.was, tag: it.tag, scene: 'space', pal: ['#07101a', '#1e3a5f', '#60a5fa', '#e0f2fe'], seed: 7 }
    openStoreItem(c)
  }
</script>

<div class="sf" data-ov>
  <div class="left">
    <div class="eyebrow">Steam store</div>
    <div class="field glass"><Icon name="search" size={30} /><span class:ph={!q}>{q || 'Search any game'}</span><i class="caret"></i></div>
    <Keys bind:value={q} onenter={() => res[0] && pick(res[0])} max={40} />
    <button class="btn" data-f onclick={() => closeOv('storefind')}>Close</button>
  </div>
  <div class="right scroll">
    {#each res as it (it.id)}
      <button class="res plain" data-f onclick={() => pick(it)}>
        <img src={it.img} alt="" loading="lazy" />
        <span class="tt">{it.title}<small>{own(it) ? 'In your library' : it.store}</small></span>
        <span class="pr">{#if it.was}<s>{it.was}</s>{/if}{it.price}{#if it.tag}<b>{it.tag}</b>{/if}</span>
      </button>
    {:else}
      <div class="muted none">{q.trim().length < 2 ? 'Type a game name.' : busy ? 'Searching…' : app.offline ? 'Offline. The store needs the internet.' : 'Nothing found for "' + q + '".'}</div>
    {/each}
  </div>
</div>

<style>
  .sf { position: absolute; inset: 0; z-index: 63; background: rgba(5, 6, 10, 0.92); backdrop-filter: blur(30px); display: grid; grid-template-columns: 880px 1fr; gap: 56px; padding: 120px 96px 56px; animation: in 0.3s var(--ease); }
  @keyframes in { from { opacity: 0; } }
  .left { display: flex; flex-direction: column; gap: 22px; align-items: flex-start; }
  .field { width: 100%; height: 84px; border-radius: 42px; display: flex; align-items: center; gap: 18px; padding: 0 30px; font-size: 1.75rem; font-weight: 650; }
  .ph { color: var(--faint); }
  .caret { width: 3px; height: 40px; background: var(--ac); animation: bl 1s steps(2) infinite; }
  @keyframes bl { 50% { opacity: 0; } }
  .right { overflow-y: auto; display: flex; flex-direction: column; gap: 10px; padding: 6px; margin: -6px; }
  .res { display: flex; align-items: center; gap: 22px; padding: 12px; border-radius: 24px; text-align: left; border: 1px solid transparent; }
  .res img { width: 230px; aspect-ratio: 460 / 215; object-fit: cover; border-radius: 14px; flex: none; }
  .res:focus { background: rgba(255, 255, 255, 0.1); border-color: var(--line); box-shadow: 0 0 0 3px #fff; }
  .tt { flex: 1; display: flex; flex-direction: column; gap: 4px; font-size: 1.3rem; font-weight: 680; }
  .tt small { font-size: 1rem; color: var(--faint); font-weight: 550; }
  .pr { font-size: 1.25rem; font-weight: 720; display: flex; align-items: center; gap: 10px; padding-right: 10px; }
  .pr s { color: var(--faint); font-weight: 500; font-size: 1rem; }
  .pr b { font-size: 0.875rem; padding: 3px 10px; border-radius: 10px; background: #fff; color: #0a0c14; }
  .none { font-size: 1.25rem; padding: 10px; }
</style>
