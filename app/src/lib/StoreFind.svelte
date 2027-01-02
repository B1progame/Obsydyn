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
  import { tr, tf } from './lang.svelte'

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
  /** a game without a known price is sorted behind the others */
  const known = (c?: number) => c === undefined || c < 0 ? 1e9 : c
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
      (price === 'any' || (price === 'free' ? (it.cents ?? 1) === 0 && it.tag !== 'Soon' : price === 'sale' ? (it.off ?? 0) > 0 : (it.cents ?? 0) >= 0 && (it.cents ?? 0) <= 1000 && it.tag !== 'Soon')) &&
      (!padOnly || it.pad) && (!linuxOnly || it.linux) && (!notOwned || !owned(it.id, it.title)))
    if (sortBy === 'low') l.sort((a, b) => known(a.cents) - known(b.cents))
    else if (sortBy === 'off') l.sort((a, b) => (b.off ?? 0) - (a.off ?? 0))
    else if (sortBy === 'score') l.sort((a, b) => (b.rating || b.score || 0) - (a.rating || a.score || 0))
    else if (sortBy === 'pop') l.sort((a, b) => (b.pop ?? 0) - (a.pop ?? 0))
    return l
  })
  const seen = $derived(recent())
  const idle = $derived(!genre && q.trim().length < 2)
  $effect(() => { backHandlers.storefind = () => closeOv('storefind'); return () => { delete backHandlers.storefind } })
  const pick = (it: Pick) => openItem(it)
  const rows = $derived<(Pick & Partial<Rich>)[]>((idle ? seen : shown).filter((x, i, l) => l.findIndex(y => y.id === x.id) === i))
</script>

<div class="sf lg-scrim">
 <div class="panel lg" data-ov>
  <header class="lg-rise" style:--i="0">
    <span class="lg-orb"><Icon name="search" size={30} sw={1.5} /></span>
    <div class="ttl">
      <div class="lg-title">{tr('Search the stores')}</div>
      <div class="lg-sub">{tr('Every price, from every store, in one search.')}</div>
    </div>
    <div class="cnt" aria-live="polite">
      {#if busy}<span class="lg-sub">Searching...</span>
      {:else if !idle && rows.length}<span class="n lg-num">{rows.length}</span><span class="lg-cap">{tr('Results')}</span>{/if}
    </div>
  </header>
  <div class="body">
    <div class="left scroll" data-col="l">
      <div class="lg-field fld lg-rise" style:--i="1"><Icon name="search" size={30} /><TextCaret value={q} placeholder="Search any game" /></div>
      <Keys bind:value={q} onenter={() => shown[0] && pick(shown[0])} max={40} />
      <div class="fl" data-hint="pick">
        <div class="lg-cap fh">Store</div>
        <div class="chips">{#each STORES as s}<button class="chip lg-pill" class:pri={store === s[0]} data-f onclick={() => (store = s[0])}>{s[1]}</button>{/each}</div>
        <div class="lg-cap fh">Genre</div>
        <div class="chips"><button class="chip lg-pill" class:pri={!genre} data-f onclick={() => (genre = '')}>Any</button>{#each GENRES as g}<button class="chip lg-pill" class:pri={genre === g} data-f onclick={() => (genre = genre === g ? '' : g)}>{g}</button>{/each}</div>
        <div class="lg-cap fh">Price</div>
        <div class="chips">{#each PRICES as p}<button class="chip lg-pill" class:pri={price === p[0]} data-f onclick={() => (price = p[0])}>{p[1]}</button>{/each}</div>
        <div class="lg-cap fh">Only show</div>
        <div class="chips">
          <button class="chip lg-pill" class:pri={padOnly} data-f onclick={() => (padOnly = !padOnly)}><Icon name="pad" size={20} />Controller support</button>
          <button class="chip lg-pill" class:pri={linuxOnly} data-f onclick={() => (linuxOnly = !linuxOnly)}><Icon name="monitor" size={20} />Runs on Linux</button>
          <button class="chip lg-pill" class:pri={notOwned} data-f onclick={() => (notOwned = !notOwned)}><Icon name="bag" size={20} />Not in my library</button>
        </div>
      </div>
      <button class="lg-pill quiet sm closer" data-f onclick={() => closeOv('storefind')}>Close</button>
    </div>
    <div class="right">
      <div class="sortbar" data-hint="pick" role="group" aria-label={tr('Order')}>
        {#each SORTS as o}<button class="chip lg-pill" class:pri={sortBy === o[0]} data-f onclick={() => (sortBy = o[0])}>{o[1]}</button>{/each}
      </div>
      <div class="rs scroll" data-col="r" data-hint="card">
        {#if idle && seen.length}<div class="lg-cap rc">Recently viewed</div>{/if}
        {#each rows as r, i (r.id)}
          <button class="res lg-inset lg-rise" style:--i={Math.min(i, 8)} data-f data-hint="card" data-wished={isWished(r.id)} onclick={() => pick(r)} onoptions={() => toggleWish(r)}>
            <span class="im"><img src={r.img} alt="" loading="lazy" use:fallback={r.small} /><span class="sb">{r.store}</span>{#if isWished(r.id)}<span class="hi"><Icon name="heart" size={20} /></span>{/if}</span>
            <span class="tt">{r.title}<small>{owned(r.id, r.title) ? tr('In your library') : [r.pad && tr('Controller'), r.linux && 'Linux', r.rating ? tf('{0}% positive', r.rating) : r.score ? 'Metacritic ' + r.score : ''].filter(Boolean).join(' · ')}</small></span>
            <span class="pr">{#if r.tag && r.tag !== 'Free'}<b>{r.tag}</b>{/if}{#if r.was}<s>{r.was}</s>{/if}<span class="lg-num">{r.price}</span></span>
          </button>
        {:else}
          <div class="none lg-inset quiet lg-rise">
            <span class="lg-orb"><Icon name="search" size={28} sw={1.5} /></span>
            <span class="nt">{idle ? 'Type a game name or pick a genre.' : busy ? 'Searching...' : failed ? (app.offline ? 'Offline. The stores need the internet.' : 'The stores could not be reached.') : res.length ? 'No results match these filters.' : 'Nothing found for "' + q + '".'}</span>
          </div>
        {/each}
      </div>
    </div>
  </div>
 </div>
 <StoreHints sets={{ card: [['A', 'Open'], ['Y', 'Wishlist'], ['B', 'Close']], pick: [['A', 'Select'], ['B', 'Close']] }} floor={22} />
</div>

<style>
  .sf { z-index: 63; animation: in 0.3s var(--ease); }
  @keyframes in { from { opacity: 0; } }
  .panel { width: 1728px; height: 960px; padding: 40px 52px 36px; display: flex; flex-direction: column; gap: 28px; }
  header { display: flex; align-items: center; gap: 22px; flex: none; }
  header .lg-orb { --s: 64px; }
  .ttl { display: flex; flex-direction: column; gap: 6px; min-width: 0; flex: 1; }
  .cnt { display: flex; align-items: baseline; gap: 12px; }
  .n { font-size: 2.5rem; font-weight: 650; line-height: 1; }
  .body { flex: 1; min-height: 0; display: grid; grid-template-columns: 700px 1fr; gap: 44px; }
  .left { display: flex; flex-direction: column; gap: 18px; align-items: flex-start; padding: 14px; margin: -14px; min-height: 0; }
  .left > :global(*) { flex-shrink: 0; }
  .fld { width: 100%; min-height: 84px; gap: 18px; font-size: 1.75rem; font-weight: 600; }
  .fl { display: flex; flex-direction: column; gap: 10px; width: 100%; }
  .fh { margin-top: 10px; }
  .chips { display: flex; flex-wrap: wrap; gap: 8px; }
  .chip { height: 42px; padding: 0 17px; font-size: 1rem; gap: 8px; }
  .closer { margin-top: 12px; }
  .right { display: flex; flex-direction: column; gap: 16px; min-height: 0; }
  .sortbar { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; flex: none; padding: 14px 14px 0; margin: -14px -14px 0; }
  .rs { flex: 1; min-height: 0; display: grid; grid-template-columns: repeat(auto-fill, minmax(270px, 1fr)); grid-auto-rows: max-content; gap: 14px; padding: 14px 14px 40px; margin: -14px; align-content: start; }
  .rs > :global(*) { flex-shrink: 0; }
  .rc, .none { grid-column: 1 / -1; }
  .rc { padding: 0 6px; }
  .res { display: flex; flex-direction: column; align-items: stretch; gap: 10px; padding: 10px 10px 16px; border-radius: 26px; text-align: left; min-width: 0; }
  .im { position: relative; display: block; }
  .im img { display: block; background: rgba(255, 255, 255, 0.06); width: 100%; aspect-ratio: 460 / 215; object-fit: cover; border-radius: 18px; box-shadow: 0 8px 20px -8px rgba(0, 0, 0, 0.6); }
  /* the shop, written out */
  .sb { position: absolute; left: 10px; top: 10px; padding: 4px 11px; border-radius: 12px; font-size: 0.8125rem; font-weight: 750; letter-spacing: 0.08em; text-transform: uppercase; color: #fff; background: rgba(8, 10, 18, 0.72); border: 1px solid rgba(255, 255, 255, 0.14); }
  .tt { display: flex; flex-direction: column; gap: 4px; font-size: 1.1875rem; font-weight: 660; letter-spacing: -0.01em; min-width: 0; padding: 0 8px; overflow-wrap: anywhere; }
  .tt small { font-size: 0.9375rem; color: var(--lg-sub); font-weight: 500; letter-spacing: 0; min-height: 1.2em; }
  .hi { position: absolute; right: 10px; top: 10px; color: #ff8fb1; display: grid; }
  .hi :global(svg) { fill: currentColor; }
  .pr { font-size: 1.25rem; font-weight: 700; display: flex; align-items: center; justify-content: flex-end; gap: 10px; white-space: nowrap; padding: 0 8px; }
  .pr s { color: var(--lg-sub); font-weight: 500; font-size: 0.9375rem; }
  .pr b { font-size: 0.8125rem; padding: 3px 10px; border-radius: 10px; background: rgba(255, 255, 255, 0.9); color: #0a0c14; margin-right: auto; }
  .res:focus .pr b { background: #0a0c14; color: #fff; }
  .none { display: flex; align-items: center; gap: 20px; padding: 26px 30px; font-size: 1.25rem; color: var(--dim); }
  .nt { min-width: 0; }
</style>
