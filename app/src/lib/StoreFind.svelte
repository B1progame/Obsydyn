<script lang="ts">
  import { fallback } from './imgfallback'
  import TextCaret from './TextCaret.svelte'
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
  // filters: one price choice, plus any of the other toggles, and an order
  const PRICES: [string, string][] = [['any', 'Any price'], ['free', 'Free'], ['sale', 'On sale'], ['cheap', 'Under 10']]
  const SORTS: [string, string][] = [['rel', 'Best match'], ['low', 'Lowest price'], ['off', 'Biggest discount'], ['score', 'Best rated']]
  let price = $state('any'), sortBy = $state('rel'), padOnly = $state(false), linuxOnly = $state(false), notOwned = $state(false)
  const shown = $derived.by(() => {
    const l = res.filter(it =>
      (price === 'any' || (price === 'free' ? (it.cents ?? 1) === 0 : price === 'sale' ? (it.off ?? 0) > 0 : (it.cents ?? 0) <= 1000)) &&
      (!padOnly || it.pad) && (!linuxOnly || it.linux) && (!notOwned || !own(it)))
    if (sortBy === 'low') l.sort((a, b) => (a.cents ?? 0) - (b.cents ?? 0))
    else if (sortBy === 'off') l.sort((a, b) => (b.off ?? 0) - (a.off ?? 0))
    else if (sortBy === 'score') l.sort((a, b) => (b.score ?? 0) - (a.score ?? 0))
    return l
  })
  const nextSort = () => { const i = SORTS.findIndex(x => x[0] === sortBy); sortBy = SORTS[(i + 1) % SORTS.length][0] }
  const own = (it: StoreItem) => app.games.some(g => g.source === 'steam' && 'steam:' + g.native_id === it.id)
  function pick(it: StoreItem) {
    const c: Card = { id: it.id, title: it.title, sub: it.sub, store: it.store, img: it.img, small: it.small, url: it.url, price: it.price, was: it.was, tag: it.tag, scene: 'space', pal: ['#07101a', '#1e3a5f', '#60a5fa', '#e0f2fe'], seed: 7 }
    openStoreItem(c)
  }
</script>

<div class="sf" data-ov>
  <div class="left">
    <div class="eyebrow">Steam store</div>
    <div class="field glass"><Icon name="search" size={30} /><TextCaret value={q} placeholder="Search any game" /></div>
    <Keys bind:value={q} onenter={() => res[0] && pick(res[0])} max={40} />
    <div class="fl">
      <div class="fh">Price</div>
      <div class="chips">{#each PRICES as p}<button class="chip plain" class:on={price === p[0]} data-f onclick={() => (price = p[0])}>{p[1]}</button>{/each}</div>
      <div class="fh">Only show</div>
      <div class="chips">
        <button class="chip plain" class:on={padOnly} data-f onclick={() => (padOnly = !padOnly)}><Icon name="pad" size={20} />Controller support</button>
        <button class="chip plain" class:on={linuxOnly} data-f onclick={() => (linuxOnly = !linuxOnly)}><Icon name="monitor" size={20} />Runs on Linux</button>
        <button class="chip plain" class:on={notOwned} data-f onclick={() => (notOwned = !notOwned)}><Icon name="bag" size={20} />Not in my library</button>
      </div>
      <div class="fh">Order</div>
      <div class="chips"><button class="chip plain on" data-f onclick={nextSort}><Icon name="sliders" size={20} />{SORTS.find(x => x[0] === sortBy)?.[1]}</button></div>
    </div>
    <button class="btn" data-f onclick={() => closeOv('storefind')}>Close</button>
  </div>
  <div class="right scroll">
    {#each shown as it (it.id)}
      <button class="res plain" data-f onclick={() => pick(it)}>
        <img src={it.img} alt="" loading="lazy" use:fallback={it.small} />
        <span class="tt">{it.title}<small>{own(it) ? 'In your library' : it.store}{[it.pad && 'Controller', it.linux && 'Linux', it.score && 'Metacritic ' + it.score].filter(Boolean).map(x => ' · ' + x).join('')}</small></span>
        <span class="pr">{#if it.was}<s>{it.was}</s>{/if}{it.price}{#if it.tag}<b>{it.tag}</b>{/if}</span>
      </button>
    {:else}
      <div class="muted none">{q.trim().length < 2 ? 'Type a game name.' : busy ? 'Searching…' : app.offline ? 'Offline. The store needs the internet.' : res.length ? 'No results match these filters.' : 'Nothing found for "' + q + '".'}</div>
    {/each}
  </div>
</div>

<style>
  .sf { position: absolute; inset: 0; z-index: 63; background: rgba(5, 6, 10, 0.92); backdrop-filter: blur(30px); display: grid; grid-template-columns: 880px 1fr; gap: 56px; padding: 120px 96px 56px; animation: in 0.3s var(--ease); }
  @keyframes in { from { opacity: 0; } }
  .left { display: flex; flex-direction: column; gap: 22px; align-items: flex-start; }
  .field { width: 100%; height: 84px; border-radius: 42px; display: flex; align-items: center; gap: 18px; padding: 0 30px; font-size: 1.75rem; font-weight: 650; }
  .right { overflow-y: auto; display: flex; flex-direction: column; gap: 10px; padding: 6px; margin: -6px; }
  .res { display: flex; align-items: center; gap: 22px; padding: 12px; border-radius: 24px; text-align: left; border: 1px solid transparent; }
  .res img { background: rgba(255, 255, 255, 0.06); width: 230px; aspect-ratio: 460 / 215; object-fit: cover; border-radius: 14px; flex: none; }
  .res:focus { background: rgba(255, 255, 255, 0.1); border-color: var(--line); box-shadow: 0 0 0 3px #fff; }
  .tt { flex: 1; display: flex; flex-direction: column; gap: 4px; font-size: 1.3rem; font-weight: 680; }
  .tt small { font-size: 1rem; color: var(--faint); font-weight: 550; }
  .pr { font-size: 1.25rem; font-weight: 720; display: flex; align-items: center; gap: 10px; padding-right: 10px; }
  .pr s { color: var(--faint); font-weight: 500; font-size: 1rem; }
  .pr b { font-size: 0.875rem; padding: 3px 10px; border-radius: 10px; background: #fff; color: #0a0c14; }
  .fl { display: flex; flex-direction: column; gap: 12px; width: 100%; }
  .fh { font-size: 0.875rem; font-weight: 700; letter-spacing: 0.12em; text-transform: uppercase; color: var(--faint); margin-top: 6px; }
  .chips { display: flex; flex-wrap: wrap; gap: 10px; }
  .chips .chip { display: inline-flex; align-items: center; gap: 8px; }
  .none { font-size: 1.25rem; padding: 10px; }
  /* rows keep their height: a clipped row may otherwise be squeezed when the list is long */
  .right > :global(*) { flex-shrink: 0; }
</style>
