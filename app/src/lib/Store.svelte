<script lang="ts">
  import Cards from './Cards.svelte'
  import Icon from './Icon.svelte'
  import Trailer from './Trailer.svelte'
  import type { Card } from './catalog'
  import { app, pv, openOv } from './state.svelte'
  import { api, type StoreSection } from './api'
  import { onMount } from 'svelte'
  import type { Scene } from './types'
  // Everything here is live: Steam's front page lists and this week's free games from Epic and Steam.
  const wished = $derived(pv('wishlist', '').split(',').filter(Boolean))
  let sel = $state<Card | null>(null)
  function pick(c: Card) { sel = c; openOv('storeitem') }
  $effect(() => { app.storeSel = sel })
  const SC: Scene[] = ['dunes', 'ocean', 'forest', 'city', 'space', 'aurora']
  const PAL: Card['pal'][] = [['#120804', '#5a1d0a', '#fb923c', '#fde68a'], ['#150a05', '#6b3410', '#f59e0b', '#fde68a'], ['#0a0f06', '#35511a', '#a3e635', '#fef9c3'], ['#07101a', '#1e3a5f', '#60a5fa', '#e0f2fe']]
  const look = (i: number) => ({ scene: SC[i % 6], pal: PAL[i % 4], seed: 11 + i * 7 })
  let free = $state<Card[]>([])
  let sections = $state<{ name: string; items: (Card & { hero?: string })[] }[]>([])
  let loading = $state(true)
  let failed = $state(false)
  let src = $state<'All' | 'Epic' | 'Steam'>('All')
  const shown = $derived(free.filter(c => src === 'All' || c.store === src))
  // the featured banner: the biggest current Steam discount, with its real background art
  const feat = $derived(sections.find(s => s.name === 'On sale')?.items.slice().sort((a, b) => parseInt(b.tag?.slice(1) || '0') - parseInt(a.tag?.slice(1) || '0'))[0])
  let heroBad = $state(false)
  // the featured game's trailer plays behind it, muted
  let featTrailer = $state<string | null>(null)
  $effect(() => { const id = feat?.id; featTrailer = null; if (id?.startsWith('steam:')) api.steamTrailer(id.slice(6)).then(u => { if (feat?.id === id) featTrailer = u }).catch(() => {}) })
  const cc = (navigator.language.split('-')[1] || (app.lang === 'de' ? 'de' : 'us')).toLowerCase()
  onMount(async () => {
    const [f, s] = await Promise.all([api.freeGames().catch(() => []), api.storeFeed(cc).catch(() => [] as StoreSection[])])
    free = f.map((g, i): Card => ({ id: g.id, title: g.title, sub: g.sub, store: g.store, img: g.img, url: g.url, when: g.when, price: 'Free', tag: g.when === 'soon' ? 'Soon' : 'Free', ...look(i) }))
    sections = s.map(x => ({ name: x.name, items: x.items.slice(0, 12).map((it, i) => ({ ...it, ...look(i) })) }))
    failed = !f.length && !s.length
    loading = false
  })
</script>

<section class="pg scroll">
  <button class="search glass plain" data-f onclick={() => openOv('storefind')}><Icon name="search" size={28} /><span>Search the store: any game, with its price</span></button>
  {#if feat}
    <button class="feat" data-f data-default onclick={() => pick(feat)}>
      <img class="bg" src={heroBad ? feat.img : feat.hero} alt="" onerror={() => (heroBad = true)} draggable="false" />
      {#if featTrailer}<div class="mov"><Trailer src={featTrailer} delay={1500} /></div>{/if}
      <span class="fs"></span>
      <span class="ft">{#if feat.tag}<i class="tag">{feat.tag}</i>{/if}<span class="h1">{feat.title}</span><span class="lead">On sale on {feat.store}</span><span class="pr">{#if feat.was}<s>{feat.was}</s>{/if} {feat.price}</span></span>
    </button>
  {/if}
  <div class="fh"><div class="h2">Free now</div><div class="chips">{#each ['All', 'Epic', 'Steam'] as x}<button class="chip plain" class:on={src === x} data-f onclick={() => (src = x as typeof src)}>{x}</button>{/each}</div></div>
  {#if loading}<div class="lead">Checking Epic and Steam…</div>
  {:else if failed}<div class="lead">The stores could not be reached. Check the internet connection and open the Store again.</div>
  {:else if !shown.length}<div class="lead">Nothing free from {src} right now.</div>
  {:else}<Cards items={shown} onpick={pick} wide {wished} />{/if}
  {#each sections as s}
    <div class="sec"><div class="h2">{s.name}</div><Cards items={s.items} onpick={pick} wide {wished} /></div>
  {/each}
  {#if sections.length}<div class="lead">Live prices from Steam. Buying and downloading happen in the store itself.</div>{/if}
</section>

<style>
  .search { height: 76px; border-radius: 38px; display: flex; align-items: center; gap: 18px; padding: 0 30px; font-size: 1.375rem; font-weight: 600; color: var(--dim); flex: none; max-width: 980px; }
  .search:focus { color: var(--ink); box-shadow: 0 0 0 4px #fff; }
  .mov { position: absolute; inset: 0; border-radius: inherit; overflow: hidden; }
  .fh { display: flex; align-items: center; gap: 28px; margin-top: 8px; }
  .chips { display: flex; gap: 10px; }
  .feat { position: relative; height: 420px; border-radius: 40px; overflow: hidden; border: 1px solid var(--line); text-align: left; flex: none; isolation: isolate; }
  .feat:focus { transform: scale(1.015); box-shadow: 0 0 0 4px #fff, 0 40px 90px rgba(0, 0, 0, 0.6); }
  .bg { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; border-radius: inherit; }
  .fs { position: absolute; inset: 0; background: linear-gradient(90deg, rgba(4, 5, 9, 0.9), rgba(4, 5, 9, 0.35) 55%, transparent 80%); }
  .ft { position: absolute; left: 56px; bottom: 48px; display: flex; flex-direction: column; gap: 14px; max-width: 760px; }
  .ft .lead { margin: 0; }
  .tag { font-style: normal; font-size: 0.9375rem; font-weight: 750; padding: 6px 14px; border-radius: 16px; background: #fff; color: #0a0c14; width: fit-content; }
  .pr { font-size: 1.5rem; font-weight: 700; } .pr s { color: var(--dim); font-weight: 500; margin-right: 12px; }
</style>
