<script lang="ts">
  import { fallback } from './imgfallback'
  // A store game, inside Obsydyn: its trailer, screenshots, what it is, how players rate it, its price in
  // every store, and a way to wishlist it. Buying happens in the store itself; a game you own can start from here.
  import Art from './Art.svelte'
  import Icon from './Icon.svelte'
  import Trailer from './Trailer.svelte'
  import StoreHints from './StoreHints.svelte'
  import { app, closeOv, gs, setG, toast, storeCc, playGame, openGame, openOv } from './state.svelte'
  import { install as dlInstall, jobFor, ownedByTitle, dl } from './dl.svelte'
  import { openSite } from './web.svelte'
  import { tick } from 'svelte'
  import { backHandlers } from './nav'
  import { api, type StoreDetails, type Compare, type Reviews, type Offer } from './api'
  import { isWished, toggleWish, owned, viewed, loadDetails, loadReviews, loadCompare, loadIg, loadGamepass, norm, type Pick } from './storedata.svelte'
  import { locale } from './lang.svelte'

  const c = $derived(app.storeSel)
  const appid0 = $derived(c?.id.startsWith('steam:') ? c.id.slice(6) : '')
  let d = $state<StoreDetails | null>(null)
  let cmp = $state<Compare | null>(null)
  let rev = $state<Reviews | null>(null)
  let shot = $state<string | null>(null)
  let ig = $state<Offer | null | undefined>(undefined)
  let pass = $state(false)
  // the game's own pictures: Steam's screenshots, or GOG's for a game that is not on Steam. Never the cover repeated.
  const pics = $derived.by(() => {
    const full = d?.shots?.length ? d.shots : cmp?.shots ?? []
    const thumbs = d?.shots?.length && d.thumbs?.length === d.shots.length ? d.thumbs : full
    return full.map((f, i) => ({ full: f, thumb: thumbs[i] }))
  })
  const trailerThumb = $derived(d?.trailer ? (d.movie_thumb ?? pics[0]?.thumb ?? c?.img ?? '') : '')
  // a game from another store may still be on Steam: its page and reviews come from there
  const appid = $derived(appid0 || cmp?.steam_app || '')
  const mine = $derived(c ? owned(c.id, c.title) : undefined)
  const wished = $derived(c ? isWished(c.id) : false)
  const now = $derived<Pick | null>(c ? { id: c.id, title: c.title, store: c.store, img: c.img, small: c.small, url: c.url, price: d?.price || c.price, was: d?.was || c.was, tag: d?.soon ? 'Soon' : c.tag, cents: d?.cents !== undefined && d.cents >= 0 ? d.cents : undefined, off: d?.off } : null)

  $effect(() => {
    const id = c?.id
    d = null; cmp = null; rev = null; shot = null; menu = false; ig = undefined; pass = false
    if (!c || !id) return
    viewed({ id, title: c.title, store: c.store, img: c.img, small: c.small, url: c.url, price: c.price, was: c.was, tag: c.tag })
    loadCompare(appid0, c.title, v => { if (c?.id === id) cmp = v })
    loadIg(c.title, v => { if (c?.id === id) ig = v }).catch(() => { if (c?.id === id) ig = null })
    loadGamepass(set => { if (c?.id === id) pass = set.has(norm(c.title)) }).catch(() => {})
  })
  $effect(() => {
    const id = c?.id, a = appid
    if (!id || !a) return
    loadDetails(a, v => { if (c?.id === id) d = v })
    loadReviews(a, v => { if (c?.id === id) rev = v })
  })
  $effect(() => { backHandlers.storeitem = () => (menu ? (menu = false) : shot ? (shot = null) : closeOv('storeitem')); return () => { delete backHandlers.storeitem } })
  const CTRL: Record<string, string> = { full: 'Full controller support', partial: 'Partial controller support' }
  const day = (s: number) => new Date(s * 1000).toLocaleDateString(locale(), { month: 'short', year: 'numeric' })

  // where to open it: the store's app, its website, or another store that may sell it too
  type Where = { id: string; label: string; sub: string; go: () => void }
  const heroic = $derived(app.games.find(g => g.id === 'app:heroic'))
  const q = $derived(encodeURIComponent(c?.title ?? ''))
  const site = (url: string, name: string) => openSite(url, name)
  const places = $derived.by((): Where[] => {
    if (!c) return []
    const w: Where[] = []
    if (appid) w.push({ id: 'steaminstall', label: jobFor('steam', appid) ? 'Downloading, see the queue' : 'Install here', sub: jobFor('steam', appid) ? 'It is in your Downloads' : 'Steam installs it in the background and Obsydyn shows the progress. You need to own it.', go: () => { if (jobFor('steam', appid)) { closeOv('storeitem'); openOv('downloads') } else dlInstall({ store: 'steam', app: appid, title: c!.title, game: 'steam:' + appid }) } })
    const mine = ownedByTitle(c.title)
    if (mine && !mine.installed) w.push({ id: 'dlown', label: jobFor(mine.store, mine.id) ? 'Downloading, see the queue' : 'Install here', sub: 'You own it in ' + (dl.owned.length ? 'your Heroic library' : 'your library') + '. Installs with the same tool Heroic uses.', go: () => { if (jobFor(mine.store, mine.id)) { closeOv('storeitem'); openOv('downloads') } else dlInstall({ store: mine.store, app: mine.id, title: c!.title }) } })
    if (appid) w.push({ id: 'steamapp', label: 'Steam app', sub: 'Its store page in Steam', go: () => api.openUrl('steam://store/' + appid).then(() => toast('Opening in Steam')).catch(e => toast(String(e))) })
    if (c.url) w.push({ id: 'own', label: c.store + ' website', sub: 'In ' + (gs('web_in', 'obsydyn') === 'system' ? 'your browser' : "Obsydyn's browser"), go: () => site(c.url!, c.store ?? 'Store') })
    if (c.store !== 'Epic') w.push({ id: 'epic', label: 'Epic Games Store', sub: 'Search it there', go: () => site(`https://store.epicgames.com/browse?q=${q}&sortBy=relevancy&sortDir=DESC`, 'Epic Games Store') })
    if (appid) w.push({ id: 'steamdb', label: 'Price history', sub: 'SteamDB: every price it ever had, and the lowest', go: () => site('https://steamdb.info/app/' + appid + '/', 'SteamDB') })
    if (c.store === 'Epic' && c.url?.includes('/p/')) w.push({ id: 'epicapp', label: 'Epic Games Launcher', sub: 'Claim and download it there', go: () => api.openUrl('com.epicgames.launcher://store/p/' + c.url!.split('/p/')[1].split(/[?#]/)[0]).catch(e => toast(String(e))) })
    if (c.store !== 'GOG') w.push({ id: 'gog', label: 'GOG', sub: 'Search it there, DRM-free', go: () => site(`https://www.gog.com/en/games?query=${q}`, 'GOG') })
    w.push({ id: 'heroic', label: 'Heroic', sub: heroic ? 'Epic, GOG and Amazon in one launcher' : 'Not installed: opens its download page', go: () => (heroic ? (closeOv('storeitem'), playGame(heroic)) : api.openUrl('https://heroicgameslauncher.com/').catch(e => toast(String(e)))) })
    // the one used last comes first
    const last = gs('store_open')
    return w.sort((a, b) => (b.id === last ? 1 : 0) - (a.id === last ? 1 : 0))
  })
  // the main button: the store that sells it. Steam games open in the Steam app (the website if Steam is not there).
  function best() {
    if (!c) return
    if (appid0) api.openUrl('steam://store/' + appid0).then(() => toast('Opening in Steam')).catch(() => { if (c.url) site(c.url, 'Steam') })
    else if (c.store === 'Epic' && c.url?.includes('/p/')) api.openUrl('com.epicgames.launcher://store/p/' + c.url.split('/p/')[1].split(/[?#]/)[0]).catch(() => site(c.url!, 'Epic'))
    else if (c.url) site(c.url, c.store ?? 'Store')
    else if (cmp?.offers[0]) site(cmp.offers[0].url, cmp.offers[0].store)
  }
  const canOpen = $derived(!!c && (!!appid0 || !!c.url || !!cmp?.offers.length))
  let menu = $state(false)
  let menuEl = $state<HTMLElement | null>(null)
  async function toggle() {
    menu = !menu
    if (menu) { await tick(); menuEl?.querySelector<HTMLElement>('[data-f]')?.focus() }
  }
  function choose(x: Where) { menu = false; setG('store_open', x.id); x.go() }
  const wish = () => now && toggleWish(now)
</script>

{#if c}
<div class="si" data-ov onoptions={wish}>
 <div class="sc scroll">
  <div class="top">
    <div class="media">
      {#if shot}<img class="im" src={shot} alt="" />
      {:else if d?.trailer}<Trailer src={d.trailer} poster={trailerThumb} delay={600} />
      {:else if c.img}<img class="im" src={pics[0]?.full ?? c.img} alt="" use:fallback={c.small} />
      {:else}<Art scene={c.scene} pal={c.pal} seed={c.seed} />{/if}
    </div>
    <div class="info">
      <div class="eyebrow">{c.store}{d?.developers.length ? ' · ' + d.developers.join(', ') : ''}</div>
      <div class="h1">{c.title}</div>
      {#if d?.genres.length || pass || d?.age}<div class="tags">{#each d?.genres.slice(0, 4) ?? [] as x}<i>{x}</i>{/each}{#if pass}<i class="gp">Included with Game Pass</i>{/if}{#if d?.age}<i>{d.age}</i>{/if}</div>{/if}
      <div class="pr">{#if d?.was || c.was}<s>{d?.was || c.was}</s>{/if}{d?.price || c.price || ''}{#if c.tag && c.tag.startsWith('-')}<b>{c.tag}</b>{/if}</div>
      {#if cmp?.lowest && cmp.lowest_cents > 0}<div class="low">Lowest price ever: {cmp.lowest + (cmp.lowest_when ? ' (' + day(cmp.lowest_when) + ')' : '')}</div>{/if}
      {#if rev}
        <div class="rv"><span class="rl"><b>{rev.label}</b><small>{rev.percent}% of {rev.total.toLocaleString(locale())} reviews</small></span><i class="bar"><u style:width="{rev.percent}%"></u></i></div>
      {/if}
      <div class="facts">
        {#if d?.released}<span><Icon name="calendar" size={20} />{d.released}</span>{/if}
        {#if d?.controller}<span><Icon name="pad" size={20} />{CTRL[d.controller] ?? d.controller}</span>{/if}
        {#if d?.platforms.length}<span><Icon name="desktop" size={20} />{d.platforms.map(p => (p === 'windows' ? 'Windows' : p === 'linux' ? 'Linux, SteamOS' : 'Mac')).join(', ')}</span>{/if}
        {#if d?.modes?.length}<span><Icon name="users" size={20} />{d.modes.join(', ')}</span>{/if}
        {#if d?.achievements}<span><Icon name="trophy" size={20} />{d.achievements} achievements</span>{/if}
        {#if d?.dlc}<span><Icon name="plus" size={20} />{#if d.dlc === 1}1 add-on{:else}{d.dlc} add-ons{/if}</span>{/if}
        {#if d?.metacritic}<span><Icon name="star" size={20} />Metacritic {d.metacritic}</span>{/if}
      </div>
      <div class="acts" data-hint="pick">
        {#if mine}<button class="btn primary" data-f data-default onclick={() => { closeOv('storeitem'); playGame(mine) }}><Icon name="play" size={24} />Play</button>
          <button class="btn" data-f onclick={() => { closeOv('storeitem'); openGame(mine) }}>In your library</button>
        {:else if canOpen}
          <span class="pair">
            <button class="btn primary" data-f data-default onclick={best}><Icon name={c.price === 'Free' ? 'gift' : 'external'} size={24} />{c.price === 'Free' ? 'Claim' : 'Open'} in {appid0 ? 'Steam' : c.store || 'the store'}</button>
            <span class="dd">
              <button class="btn round" data-f onclick={toggle} aria-expanded={menu} aria-label="More stores"><span class="chev" class:up={menu}><Icon name="down" size={24} /></span></button>
              {#if menu}
                <div class="menu glass" bind:this={menuEl}>
                  {#each places as x}<button class="mi plain" data-f onclick={() => choose(x)}><span class="ml">{x.label}</span><span class="ms">{x.sub}</span></button>{/each}
                </div>
              {/if}
            </span>
          </span>
        {/if}
        <button class="btn" data-f data-default={canOpen || mine ? undefined : ''} data-wished={wished} onclick={wish}><Icon name="heart" size={24} />{wished ? 'On wishlist' : 'Wishlist'}</button>
        <button class="btn" data-f onclick={() => closeOv('storeitem')}>Close</button>
      </div>
    </div>
  </div>
  {#if pics.length}
    <div class="shots" data-hint="pick">
      {#if trailerThumb}<button class="sh plain" class:on={!shot} data-f onclick={() => (shot = null)} aria-label="Trailer"><img src={trailerThumb} alt="" loading="lazy" /><span class="pl"><Icon name="play" size={28} /></span></button>{/if}
      {#each pics as s, i}<button class="sh plain" class:on={shot === s.full} data-f onclick={() => (shot = shot === s.full ? null : s.full)} aria-label="Screenshot {i + 1}"><img src={s.thumb} alt="" loading="lazy" /></button>{/each}
    </div>
  {/if}
  <div class="cols">
    <div class="txt">
      {#if d?.about}<p class="about">{d.about}</p>{/if}
      {#if appid && !d}<div class="lead">Loading the store page...</div>{/if}
    </div>
    <div class="cmp" data-hint="pick">
      <div class="h2">Where to buy</div>
      <div class="note">{cmp && cmp.offers.length ? "Prices from CheapShark and GOG, each in its store's currency. A row opens that store's page." : 'Choose a store to open its page.'}</div>
      {#each cmp?.offers ?? [] as o, i}
        <button class="of plain" class:best={i === 0 && o.cur === 'USD'} data-f onclick={() => site(o.url, o.store)}>
          <span class="lg"><b>{o.store.slice(0, 1)}</b>{#if o.logo}<img src={o.logo} alt="" loading="lazy" onerror={e => (e.currentTarget as HTMLElement).remove()} />{/if}</span>
          <span class="os">{o.store}{#if i === 0 && o.cur === 'USD'}<em>Cheapest</em>{/if}</span>
          <span class="ow">{#if o.was}<s>{o.was}</s>{/if}</span>
          <span class="op">{o.price}</span>
          <span class="od">{#if o.off > 0}-{o.off}%{/if}</span>
          <Icon name="external" size={20} />
        </button>
      {/each}
      {#if ig}
        <button class="of plain" data-f onclick={() => site(ig!.url, 'Instant Gaming')}>
          <span class="lg"><b>I</b></span>
          <span class="os wide">Instant Gaming<em class="soft">Key reseller</em></span>
          <span class="op">{ig.price}</span>
          <span class="od"></span>
          <Icon name="external" size={20} />
        </button>
      {:else if ig === null}
        <button class="of plain" data-f onclick={() => site('https://www.instant-gaming.com/en/search/?q=' + q, 'Instant Gaming')}>
          <span class="lg"><b>I</b></span>
          <span class="os">Check price on Instant Gaming</span>
          <span class="ow"></span><span class="op"></span><span class="od"></span>
          <Icon name="external" size={20} />
        </button>
      {/if}
      <div class="note">{ig ? 'Instant Gaming sells keys, read from its public product page. Prices there are in euros.' : ig === null ? 'Instant Gaming has no PC key for this exact title that Obsydyn could find; its own search opens.' : 'Looking up Instant Gaming...'}</div>
    </div>
  </div>
 </div>
 <StoreHints sets={{ pick: [['A', 'Select'], ['Y', 'Wishlist'], ['B', 'Back']] }} floor={22} />
</div>
{/if}

<style>
  .si { position: absolute; inset: 0; z-index: 64; background: rgba(5, 6, 10, 0.92); backdrop-filter: blur(30px); animation: in 0.3s var(--ease); }
  .sc { position: absolute; inset: 0 0 64px 0; padding: 64px 96px 40px; overflow-y: auto; display: flex; flex-direction: column; gap: 34px; }
  @keyframes in { from { opacity: 0; } }
  .top { display: grid; grid-template-columns: 1040px 1fr; gap: 48px; align-items: start; }
  .media { position: relative; aspect-ratio: 16 / 9; border-radius: 34px; overflow: hidden; background: #000; box-shadow: 0 30px 80px rgba(0, 0, 0, 0.5); }
  .media::after { content: ''; position: absolute; inset: 0; pointer-events: none; border-radius: inherit; box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.06); }
  .im { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
  .info { display: flex; flex-direction: column; gap: 16px; padding-top: 4px; min-width: 0; }
  .h1 { font-size: 3rem; line-height: 1.05; }
  .tags { display: flex; gap: 8px; flex-wrap: wrap; }
  .tags i { font-style: normal; font-size: 0.95rem; font-weight: 650; padding: 6px 14px; border-radius: 14px; background: rgba(255, 255, 255, 0.08); border: 1px solid var(--line); }
  .pr { font-size: 2rem; font-weight: 750; display: flex; align-items: baseline; gap: 14px; }
  .pr s { color: var(--dim); font-weight: 500; font-size: 1.4rem; }
  .pr b { font-size: 1rem; padding: 4px 12px; border-radius: 12px; background: #fff; color: #0a0c14; }
  .low { margin-top: -8px; font-size: 1rem; color: var(--faint); }
  .rv { display: flex; flex-direction: column; gap: 8px; max-width: 520px; }
  .rl { display: flex; align-items: baseline; gap: 14px; font-size: 1.125rem; }
  .rl b { font-weight: 700; }
  .rl small { font-size: 0.9375rem; color: var(--dim); }
  .bar { display: block; height: 6px; border-radius: 3px; background: rgba(255, 255, 255, 0.12); overflow: hidden; }
  .bar u { display: block; height: 100%; border-radius: 3px; background: var(--ac2, var(--ac)); text-decoration: none; }
  .facts { display: flex; flex-direction: column; gap: 9px; color: var(--dim); font-size: 1.0625rem; }
  .facts span { display: flex; gap: 12px; align-items: center; }
  .acts { display: flex; gap: 12px; flex-wrap: wrap; margin-top: 6px; }
  .shots { display: flex; gap: 16px; overflow-x: auto; padding: 12px; margin: -12px; flex: none; scrollbar-width: none; }
  .sh { flex: none; width: 300px; aspect-ratio: 16 / 9; border-radius: 18px; overflow: hidden; border: 1px solid var(--line); transition: transform 0.2s var(--ease); }
  .sh img { width: 100%; height: 100%; object-fit: cover; display: block; }
  .sh.on { box-shadow: 0 0 0 4px var(--ac); }
  .sh:focus { transform: scale(1.06); box-shadow: 0 0 0 4px #fff; }
  .cols { display: grid; grid-template-columns: 1fr 700px; gap: 56px; align-items: start; }
  .about { font-size: 1.3125rem; line-height: 1.6; color: var(--dim); max-width: 900px; margin: 0; }
  .cmp { display: flex; flex-direction: column; gap: 8px; }
  .note { font-size: 0.9375rem; color: var(--faint); margin-bottom: 8px; }
  .lg { position: relative; width: 34px; height: 34px; display: grid; place-items: center; }
  .lg b { position: absolute; inset: 0; display: grid; place-items: center; border-radius: 9px; background: rgba(255, 255, 255, 0.12); font-size: 1rem; font-weight: 750; }
  .lg img { position: relative; max-width: 34px; max-height: 34px; border-radius: 8px; background: #0a0c14; }
  .os em.soft { background: rgba(255, 255, 255, 0.12); color: var(--dim); }
  .tags i.gp { background: var(--ac2, var(--ac)); color: #0a0c14; border-color: transparent; }
  .sh { position: relative; }
  .pl { position: absolute; inset: 0; display: grid; place-items: center; background: rgba(0, 0, 0, 0.35); }
  .of { display: grid; grid-template-columns: 34px 1fr 110px 120px 70px 28px; align-items: center; gap: 14px; padding: 14px 22px; border-radius: 22px; text-align: left; background: rgba(255, 255, 255, 0.05); border: 1px solid var(--line); font-size: 1.1875rem; }
  .of.best { background: rgba(255, 255, 255, 0.1); }
  .of:focus { background: #fff; color: #0a0c14; transform: scale(1.02); }
  .os { font-weight: 680; white-space: nowrap; display: flex; align-items: center; gap: 12px; }
  .os.wide { grid-column: 2 / 4; }
  .os em { font-style: normal; font-size: 0.75rem; font-weight: 750; letter-spacing: 0.08em; text-transform: uppercase; padding: 3px 10px; border-radius: 10px; background: var(--ac2, var(--ac)); color: #0a0c14; }
  .ow s { color: var(--faint); font-size: 1rem; }
  .op { font-weight: 750; text-align: right; }
  .od { color: var(--dim); font-size: 1rem; }
  .of:focus .ow s, .of:focus .od { color: rgba(10, 12, 20, 0.6); }
  .pair { display: inline-flex; gap: 10px; }
  .dd { position: relative; display: inline-flex; }
  .chev { display: inline-flex; transition: transform 0.2s var(--ease); }
  .chev.up { transform: rotate(180deg); }
  .menu { position: absolute; left: 0; top: calc(100% + 10px); z-index: 5; min-width: 420px; border-radius: 30px; padding: 10px; display: flex; flex-direction: column; gap: 4px; background: rgba(22, 24, 34, 0.97); box-shadow: 0 30px 70px rgba(0, 0, 0, 0.55); animation: drop 0.2s var(--ease); }
  @keyframes drop { from { opacity: 0; transform: translateY(-8px); } }
  .mi { display: flex; flex-direction: column; align-items: flex-start; gap: 2px; padding: 14px 20px; border-radius: 22px; text-align: left; }
  .ml { font-size: 1.25rem; font-weight: 700; }
  .ms { font-size: 0.95rem; color: var(--dim); }
  .mi:focus { background: #fff; color: #0a0c14; }
  .mi:focus .ms { color: rgba(10, 12, 20, 0.6); }
</style>
