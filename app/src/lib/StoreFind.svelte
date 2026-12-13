<script lang="ts">
  // Search the stores by name or browse a genre, with filters and sorting. Steam answers in the person's
  // currency; the other stores (through CheapShark) answer in US dollars. Picking a result opens its game page.
  import { fallback } from './imgfallback'
  import TextCaret from './TextCaret.svelte'
  import Icon from './Icon.svelte'
  import Keys from './Keys.svelte'
  import StoreHints from './StoreHints.svelte'
  import { app, closeOv } from './state.svelte'
  import { backHandlers } from './nav'
  import type { Rich } from './api'
  import { find, GENRES, norm, owned, isWished, openItem, recent, searchCached, searchOthers, loadGenre, toggleWish, type Pick } from './storedata.svelte'
  import { onMount } from 'svelte'

  let q = $state(find.term)
  let genre = $state(find.genre)
  let store = $state('all')
  let res = $state<Rich[]>([])
  let busy = $state(false)
  let failed = $state(false)
  let timer: ReturnType<typeof setTimeout> | undefined
  onMount(() => { find.term = ''; find.genre = ''; return () => clearTimeout(timer) })

  // CheapShark's store numbers for the "only this store" choices
  const STORES: [string, string, string][] = [['all', 'All stores', ''], ['steam', 'Steam', '1'], ['epic', 'Epic', '25'], ['gog', 'GOG', '7'], ['humble', 'Humble', '11'], ['fanatical', 'Fanatical', '15'], ['gmg', 'Green Man Gaming', '3'], ['ubisoft', 'Ubisoft', '13'], ['ea', 'EA App', '8'], ['gamesplanet', 'Gamesplanet', '27'], ['indiegala', 'IndieGala', '30']]
  const OTHERS = '2,3,7,8,11,13,15,21,23,24,25,26,27,28,29,30,31,32,33,34,35'
  const PRICES: [string, string][] = [['any', 'Any price'], ['free', 'Free'], ['sale', 'On sale'], ['cheap', 'Under 10']]
  const SORTS: [string, string][] = [['rel', 'Best match'], ['pop', 'Most played'], ['low', 'Lowest price'], ['off', 'Biggest discount'], ['score', 'Best rated']]
  let price = $state('any'), sortBy = $state('rel'), padOnly = $state(false), linuxOnly = $state(false), notOwned = $state(false)

  // what is fetched: a genre list, or the stores' answers to the typed name. Only the newest question may answer.
  let token = 0
  $effect(() => {
    const term = q.trim(), g = genre, s = store
    const my = ++token
    clearTimeout(timer)
    failed = false
    if (g && (s === 'all' || s === 'steam')) {
      busy = true
      loadGenre(g, d => { if (my === token) res = d }).then(ok => { if (my === token) { busy = false; failed = !ok } })
      return
    }
    if (term.length < 2) { res = []; busy = false; return }
    busy = true
    timer = setTimeout(async () => {
      let steam: Rich[] = [], other: Rich[] = []
      const merge = () => { if (my === token) res = [...steam, ...other.filter(o => !steam.some(x => norm(x.title) === norm(o.title)))] }
      const jobs: Promise<boolean>[] = []
      if (s === 'all' || s === 'steam') jobs.push(searchCached(term, d => { steam = d; merge() }))
      if (s !== 'steam') jobs.push(searchOthers(term, s === 'all' ? OTHERS : STORES.find(x => x[0] === s)![2], d => { other = d; merge() }))
      const ok = await Promise.all(jobs)
      if (my === token) { busy = false; failed = ok.every(x => !x) }
    }, 350)
  })

  const shown = $derived.by(() => {
    const term = norm(q)
    const l = res.filter(it =>
      (!genre || term.length < 2 || norm(it.title).includes(term)) &&
      (price === 'any' || (price === 'free' ? (it.cents ?? 1) === 0 && it.tag !== 'Soon' : price === 'sale' ? (it.off ?? 0) > 0 : (it.cents ?? 0) <= 1000 && it.tag !== 'Soon')) &&
      (!padOnly || it.pad) && (!linuxOnly || it.linux) && (!notOwned || !owned(it.id, it.title)))
    if (sortBy === 'low') l.sort((a, b) => (a.cents ?? 0) - (b.cents ?? 0))
    else if (sortBy === 'off') l.sort((a, b) => (b.off ?? 0) - (a.off ?? 0))
    else if (sortBy === 'score') l.sort((a, b) => (b.rating || b.score || 0) - (a.rating || a.score || 0))
    else if (sortBy === 'pop') l.sort((a, b) => (b.pop ?? 0) - (a.pop ?? 0))
    return l
  })
  const nextSort = () => { const i = SORTS.findIndex(x => x[0] === sortBy); sortBy = SORTS[(i + 1) % SORTS.length][0] }
  const seen = $derived(recent())
  const idle = $derived(!genre && q.trim().length < 2)
  $effect(() => { backHandlers.storefind = () => closeOv('storefind'); return () => { delete backHandlers.storefind } })
  const pick = (it: Pick) => openItem(it)
  const rows = $derived<(Pick & Partial<Rich>)[]>((idle ? seen : shown).filter((x, i, l) => l.findIndex(y => y.id === x.id) === i))
</script>

<div class="sf" data-ov>
  <div class="left scroll" data-col="l">
    <div class="eyebrow">{genre ? genre : 'Stores'}</div>
    <div class="field glass"><Icon name="search" size={30} /><TextCaret value={q} placeholder="Search any game" /></div>
    <Keys bind:value={q} onenter={() => shown[0] && pick(shown[0])} max={40} />
    <div class="fl" data-hint="pick">
      <div class="fh">Store</div>
      <div class="chips">{#each STORES as s}<button class="chip sm plain" class:on={store === s[0]} data-f onclick={() => (store = s[0])}>{s[1]}</button>{/each}</div>
      <div class="fh">Genre</div>
      <div class="chips"><button class="chip sm plain" class:on={!genre} data-f onclick={() => (genre = '')}>Any</button>{#each GENRES as g}<button class="chip sm plain" class:on={genre === g} data-f onclick={() => (genre = genre === g ? '' : g)}>{g}</button>{/each}</div>
      <div class="fh">Price</div>
      <div class="chips">{#each PRICES as p}<button class="chip sm plain" class:on={price === p[0]} data-f onclick={() => (price = p[0])}>{p[1]}</button>{/each}</div>
      <div class="fh">Only show</div>
      <div class="chips">
        <button class="chip sm plain" class:on={padOnly} data-f onclick={() => (padOnly = !padOnly)}><Icon name="pad" size={20} />Controller support</button>
        <button class="chip sm plain" class:on={linuxOnly} data-f onclick={() => (linuxOnly = !linuxOnly)}><Icon name="monitor" size={20} />Runs on Linux</button>
        <button class="chip sm plain" class:on={notOwned} data-f onclick={() => (notOwned = !notOwned)}><Icon name="bag" size={20} />Not in my library</button>
      </div>
      <div class="fh">Order</div>
      <div class="chips"><button class="chip sm plain on" data-f onclick={nextSort}><Icon name="sliders" size={20} />{SORTS.find(x => x[0] === sortBy)?.[1]}</button></div>
    </div>
    <button class="btn" data-f onclick={() => closeOv('storefind')}>Close</button>
  </div>
  <div class="right scroll" data-col="r" data-hint="card">
    {#each rows as r (r.id)}
      <button class="res plain" data-f data-hint="card" data-wished={isWished(r.id)} onclick={() => pick(r)} onoptions={() => toggleWish(r)}>
        <img src={r.img} alt="" loading="lazy" use:fallback={r.small} />
        <span class="tt">{r.title}<small>{owned(r.id, r.title) ? 'In your library' : r.store}{[r.pad && 'Controller', r.linux && 'Linux', r.rating ? r.rating + '% positive' : r.score ? 'Metacritic ' + r.score : ''].filter(Boolean).map(x => ' · ' + x).join('')}</small></span>
        {#if isWished(r.id)}<span class="hi"><Icon name="heart" size={20} /></span>{/if}
        <span class="pr">{#if r.was}<s>{r.was}</s>{/if}{r.price}{#if r.tag && r.tag !== 'Free'}<b>{r.tag}</b>{/if}</span>
      </button>
    {:else}
      <div class="muted none">{busy ? 'Searching...' : failed ? (app.offline ? 'Offline. The stores need the internet.' : 'The stores could not be reached.') : res.length ? 'No results match these filters.' : 'Nothing found for "' + q + '".'}</div>
    {/each}
    {#if idle && seen.length}<div class="muted none">Recently viewed. Type a name or pick a genre to search.</div>
    {:else if idle}<div class="muted none">Type a game name or pick a genre.</div>{/if}
  </div>
  <StoreHints sets={{ card: [['A', 'Open'], ['Y', 'Wishlist'], ['B', 'Close']], pick: [['A', 'Select'], ['B', 'Close']] }} floor={22} />
</div>

<style>
  .sf { position: absolute; inset: 0; z-index: 63; background: rgba(5, 6, 10, 0.92); backdrop-filter: blur(30px); display: grid; grid-template-columns: 820px 1fr; gap: 56px; padding: 110px 96px 70px; animation: in 0.3s var(--ease); }
  @keyframes in { from { opacity: 0; } }
  .left { display: flex; flex-direction: column; gap: 20px; align-items: flex-start; padding: 8px; margin: -8px; min-height: 0; }
  .left > :global(*) { flex-shrink: 0; }
  .field { width: 100%; height: 84px; border-radius: 42px; display: flex; align-items: center; gap: 18px; padding: 0 30px; font-size: 1.75rem; font-weight: 650; }
  .right { overflow-y: auto; display: flex; flex-direction: column; gap: 10px; padding: 6px; margin: -6px; min-height: 0; }
  .res { display: flex; align-items: center; gap: 22px; padding: 12px; border-radius: 24px; text-align: left; border: 1px solid transparent; }
  .res img { background: rgba(255, 255, 255, 0.06); width: 230px; aspect-ratio: 460 / 215; object-fit: cover; border-radius: 14px; flex: none; }
  .res:focus { background: rgba(255, 255, 255, 0.1); border-color: var(--line); box-shadow: 0 0 0 3px #fff; }
  .tt { flex: 1; display: flex; flex-direction: column; gap: 4px; font-size: 1.3rem; font-weight: 680; min-width: 0; }
  .tt small { font-size: 1rem; color: var(--faint); font-weight: 550; }
  .hi { color: #ff8fb1; display: grid; }
  .hi :global(svg) { fill: currentColor; }
  .pr { font-size: 1.25rem; font-weight: 720; display: flex; align-items: center; gap: 10px; padding-right: 10px; white-space: nowrap; }
  .pr s { color: var(--faint); font-weight: 500; font-size: 1rem; }
  .pr b { font-size: 0.875rem; padding: 3px 10px; border-radius: 10px; background: #fff; color: #0a0c14; }
  .fl { display: flex; flex-direction: column; gap: 10px; width: 100%; }
  .fh { font-size: 0.8125rem; font-weight: 700; letter-spacing: 0.12em; text-transform: uppercase; color: var(--faint); margin-top: 6px; }
  .chips { display: flex; flex-wrap: wrap; gap: 8px; }
  .chips .chip { display: inline-flex; align-items: center; gap: 8px; }
  .chip.sm { height: 44px; padding: 0 18px; font-size: 1rem; border-radius: 22px; }
  .none { font-size: 1.25rem; padding: 10px; }
  /* rows keep their height: a clipped row may otherwise be squeezed when the list is long */
  .right > :global(*) { flex-shrink: 0; }
</style>
