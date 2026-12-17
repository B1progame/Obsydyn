<script lang="ts">
  import Art from './Art.svelte'
  import Backdrop from './Backdrop.svelte'
  import Library from './Library.svelte'
  import GameMusic from './GameMusic.svelte'
  import Hub from './Hub.svelte'
  import MyHub from './MyHub.svelte'
  import { tro, loadTrophies, done as trDone } from './trophies.svelte'
  import Logo from './Logo.svelte'
  let noLogo = $state<Record<string, boolean>>({})
  import Icon from './Icon.svelte'
  import { app, pv, topRow, byId, playSecs, lastPlayedText, playGame, profile, openOv, srcLabel, setG, rescan, toast, loadGames , openGame, isFav, toggleFav } from './state.svelte'
  import { t, duration } from './i18n'
  import { greeting } from './util'
  import { focusFirst, setTab } from './nav'
  import { fade, fly } from 'svelte/transition'
  import { hash } from './util'
  import { api, type NewsItem } from './api'
  import { news, newsFor } from './newsdata.svelte'
  import { since, gs } from './state.svelte'
  import FriendsStrip from './FriendsStrip.svelte'
  import { locale } from './lang.svelte'
  import { wx, city, deg, sky, loadWeather, weatherOn } from './weather.svelte'
  import { sentence, refreshSentences } from './sentences'
  import { wrappedSeason, openWrapped, buildWrapped, loadWrappedData } from './wrapdata.svelte'
  import { tf } from './lang.svelte'

  // the time, the weather and the sentence of the day
  let now = $state(new Date())
  const town = $derived(city())
  // new sentences from the web, once a day; the line changes when they arrive
  let fresh = $state(0)
  $effect(() => { refreshSentences().then(n => { if (n) fresh++ }) })
  const says = $derived(pv('sentence', 'day') === 'off' || fresh < 0 ? '' : sentence(pv('sentence', 'day'), now, app.lang))
  $effect(() => {
    loadWeather()
    const t = setInterval(() => { now = new Date(); if (!app.running.length) loadWeather() }, 10000)
    return () => clearInterval(t)
  })

  // Obsydyn Wrapped: from December to the end of January, when there is a year to look back on
  const wrapYear = wrappedSeason()
  $effect(() => { if (wrapYear !== null) { app.games.length; loadWrappedData() } })
  const row = $derived(topRow())
  const inLib = $derived(app.sel === '__lib')
  let libFull = $state(false)
  const full = $derived(inLib && libFull)
  let inHub = $state(false)
  $effect(() => { const h = (e: Event) => track((e as CustomEvent).detail); window.addEventListener('obs-focus', h); return () => window.removeEventListener('obs-focus', h) })
  function track(el: HTMLElement | null) { if (!el?.closest) return; libFull = !!el.closest('.libwrap'); inHub = !!el.closest('.hub') }
  const sel = $derived(byId(app.sel))
  const wrapOn = $derived(wrapYear !== null && !sel && !!buildWrapped(wrapYear))
  // The big background and the title's entrance follow the selection only once it rests: scrolling fast
  // through the row would otherwise start a crossfade for every game passed, a dozen of them over each other.
  let shown = $state(app.sel)
  let lastSel = 0, selT: ReturnType<typeof setTimeout> | undefined
  $effect(() => {
    const id = app.sel, now = performance.now(), quick = now - lastSel < 320
    lastSel = now; clearTimeout(selT)
    if (quick) selT = setTimeout(() => (shown = id), 260); else shown = id
    return () => clearTimeout(selT)
  })
  const bg = $derived(byId(shown))

  // Trailer rotation (an option, off by default): once a trailer has ended and the person has been idle for 10 seconds,
  // up to 10 other games of the row are shown one after another. Any input stops it and brings back the first game.
  const rotateOn = $derived(pv('rotate_trailers', 'false') === 'true' && !app.running.length && !app.ov.length && !!sel && !inLib && !inHub)
  let rotating = $state(false)
  let origin = ''
  let queue: string[] = []
  let idleAt = Date.now()
  let rotT: ReturnType<typeof setTimeout> | undefined
  function stopRotation() { clearTimeout(rotT); if (rotating) { rotating = false; if (origin && byId(origin)) app.sel = origin; queue = [] } }
  function nextInRotation() {
    clearTimeout(rotT)
    const id = queue.shift()
    if (!id) return stopRotation()
    app.sel = id
    // a game without a trailer shows its art for a while
    rotT = setTimeout(nextInRotation, 30000)
  }
  function whenIdle() {
    clearTimeout(rotT)
    if (rotating) return nextInRotation()
    rotT = setTimeout(() => {
      if (!rotateOn || Date.now() - idleAt < 9500) return
      origin = app.sel; rotating = true
      queue = row.filter(g => g.id !== origin).slice(0, 10).map(g => g.id)
      nextInRotation()
    }, Math.max(0, 10000 - (Date.now() - idleAt)))
  }
  $effect(() => {
    const seen = () => { idleAt = Date.now(); if (rotating) stopRotation() }
    const ev = ['keydown', 'pointerdown', 'pointermove', 'wheel', 'touchstart']
    ev.forEach(e => window.addEventListener(e, seen, { passive: true }))
    let last = ''
    const pad = setInterval(() => {
      const p = [...(navigator.getGamepads?.() ?? [])].find(x => x?.connected)
      const sig = p ? p.buttons.map(b => (b.pressed ? 1 : 0)).join('') + p.axes.map(a => (Math.abs(a) > 0.4 ? Math.sign(a) : 0)).join(',') : ''
      if (sig !== last && sig !== '') { if (last !== '') seen() }
      last = sig
    }, 200)
    return () => { ev.forEach(e => window.removeEventListener(e, seen)); clearInterval(pad); clearTimeout(rotT) }
  })
  // not shown any more (a game started, an overlay opened): the rotation ends
  $effect(() => { if (!rotateOn && rotating) stopRotation() })
  // with no trailer playing at all, the first rotation starts after a longer quiet time
  $effect(() => { if (rotateOn && !rotating && app.sel) { const t = setTimeout(() => { if (!rotating && Date.now() - idleAt > 40000) whenIdle() }, 41000); return () => clearTimeout(t) } })
  const hubOn = $derived((!!sel || !inLib) && inHub)
  const meOn = $derived(!sel && !inLib && inHub)
  const recent = $derived(byId(app.recent[0] ?? '') ?? row[0])
  // no made-up numbers: achievements show only once a store reports them
  $effect(() => { app.games.length; loadTrophies() })
  const ach = $derived.by<{ u: number; n: number } | null>(() => { const t = sel && tro.list?.find(x => x.game === sel.id); return t ? { u: trDone(t), n: t.list.length } : null })
  let busy = $state(false)

  // real news of the selected game (or the last played one), opened in the news page
  let latest = $state<NewsItem[]>([])
  const newsGame = $derived(sel ?? recent)
  $effect(() => {
    const g = newsGame
    latest = []
    if (!g || app.offline) return
    let gone = false
    newsFor(g).then(v => { if (!gone) latest = v })
    return () => { gone = true }
  })
  function openNews() { if (!newsGame || !latest.length) return; news.title = newsGame.title; news.items = latest; news.at = 0; openOv('news') }
  // this PC, as it is: free space where your games and files live, the controller, the network
  let disk = $state<[number, number]>([0, 0])
  let pad = $state('')
  $effect(() => {
    api.diskSpace().then(d => (disk = d)).catch(() => {})
    const look = () => { const p = [...(navigator.getGamepads?.() ?? [])].find(x => x?.connected); pad = p ? p.id.replace(/\(.*?\)/g, '').replace(/\s+/g, ' ').trim().slice(0, 40) : '' }
    look()
    const t = setInterval(look, 3000)
    return () => clearInterval(t)
  })
  const gb = (b: number) => b >= 1e12 ? (b / 1e12).toFixed(1).replace(/\.0$/, '') + ' TB' : Math.round(b / 1e9) + ' GB'

  async function find() { busy = true; const n = await rescan(); busy = false; toast(n ? `Found ${n} games` : 'No games found yet. Add a folder in Settings, Library.') }
  function open(id: string) { openGame(byId(id)) }
  // with a mouse the first click selects a tile and the second opens it; Enter and the A button open at once
  let selAtPress = ''
  function tileClick(e: MouseEvent, id: string) { if (e.detail > 0 && selAtPress !== id) return; open(id) }
</script>

<section class="home">
  <GameMusic />
  {#if row.length === 0}
    <div class="empty">
      <div class="gem"><Logo size={96} glow /></div>
      <h1 class="h1">{t('empty.title')}</h1>
      <p class="muted">{t('empty.text')}</p>
      <div class="acts">
        <button class="btn primary" data-f data-default onclick={find}>{busy ? t('loadingGames') + '…' : t('scan')}</button>
        <button class="btn" data-f onclick={() => openOv('scan')}>{t('addFolder')}</button>
      </div>
    </div>
  {:else}
    {#key bg?.id ?? 'home'}
      <div class="backdrop" in:fade={{ duration: 900 }} out:fade={{ duration: 900 }}>{#if bg}<Backdrop g={bg} mode={pv('reduce_motion', 'false') === 'true' ? 'still' : rotating ? 'trailer' : gs('motion:' + bg.id, '') || pv('bg_motion', 'drift')} onended={pv('rotate_trailers', 'false') === 'true' ? whenIdle : undefined} />{/if}</div>
    {/key}
    <div class="shade"></div>

    <div class="tiles enter-tiles" class:away={full || hubOn} role="group" aria-label="Your games" data-nohover onpointerdown={() => (selAtPress = app.sel)}>
      <span class="cap">Your games</span>
      <button class="tile home plain" class:sel={!sel && !inLib} data-entry={!sel && !inLib ? "" : undefined} data-f data-default onfocus={() => (app.sel = '')} onclick={() => (app.sel = '')} aria-label="Home"><span class="gemw"><Logo size={112} glow /></span></button>
      {#each row as g (g.id)}
        <button class="tile plain" class:sel={sel?.id === g.id} data-entry={sel?.id === g.id ? "" : undefined} data-f onfocus={() => (app.sel = g.id)} onclick={e => tileClick(e, g.id)} title={g.title}>
          <Art {g} />
          {#if g.coop}<i class="badge"><Icon name="users" size={18} /></i>{/if}
          {#if sel?.id === g.id}<span class="name">{g.title}</span>{/if}
        </button>
      {/each}
      <button class="tile lib plain" class:sel={inLib} data-entry={inLib ? "" : undefined} data-f onfocus={() => (app.sel = '__lib')} onclick={() => (document.querySelector('.libwrap [data-f]') as HTMLElement | null)?.focus()} aria-label="Library"><Icon name="library" size={40} sw={1.4} /><span class="lt">Library</span></button>
    </div>

    {#if inLib}
      <div class="libwrap"><Library embedded {full} /></div>
    {:else}
    <div class="hero enter-hero" class:away={hubOn}>
      {#key bg?.id ?? 'home'}
      <div class="heroin" in:fly={{ y: 22, duration: 650, delay: 120 }}>
      {#if sel}
        <div class="eyebrow">{sel.sub}</div>
        {#if sel.img?.logo && !noLogo[sel.id]}<h1 class="logo"><img src={sel.img.logo} alt={sel.title} onerror={() => (noLogo[sel.id] = true)} /></h1>{:else}<h1 class="h1 title">{sel.title}</h1>{/if}
        <div class="acts">
          <button class="btn primary" data-f data-entry onclick={() => playGame(sel)}><Icon name="play" size={26} />{app.running.some(r => r.game === sel.id) ? t('resume') : (playSecs(sel) > 0 ? t('resume') : t('play'))}</button>
          <button class="btn round fav" class:on={isFav(sel.id)} data-f onclick={() => toggleFav(sel.id)} aria-label={isFav(sel.id) ? 'Remove from favorites' : 'Add to favorites'}><Icon name="heart" size={28} /></button>
          <button class="btn round" data-f onclick={() => open(sel.id)} aria-label={t('options')}><Icon name="dots" size={30} /></button>
          </div>
        <div class="facts">
          <span class="chipf glass"><Icon name="clock" size={20} /><b>{duration(playSecs(sel))}</b>{t('played')}</span>
          <span class="chipf glass"><Icon name="play" size={20} /><b>{lastPlayedText(sel) || t('never')}</b></span>
          {#if sel.coop}<span class="chipf glass"><Icon name="users" size={20} /><b>{sel.guestFriendly ? 'Guests welcome' : 'Needs an account'}</b></span>{/if}
        </div>
      {:else}
        <div class="eyebrow">{greeting(now)}</div>
        <h1 class="h1 title">{profile()?.name}</h1>
        {#if says}<p class="says">{says}</p>{/if}
        <div class="clock">
          <div>{now.toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' })}<small>{now.toLocaleDateString(locale(), { weekday: 'long', day: 'numeric', month: 'long' })}</small></div>
          {#if weatherOn()}
            <button class="wx plain" data-f onclick={() => openOv('weather')}>
              {#if wx.now}{@const s = sky(wx.now.code, wx.now.day)}<Icon name={s.icon} size={54} sw={1.3} /><span class="wt"><span data-raw>{deg(wx.now.temp)}</span><small><span>{s.text}</span><span data-raw>{town?.name}</span></small></span>
              {:else}<Icon name="suncloud" size={54} sw={1.3} /><span class="wt"><small>{town ? (wx.failed ? 'Weather not available' : 'Looking at the sky…') : 'Add your weather'}</small></span>{/if}
            </button>
          {/if}
        </div>
        {#if recent}
          <div class="acts"><button class="btn primary" data-f onclick={() => playGame(recent)}><Icon name="play" size={26} />{t('continue')}: {recent.title}</button></div>
        {/if}
        {#if gs('friends_strip', 'false') === 'true'}<FriendsStrip />{/if}
      {/if}
      </div>
      {/key}
    </div>

    <div class="cards" class:two={!!sel} class:away={hubOn}>
      {#if sel}
        {#if ach}
          <button class="card glass plain enter-card" data-f onclick={() => { tro.open = sel.id; openOv('trophies') }}>
            <span class="eyebrow">Trophies</span>
            <span class="big">{ach.u}<small>of {ach.n}</small></span>
            <span class="bar"><i style:width="{(ach.u / ach.n) * 100}%"></i></span>
          </button>
        {/if}
        {#if latest[0]}
          <button class="card glass plain enter-card" data-f onclick={openNews}>
            <span class="eyebrow">{t('news')}</span>
            <span class="head">{latest[0].title}</span>
            <span class="muted small">{latest[0].feed} · {since(latest[0].date)}</span>
          </button>
        {/if}
      {:else}
        {#if wrapOn && wrapYear !== null}
          <button class="card glass plain enter-card wrapcard" data-f onclick={() => openWrapped(wrapYear)}>
            <span class="eyebrow">Obsydyn Wrapped</span>
            <span class="head">{tf('Your {0} in games', wrapYear)}</span>
            <span class="muted small">Watch your year</span>
          </button>
        {/if}
        <button class="card glass plain enter-card" data-f onclick={() => (document.querySelector('.hub.me [data-f]') as HTMLElement | null)?.focus({ preventScroll: true })}>
          <span class="eyebrow">{t('stats')}</span>
          <span class="big">{app.games.length}<small>games</small></span>
          <span class="muted small">{app.running.length ? 'A game is running' : 'Nothing running'}</span>
        </button>
        {#if latest[0] && recent}
          <button class="card glass plain enter-card" data-f onclick={openNews}>
            <span class="eyebrow">{t('news')} · {recent.title}</span>
            <span class="head">{latest[0].title}</span>
            <span class="muted small">{latest[0].feed} · {since(latest[0].date)}</span>
          </button>
        {/if}
        <button class="card glass plain enter-card" data-f onclick={() => openOv('system')}>
          <span class="eyebrow">System</span>
          <span class="head">{disk[1] ? `${gb(disk[0])} free of ${gb(disk[1])}` : 'This PC'}</span>
          <span class="muted small">{pad || 'No controller'}  ·  {app.offline ? 'Offline' : 'Online'}</span>
        </button>
      {/if}
    </div>
    {#if sel}{#key sel.id}<Hub g={sel} on={hubOn} {ach} />{/key}{:else}<MyHub on={meOn} />{/if}
    {/if}
  {/if}
</section>

<svelte:window onfocusin={e => track(e.target as HTMLElement)} />

<style>
  .home { position: absolute; inset: 0; }
  .backdrop { position: absolute; inset: 0; overflow: hidden; }
  .logo { margin: 0; height: 150px; display: flex; align-items: flex-end; }
  .logo img { max-height: 150px; max-width: 620px; object-fit: contain; object-position: left bottom; filter: drop-shadow(0 6px 24px rgba(0, 0, 0, 0.6)); }
  .heroin { display: flex; flex-direction: column; gap: 18px; }
  .shade { position: absolute; inset: 0; background: radial-gradient(90% 70% at 18% 82%, rgba(4, 5, 9, 0.78), rgba(4, 5, 9, 0) 70%), linear-gradient(0deg, rgba(4, 5, 9, 0.9) 0%, rgba(4, 5, 9, 0) 38%), linear-gradient(180deg, rgba(4, 5, 9, 0.45) 0%, rgba(4, 5, 9, 0) 20%); }

  .cap { position: absolute; left: 6px; top: -28px; font-size: 0.9375rem; font-weight: 650; letter-spacing: 0.1em; text-transform: uppercase; color: var(--faint); }
  .tiles { position: absolute; left: 96px; top: 142px; display: flex; align-items: flex-start; gap: 14px; height: 176px; z-index: 5; max-width: 1800px; }
  .tile { position: relative; width: 96px; height: 96px; border-radius: 28px; overflow: hidden; flex: none; border: 0; transition: width 0.5s var(--spring), height 0.5s var(--spring), box-shadow 0.3s, transform 0.3s; display: grid; place-items: center; color: var(--ink); box-shadow: 0 14px 34px rgba(0, 0, 0, 0.4); }
  /* the selected tile is large and quiet; the bright ring belongs to the one that has focus, so while the top bar or
     a button below has it, the tile only shows where you will come back to */
  .tile.sel, .tile:focus { width: 176px; height: 176px; border-radius: 44px; box-shadow: 0 0 0 2px rgba(255, 255, 255, 0.4), 0 36px 80px rgba(0, 0, 0, 0.6); z-index: 6; }
  .tile:focus { box-shadow: 0 0 0 3px rgba(255, 255, 255, 0.95), 0 36px 80px rgba(0, 0, 0, 0.6), 0 0 100px color-mix(in srgb, var(--ac) 45%, transparent); }
  .tile:not(.sel):not(:focus):hover { transform: translateY(-4px); box-shadow: 0 0 0 2px rgba(255, 255, 255, 0.55), 0 20px 44px rgba(0, 0, 0, 0.5); }
  .tiles:has(.tile:focus) .tile.sel:not(:focus) { box-shadow: 0 14px 34px rgba(0, 0, 0, 0.4); }
  /* the gem is drawn large and scaled down while the tile is small, so it stays sharp and fills the grown tile */
  /* placed from the middle: the gem is larger than the small tile, so a grid cell would push it to the lower right */
  .gemw { position: absolute; left: 50%; top: 50%; margin: -58px 0 0 -56px; transform: scale(0.5); transition: transform 0.5s var(--spring); }
  .tile.home.sel .gemw, .tile.home:focus .gemw { transform: scale(1); }
  .tile.home.sel, .tile.home:focus { background: radial-gradient(70% 70% at 50% 45%, color-mix(in srgb, var(--ac) 26%, transparent), transparent 75%), linear-gradient(150deg, rgba(255, 255, 255, 0.2), rgba(255, 255, 255, 0.05)), rgba(10, 12, 22, 0.5); }
  .tile.lib { flex-direction: column; gap: 8px; }
  .tile.lib .lt { font-size: 0.8125rem; font-weight: 650; }
  .tile.lib.sel, .tile.lib:focus { width: 120px; height: 120px; border-radius: 34px; }
  .tiles { transition: transform 0.5s var(--ease), opacity 0.4s; }
  .hero, .cards { transition: transform 0.55s var(--ease), opacity 0.4s; }
  .hero.away, .cards.away { transform: translateY(-260px) !important; opacity: 0 !important; pointer-events: none; animation: none !important; }
  .tiles.away { transform: translateY(-230px) !important; opacity: 0 !important; pointer-events: none; animation: none; }
  .libwrap { position: absolute; inset: 0; z-index: 4; }
  .tile.home, .tile.lib { background: linear-gradient(150deg, rgba(255, 255, 255, 0.16), rgba(255, 255, 255, 0.04)), rgba(10, 12, 22, 0.42); backdrop-filter: blur(24px) saturate(1.8); text-shadow: 0 1px 8px rgba(0, 0, 0, 0.5); }
  .name { position: absolute; left: 0; right: 0; bottom: 0; padding: 44px 16px 16px; text-align: center; font-size: 1.0625rem; font-weight: 650; background: linear-gradient(0deg, rgba(4, 5, 9, 0.86), rgba(4, 5, 9, 0.5) 55%, transparent); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; text-shadow: 0 1px 10px rgba(0, 0, 0, 0.6); }
  /* real cover art already carries the game's name (and the hero below repeats it): no label on top */
  .tile:has(:global(.art img.on)) .name { display: none; }
  .badge { position: absolute; top: 10px; right: 10px; width: 30px; height: 30px; border-radius: 50%; display: grid; place-items: center; background: rgba(0, 0, 0, 0.5); backdrop-filter: blur(10px); }

  .hero { position: absolute; left: 96px; top: 352px; width: 1200px; z-index: 5; }
  .title { font-size: 6.2rem; font-weight: 800; letter-spacing: -0.045em; line-height: 0.95; max-width: 1200px; text-wrap: balance; text-shadow: 0 6px 50px rgba(0, 0, 0, 0.55); }
  .acts { display: flex; align-items: center; gap: 14px; margin-top: 6px; }
  .facts { display: flex; gap: 12px; margin-top: 2px; }
  .chipf { display: inline-flex; align-items: center; gap: 10px; height: 46px; padding: 0 20px 0 16px; border-radius: 23px; font-size: 1rem; font-weight: 550; color: var(--dim); }
  .chipf b { color: var(--ink); font-weight: 650; }
  .says { font-size: 1.5rem; font-weight: 480; color: rgba(244, 246, 251, 0.86); max-width: 900px; margin-top: -2px; text-shadow: 0 2px 18px rgba(0, 0, 0, 0.5); }
  .clock { font-size: 2.6rem; font-weight: 300; letter-spacing: -0.02em; display: flex; align-items: center; gap: 22px; text-shadow: 0 2px 18px rgba(0, 0, 0, 0.45); }
  .clock > div { display: flex; flex-direction: column; gap: 4px; } .clock small { font-size: 1.125rem; font-weight: 520; color: rgba(244, 246, 251, 0.76); letter-spacing: 0; }
  .wx { display: flex; align-items: center; gap: 18px; padding: 10px 24px 10px 20px; border-radius: 28px; text-align: left; font-weight: inherit; letter-spacing: inherit; }
  .wx:focus { background: #f3f5fc; color: #0a0c14; text-shadow: none; } .wx:focus small { color: rgba(10, 12, 20, 0.66); }
  .wt { display: flex; flex-direction: column; gap: 4px; line-height: 1.18; } .wt small { display: flex; gap: 10px; }

  .cards { position: absolute; left: 96px; right: 96px; bottom: 56px; display: grid; grid-template-columns: repeat(4, 1fr); gap: 18px; z-index: 5; }
  .cards.two { grid-template-columns: repeat(2, minmax(0, 520px)); }
  .card { height: 140px; border-radius: 34px; padding: 24px 30px 22px; justify-content: space-between; display: flex; flex-direction: column; align-items: flex-start; gap: 6px; text-align: left; overflow: hidden; }
  .card:focus { transform: translateY(-6px) scale(1.02); box-shadow: 0 0 0 3px #fff, 0 30px 70px rgba(0, 0, 0, 0.5); }
  .card .eyebrow { font-size: 0.8125rem; }
  .big { font-size: 2.2rem; font-weight: 760; letter-spacing: -0.03em; line-height: 1; }
  .big small { font-size: 1.1875rem; color: var(--dim); font-weight: 600; letter-spacing: 0; margin-left: 10px; }
  .head { font-size: 1.1875rem; font-weight: 650; line-height: 1.22; letter-spacing: -0.01em; display: -webkit-box; -webkit-line-clamp: 2; line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
  .small { font-size: 0.9375rem; }
  .wrapcard { background: linear-gradient(150deg, color-mix(in srgb, var(--ac) 34%, rgba(255, 255, 255, 0.1)), rgba(255, 255, 255, 0.04)); }
  .bar { width: 100%; height: 6px; border-radius: 3px; background: rgba(255, 255, 255, 0.14); overflow: hidden; margin-top: auto; }
  .bar i { display: block; height: 100%; background: linear-gradient(90deg, var(--ac), var(--ac2)); border-radius: 3px; transition: width 1s linear; }

  .empty { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 20px; text-align: center; }
  .empty .gem { width: 132px; height: 132px; border-radius: 40px; display: grid; place-items: center; background: linear-gradient(150deg, rgba(255, 255, 255, 0.16), rgba(255, 255, 255, 0.04)); margin-bottom: 14px; }
  .empty p { font-size: 1.375rem; max-width: 640px; }
  .empty .acts { margin-top: 18px; }
  .fav.on { color: #ff8fa8; }
  .fav.on :global(svg path) { fill: currentColor; }
</style>