<script lang="ts">
  // The Store tab. Discover (featured banner, your wishlist's news, free games, Steam's lists, deals in other
  // stores, genres), Free now, and the Wishlist. Searching and the game page are overlays. Nothing is sold
  // here: every game hands over to the store that sells it. See docs/design/store.md.
  import Art from './Art.svelte'
  import Icon from './Icon.svelte'
  import StoreCard from './StoreCard.svelte'
  import StoreRow from './StoreRow.svelte'
  import StoreWish from './StoreWish.svelte'
  import StoreHints from './StoreHints.svelte'
  import Trailer from './Trailer.svelte'
  import { app, openOv, toast } from './state.svelte'
  import { tf } from './lang.svelte'
  import { backHandlers } from './nav'
  import { api, type FreeGame, type Rich, type StoreItem, type StoreSection } from './api'
  import { loadFeed, loadFree, loadDeals, openItem, wishlist, badgeOf, wishNews, isWished, toggleWish, recent, refreshWishlist, find, GENRES, look, type Pick, type Badge } from './storedata.svelte'
  import { onMount } from 'svelte'
  import type { Scene } from './types'

  let view = $state<'discover' | 'free' | 'wish'>('discover')
  let sections = $state<StoreSection[]>([])
  let free = $state<FreeGame[]>([])
  let deals = $state<Rich[]>([])
  let loading = $state(true)
  // old data on screen because the stores could not be reached
  let saved = $state(false)
  let src = $state<'All' | 'Epic' | 'Steam' | 'Other'>('All')

  const freePicks = $derived(free.filter(g => src === 'All' || (src === 'Other' ? g.store !== 'Epic' && g.store !== 'Steam' : g.store === src)).map((g): Pick => ({ id: g.id, title: g.title, sub: g.sub, store: g.store, img: g.img, url: g.url, price: 'Free', tag: g.when === 'soon' ? 'Soon' : 'Free', when: g.when })))
  const list = (name: string): StoreItem[] => sections.find(s => s.name === name)?.items ?? []
  const wish = $derived(wishlist())
  const news = $derived(wish.map(w => [w, badgeOf(w)] as const).filter(([, b]) => b && b.kind !== 'soon'))
  const newsBadges = $derived(Object.fromEntries(news.map(([w, b]) => [w.id, b])) as Record<string, Badge | null>)
  const seen = $derived(recent())

  // the featured banner: the biggest Steam discounts and the best sellers, one after another. Each trailer plays
  // to its end, then it stays 10 seconds more; without a trailer it stays 12 seconds.
  const feats = $derived.by(() => {
    const off = (i: StoreItem) => parseInt(i.tag?.slice(1) || '0')
    const sale = list('On sale').filter(i => i.tag?.startsWith('-')).sort((a, b) => off(b) - off(a)).slice(0, 6)
    const top = list('Top sellers').slice(0, 5)
    const seen = new Set<string>()
    return [...sale.slice(0, 3), ...top.slice(0, 2), ...sale.slice(3), ...top.slice(2)].filter(i => !seen.has(i.id) && seen.add(i.id)).slice(0, 10)
  })
  let fi = $state(0)
  const cheap = $derived(list('On sale').filter(i => (i.cents ?? 0) > 0 && (i.cents ?? 0) <= 1000).sort((a, b) => (b.off ?? 0) - (a.off ?? 0)).slice(0, 14))
  const feat = $derived(feats.length ? feats[fi % feats.length] : undefined)
  let heroBad = $state(false)
  let featTrailer = $state<string | null>(null)
  let timer: ReturnType<typeof setTimeout> | undefined
  function next(after: number) {
    clearTimeout(timer)
    timer = setTimeout(() => {
      // not while a game page from the store is open over it
      if (app.ov.includes('storeitem') || app.ov.includes('storefind')) return next(4000)
      if (feats.length > 1) fi = (fi + 1) % feats.length
    }, after)
  }
  $effect(() => {
    const id = feat?.id
    featTrailer = null; heroBad = false
    if (!id || view !== 'discover') return
    next(12000)
    if (id.startsWith('steam:')) api.steamTrailer(id.slice(6)).then(u => { if (feat?.id === id) featTrailer = u }).catch(() => {})
    return () => clearTimeout(timer)
  })

  // B steps back from a sub page to Discover before it leaves the Store
  $effect(() => { if (view === 'discover') return; backHandlers._page = () => (view = 'discover'); return () => { delete backHandlers._page } })
  function go(v: typeof view) { view = v; setTimeout(() => document.querySelector<HTMLElement>('.store [data-default]')?.focus({ preventScroll: true }), 80) }

  function load() {
    loading = true
    const got = (fresh: boolean) => { loading = false; if (!fresh) saved = true }
    return Promise.all([
      loadFeed((d, f) => { sections = d; got(f) }),
      loadFree((d, f) => { free = d; got(f) }),
      loadDeals((d, f) => { deals = d; got(f) }),
    ]).then(r => { loading = false; saved = r.includes(false) && (sections.length > 0 || free.length > 0) })
  }
  onMount(() => { load(); return () => clearTimeout(timer) })

  const GENRE_LOOK: Record<string, [Scene, [string, string, string, string]]> = {
    Action: ['city', ['#120804', '#5a1d0a', '#fb923c', '#fde68a']], Adventure: ['peaks', ['#0a0f06', '#35511a', '#a3e635', '#fef9c3']], Casual: ['dunes', ['#150a05', '#6b3410', '#f59e0b', '#fde68a']],
    'Early Access': ['galaxy', ['#080616', '#2b1b66', '#8b5cf6', '#f0abfc']], 'Free to Play': ['aurora', ['#02101a', '#0a3d52', '#2dd4bf', '#ccfbf1']], Indie: ['forest', ['#0a0f06', '#35511a', '#a3e635', '#fef9c3']],
    'Massively Multiplayer': ['space', ['#07101a', '#1e3a5f', '#60a5fa', '#e0f2fe']], RPG: ['ember', ['#120804', '#5a1d0a', '#fb923c', '#fde68a']], Racing: ['dunes', ['#07101a', '#1e3a5f', '#60a5fa', '#e0f2fe']],
    Simulation: ['ocean', ['#02101a', '#0a3d52', '#2dd4bf', '#ccfbf1']], Sports: ['peaks', ['#0a0f06', '#35511a', '#a3e635', '#fef9c3']], Strategy: ['facets', ['#080616', '#2b1b66', '#8b5cf6', '#f0abfc']],
  }
  // a well-known game of each genre; its Steam header is the tile's picture, the drawn scenery stays under it
  const GENRE_APP: Record<string, number> = { Action: 601150, Adventure: 1426210, Casual: 413150, 'Early Access': 1145350, 'Free to Play': 230410, Indie: 367520, 'Massively Multiplayer': 306130, RPG: 1245620, Racing: 1551360, Simulation: 227300, Sports: 252950, Strategy: 289070 }
  const genreImg = (g: string) => `https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${GENRE_APP[g]}/header.jpg`
  let genreBad = $state<Record<string, boolean>>({})
  const genre = (g: string) => { find.genre = g; find.term = ''; openOv('storefind') }
  const openSearch = () => { find.genre = ''; openOv('storefind') }
  const wishHero = $derived(feat ? isWished(feat.id) : false)
  async function refresh() { toast('Checking your wishlist'); const ev = await refreshWishlist(free); toast(ev.length ? tf('{0} games have news', ev.length) : 'Nothing new on your wishlist') }
</script>

<div class="store">
  <section class="pg scroll">
    <div class="bar2" data-hint="tabs">
      <button class="chip plain" class:on={view === 'discover'} data-f onclick={() => go('discover')}><Icon name="bag" size={22} />Discover</button>
      <button class="chip plain" class:on={view === 'free'} data-f onclick={() => go('free')}><Icon name="gift" size={22} />Free now</button>
      <button class="chip plain" class:on={view === 'wish'} data-f onclick={() => go('wish')}><Icon name="heart" size={22} />Wishlist{#if wish.length}<b class="ct">{wish.length}</b>{/if}{#if wishNews()}<i class="dot"></i>{/if}</button>
      <button class="search glass plain" data-f onclick={openSearch}><Icon name="search" size={24} /><span>Search games, genres and stores</span></button>
    </div>
    {#if saved}<div class="saved"><Icon name="wifi" size={18} />Showing saved data. The stores could not be reached.</div>{/if}

    {#if view === 'discover'}
      {#if feat}
        <button class="feat" data-f data-default data-hint="card" data-wished={wishHero} onclick={() => openItem(feat)} onoptions={() => toggleWish(feat)}>
          {#key feat.id}
            <div class="slide">
              <!-- the small header is there at once and stays under the large picture while that loads -->
              <img class="bg" src={feat.img} alt="" draggable="false" />
              <img class="bg" src={heroBad ? feat.img : feat.hero} alt="" onerror={() => (heroBad = true)} draggable="false" />
              {#if featTrailer}<div class="mov"><Trailer control={false} src={featTrailer} delay={1500} loop={false} onplay={() => clearTimeout(timer)} onended={() => next(10000)} /></div>{/if}
            </div>
          {/key}
          <span class="fs"></span>
          <span class="ft">{#if feat.tag}<i class="tag">{feat.tag}</i>{/if}<span class="h1">{feat.title}</span><span class="lead">{feat.tag?.startsWith('-') ? 'On sale on ' + feat.store : 'Popular on ' + feat.store}</span><span class="pr">{#if feat.was}<s>{feat.was}</s>{/if} {feat.price}</span></span>
          {#if wishHero}<span class="hw"><Icon name="heart" size={22} />On your wishlist</span>{/if}
          {#if feats.length > 1}<span class="dots">{#each feats as f, i (f.id)}<i class:on={i === fi % feats.length}></i>{/each}</span>{/if}
        </button>
      {:else if loading}
        <div class="feat ghost"></div>
      {/if}

      {#if loading && !sections.length && !free.length}<div class="lead">Checking the stores...</div>
      {:else if !sections.length && !free.length && !deals.length}
        <div class="empty"><Icon name="wifi" size={44} /><div class="h2">The stores could not be reached</div><div class="lead">Check the internet connection. Your wishlist is still here.</div><button class="btn" data-f onclick={load}><Icon name="refresh" size={24} />Retry</button></div>
      {/if}

      <StoreRow title="From your wishlist" note="Cheaper, free or just out" items={news.map(([w]) => ({ id: w.id, title: w.title, store: w.store, img: w.img, small: w.small, url: w.url, price: w.price, cents: w.cents, off: w.off, tag: '' }))} badges={newsBadges} onpick={openItem} />
      <StoreRow title="Recently viewed" items={seen} onpick={openItem} narrow />

      {#if freePicks.length || free.length}
        <div class="sec">
          <div class="fh"><div class="h2">Free now</div><div class="chips">{#each ['All', 'Epic', 'Steam', 'Other'] as x}<button class="chip plain" class:on={src === x} data-f data-hint="tabs" onclick={() => (src = x as typeof src)}>{x}</button>{/each}</div></div>
          {#if freePicks.length}<StoreRow title="" items={freePicks} onpick={openItem} />{:else}<div class="lead">Nothing free from {src} right now.</div>{/if}
        </div>
      {/if}

      {#each ['On sale', 'Top sellers', 'New releases', 'Coming soon'] as name}
        <StoreRow title={name} items={list(name).slice(0, 14)} onpick={openItem} />
        {#if name === 'On sale' && cheap.length}<StoreRow title="Sale picks under 10" note="Discounted and cheap, in your store's currency" items={cheap} onpick={openItem} />{/if}
      {/each}
      <StoreRow title="Deals in other stores" note="Prices in US dollars" items={deals.slice(0, 14)} onpick={openItem} />

      <div class="sec">
        <div class="h2">Browse by genre</div>
        <div class="genres">
          {#each GENRES as g}
            {@const lk = GENRE_LOOK[g]}
            <button class="gn plain" data-f data-hint="pick" onclick={() => genre(g)}><span class="ga"><Art scene={lk[0]} pal={lk[1]} seed={look(g).seed} /></span>{#if GENRE_APP[g] && !genreBad[g]}<img class="gi" src={genreImg(g)} alt="" loading="lazy" decoding="async" onerror={() => (genreBad[g] = true)} />{/if}<span class="gs"></span><span class="gt">{g}</span></button>
          {/each}
        </div>
      </div>
      {#if sections.length}<div class="lead">Prices from Steam in your currency; other stores in US dollars. Buying and downloading happen in the store itself.</div>{/if}

    {:else if view === 'free'}
      <div class="fh"><div class="h2">Free now</div><div class="chips">{#each ['All', 'Epic', 'Steam', 'Other'] as x}<button class="chip plain" class:on={src === x} data-f data-hint="tabs" onclick={() => (src = x as typeof src)}>{x}</button>{/each}</div></div>
      {#if freePicks.length}<div class="grid">{#each freePicks as it (it.id)}<StoreCard {it} onpick={openItem} />{/each}</div>
      {:else}<div class="lead">{loading ? 'Checking the stores...' : 'Nothing free from ' + src + ' right now.'}</div>{/if}
      <div class="lead">Claim a game before its date: it stays in your library for good.</div>

    {:else}
      <StoreWish onpick={openItem} onrefresh={refresh} onbrowse={() => go('discover')} />
    {/if}
  </section>
  <StoreHints />
</div>

<style>
  .store { position: absolute; inset: 0; }
  .store :global(.pg) { bottom: 84px; padding-bottom: 40px; }
  .bar2 { display: flex; align-items: center; gap: 12px; flex: none; margin-left: 6px; }
  .ct { font-size: 0.8125rem; font-weight: 750; min-width: 24px; height: 24px; padding: 0 7px; border-radius: 12px; background: rgba(255, 255, 255, 0.16); display: inline-grid; place-items: center; color: var(--ink); }
  .dot { width: 10px; height: 10px; border-radius: 50%; background: var(--ac2, var(--ac)); box-shadow: 0 0 14px var(--ac); }
  .search { margin-left: auto; height: 54px; border-radius: 27px; display: flex; align-items: center; gap: 14px; padding: 0 26px; font-size: 1.125rem; font-weight: 600; color: var(--dim); min-width: 460px; }
  .search:focus { color: var(--ink); box-shadow: 0 0 0 4px #fff; }
  .saved { display: flex; align-items: center; gap: 10px; margin-left: 6px; font-size: 1rem; color: var(--faint); flex: none; }
  .fh { display: flex; align-items: center; gap: 28px; flex: none; margin-left: 6px; }
  .chips { display: flex; gap: 10px; }
  .feat { position: relative; height: 430px; border-radius: 40px; overflow: hidden; border: 1px solid var(--line); text-align: left; flex: none; isolation: isolate; }
  .feat.ghost { background: rgba(255, 255, 255, 0.05); animation: pulse 1.6s ease-in-out infinite; }
  @keyframes pulse { 50% { opacity: 0.55; } }
  .feat:focus { transform: scale(1.015); box-shadow: 0 0 0 4px #fff, 0 40px 90px rgba(0, 0, 0, 0.6); }
  .mov { position: absolute; inset: 0; border-radius: inherit; overflow: hidden; }
  .bg { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; object-position: center 20%; border-radius: inherit; }
  .fs { position: absolute; inset: 0; background: linear-gradient(0deg, rgba(4, 5, 9, 0.7), transparent 45%), linear-gradient(90deg, rgba(4, 5, 9, 0.9), rgba(4, 5, 9, 0.35) 55%, transparent 80%); }
  .ft { position: absolute; left: 56px; bottom: 48px; display: flex; flex-direction: column; gap: 14px; max-width: 760px; }
  .ft .lead { margin: 0; }
  .tag { font-style: normal; font-size: 0.9375rem; font-weight: 750; padding: 6px 14px; border-radius: 16px; background: #fff; color: #0a0c14; width: fit-content; }
  .pr { font-size: 1.5rem; font-weight: 700; } .pr s { color: var(--dim); font-weight: 500; margin-right: 12px; }
  .hw { position: absolute; top: 28px; right: 32px; display: inline-flex; align-items: center; gap: 10px; padding: 8px 18px 8px 14px; border-radius: 20px; background: var(--lg-chip-bg); font-size: 1rem; font-weight: 650; color: #ffb3c9; }
  .slide { position: absolute; inset: 0; border-radius: inherit; overflow: hidden; animation: fadein 0.9s var(--ease); }
  @keyframes fadein { from { opacity: 0; } }
  .dots { position: absolute; right: 48px; bottom: 44px; display: flex; gap: 8px; }
  .dots i { width: 9px; height: 9px; border-radius: 5px; background: rgba(255, 255, 255, 0.35); transition: width 0.4s var(--ease), background 0.4s; }
  .dots i.on { width: 30px; background: #fff; }
  .grid { display: flex; flex-wrap: wrap; gap: 38px 26px; padding: 22px 34px; margin: -22px -34px; }
  .empty { display: flex; flex-direction: column; align-items: flex-start; gap: 14px; margin-left: 6px; color: var(--dim); }
  .genres { display: grid; grid-template-columns: repeat(6, 1fr); gap: 22px; padding: 14px 6px 20px; margin: -14px -6px -20px; }
  .gn { position: relative; height: 128px; border-radius: 26px; overflow: hidden; border: 1px solid var(--line); text-align: left; }
  .ga { position: absolute; inset: 0; opacity: 0.85; }
  .gi { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; transition: transform 0.6s var(--ease); }
  .gn:focus .gi { transform: scale(1.08); }
  @media (prefers-reduced-motion: reduce) { .gi { transition: none; } .gn:focus .gi { transform: none; } }
  .gs { position: absolute; inset: 0; background: linear-gradient(0deg, rgba(4, 5, 9, 0.88), rgba(4, 5, 9, 0.3) 55%, rgba(4, 5, 9, 0.08)); }
  .gt { position: absolute; left: 20px; right: 16px; bottom: 16px; font-size: 1.25rem; font-weight: 700; text-shadow: 0 1px 8px rgba(0, 0, 0, 0.6); overflow-wrap: anywhere; line-height: 1.15; }
  .gn:focus { transform: scale(1.05); box-shadow: 0 0 0 4px #fff, 0 20px 50px rgba(0, 0, 0, 0.5); }
</style>
