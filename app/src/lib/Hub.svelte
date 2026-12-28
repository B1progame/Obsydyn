<script lang="ts">
  import { locale, tf, raw } from './lang.svelte'
  // Everything about one game, below its Home hero: links out, your captures, your stats and details.
  import Icon from './Icon.svelte'

  import { app, shotsOf, playSecs, lastPlayedText, srcLabel, toast } from './state.svelte'
  import { api } from './api'
  import { openWiki } from './wikidata.svelte'
  import { setTab } from './nav'
  import { duration } from './i18n'
  import { isHeroic } from './types'
  import type { Game } from './types'
  let { g, on = false, ach = null }: { g: Game; on?: boolean; ach?: { u: number; n: number } | null } = $props()

  const q = (s: string) => encodeURIComponent(s)
  const store = $derived(
    g.source === 'steam' ? ['Steam store page', 'https://store.steampowered.com/search/?term=' + q(g.title)]
    : g.source === 'epic' ? ['Epic Games store page', 'https://store.epicgames.com/browse?q=' + q(g.title)]
    : g.source === 'gog' ? ['GOG store page', 'https://www.gog.com/en/games?query=' + q(g.title)]
    : null)
  const links = $derived([
    { icon: 'play', l: 'Trailer', s: 'YouTube', url: 'https://www.youtube.com/results?search_query=' + q(g.title + ' trailer') },
    { icon: 'film', l: 'Gameplay', s: 'YouTube', url: 'https://www.youtube.com/results?search_query=' + q(g.title + ' gameplay') },
    { icon: 'star', l: 'Guides and tips', s: 'YouTube', url: 'https://www.youtube.com/results?search_query=' + q(g.title + ' guide tips') },
    ...(store ? [{ icon: 'bag', l: store[0], s: srcLabel(g.source), url: store[1] }] : []),
    { icon: 'book', l: 'Game wiki', s: 'Characters, items, guides, read here', wiki: 'fan' as const, url: '' },
    { icon: 'wrench', l: 'PC fixes and settings', s: 'PCGamingWiki, read here', wiki: 'pc' as const, url: '' },
  ])
  const caps = $derived(shotsOf(g))
  const secs = $derived(playSecs(g))
  const sessions = $derived(Math.max(secs > 0 ? 1 : 0, Math.round(secs / 5400)))
  async function go(url: string, l: string) {
    if (app.offline) { toast('Offline. ' + l + ' needs the internet.'); return }
    try { await api.openUrl(url); toast('Opening ' + l + ' in your browser') } catch { toast('Could not open ' + l) }
  }
  const when = (ts: number) => new Date(ts).toLocaleDateString(locale(), { day: 'numeric', month: 'short' })
</script>

<section class="hub scroll" class:on>
  <div class="peek"><Icon name="down" size={20} />More about {g.title}</div>

  <div class="hh"><span class="eyebrow">{g.sub}</span><div class="ht">{g.title}</div></div>
  <div class="h2">Watch and read</div>
  <div class="links">
    {#each links as x, i}
      <button class="lk glass plain" data-f data-up={i === 0 ? '.cards [data-f]' : undefined} onclick={() => ('wiki' in x && x.wiki ? openWiki(g, x.wiki) : go(x.url, x.l))}>
        <span class="li"><Icon name={x.icon} size={26} /></span>
        <span class="lt">{x.l}<small>{x.s}</small></span>
        <Icon name={'wiki' in x && x.wiki ? 'right' : 'external'} size={20} />
      </button>
    {/each}
  </div>

  <div class="h2">Your captures</div>
  <div class="caps">
    {#each caps.slice(0, 8) as c (c.path)}
      <button class="cap plain" data-f onclick={() => setTab('captures')}>
        {#if c.thumb}<img class="th" src={c.thumb} alt="" />{/if}<span class="sh"></span>
        <i class="kind"><Icon name="camera" size={16} />Shot</i>
        <span class="ct">{when(c.ts)}</span>
      </button>
    {:else}
      <button class="empty glass plain" data-f onclick={() => toast(tf('Captures you take while playing {0} show up here.', raw(g.title)))}>No screenshots of {g.title} yet. While playing, press the Home button and choose Screenshot.</button>
    {/each}
    {#if caps.length}<button class="cap more glass plain" data-f onclick={() => setTab('captures')}><Icon name="library" size={30} />All captures<small>{caps.length} of this game</small></button>{/if}
  </div>

  <div class="h2">Your stats</div>
  <div class="stats">
    <div class="st glass"><span class="eyebrow">Played</span><b>{duration(secs)}</b></div>
    <div class="st glass"><span class="eyebrow">Sessions</span><b>{sessions}</b></div>
    <div class="st glass"><span class="eyebrow">Last played</span><b>{lastPlayedText(g) || 'Never'}</b></div>
    {#if ach}<div class="st glass"><span class="eyebrow">Achievements</span><b>{ach.u}<small> / {ach.n}</small></b><span class="bar"><i style:width="{(ach.u / ach.n) * 100}%"></i></span></div>{/if}
  </div>

  <div class="h2">Details</div>
  <div class="stats">
    <div class="st glass"><span class="eyebrow">Store</span><b>{srcLabel(g.source)}</b></div>
    <div class="st glass"><span class="eyebrow">Status</span><b>{g.installed ? 'Installed' : isHeroic(g) ? 'Not installed' : 'Not found on disk'}</b></div>
    {#if g.coop}<div class="st glass"><span class="eyebrow">Players</span><b>{g.coop ? 'Co-op, ' + (g.guestFriendly ? 'guests welcome' : 'account needed') : 'Single player'}</b></div>{/if}
  </div>
</section>

<style>
  .hub { position: absolute; left: 0; right: 0; top: 1080px; bottom: -1080px; padding: 18px 96px 120px; z-index: 6; overflow-y: auto; transition: top 0.55s var(--ease), bottom 0.55s var(--ease); }
  .hub.on { top: 0; bottom: 0; padding-top: 128px; background: linear-gradient(180deg, rgba(5, 6, 12, 0.55), rgba(5, 6, 12, 0.82) 40%); }
  /* what scrolls up fades out before the top bar, instead of running underneath it */
  .hub.on { -webkit-mask-image: linear-gradient(180deg, transparent 96px, #000 150px); mask-image: linear-gradient(180deg, transparent 96px, #000 150px); }
  /* the faded strip takes no clicks either: the top bar's tabs stay reachable */
  .hub.on { clip-path: inset(104px 0 0 0); }
  .peek { position: absolute; top: -52px; left: 0; right: 0; display: flex; justify-content: center; align-items: center; gap: 10px; font-size: 1rem; font-weight: 650; color: var(--dim); }
  .hub.on .peek { display: none; }
  .hh { display: none; }
  .hub.on .hh { display: block; margin-bottom: 6px; }
  .ht { font-size: 3.4rem; font-weight: 800; letter-spacing: -0.035em; line-height: 1.05; }
  .h2 { font-size: 1.6rem; font-weight: 750; margin: 30px 0 16px; letter-spacing: -0.01em; }
  .h2:first-of-type { margin-top: 12px; }
  .links { display: grid; grid-template-columns: repeat(3, 1fr); gap: 16px; }
  .lk { display: flex; align-items: center; gap: 18px; height: 96px; padding: 0 26px 0 18px; border-radius: 30px; text-align: left; color: var(--ink); }
  .li { width: 56px; height: 56px; border-radius: 50%; display: grid; place-items: center; background: color-mix(in srgb, var(--ac) 30%, rgba(255, 255, 255, 0.08)); flex: none; }
  .lt { flex: 1; display: flex; flex-direction: column; font-size: 1.3rem; font-weight: 700; }
  .lt small { font-size: 0.95rem; font-weight: 500; color: var(--dim); }
  .lk:focus { background: #fff; color: #0a0c14; transform: scale(1.03); box-shadow: 0 18px 46px rgba(0, 0, 0, 0.45); }
  .lk:focus small { color: #4a5068; }
  .caps { display: flex; gap: 16px; flex-wrap: wrap; }
  .cap { position: relative; width: 300px; aspect-ratio: 16/9; border-radius: 24px; overflow: hidden; border: 1px solid var(--line); display: block; }
  .cap .th { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
  .cap .sh { position: absolute; inset: 0; background: linear-gradient(0deg, rgba(0, 0, 0, 0.75), transparent 55%); }
  .kind { position: absolute; left: 12px; top: 12px; display: flex; align-items: center; gap: 6px; padding: 5px 12px; border-radius: 20px; background: rgba(0, 0, 0, 0.5); font-style: normal; font-size: 0.85rem; font-weight: 650; }
  .ct { position: absolute; left: 16px; bottom: 12px; font-weight: 650; }
  .cap:focus { transform: scale(1.05); box-shadow: 0 0 0 4px #fff, 0 20px 50px rgba(0, 0, 0, 0.5); z-index: 2; }
  .more { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 6px; font-weight: 700; color: var(--ink); }
  .more small { color: var(--dim); font-weight: 500; }
  .empty { text-align: left; color: var(--dim); padding: 26px 32px; border-radius: 26px; color: var(--dim); font-size: 1.15rem; max-width: 900px; }
  .empty:focus { box-shadow: 0 0 0 3px #fff; outline: none; }
  .stats { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 16px; }
  .st { padding: 20px 26px; border-radius: 26px; display: flex; flex-direction: column; gap: 6px; }
  .st b { font-size: 1.6rem; font-weight: 750; }
  .st small { font-size: 1rem; color: var(--dim); }
  .bar { height: 6px; border-radius: 3px; background: rgba(255, 255, 255, 0.12); overflow: hidden; }
  .bar i { display: block; height: 100%; background: linear-gradient(90deg, var(--ac), var(--ac2)); }
</style>
