<script lang="ts">
  // Choosing a game's cover, background or logo: every picture SteamGridDB has for it (with the
  // person's free key), a picture from this PC, or back to automatic.
  import Icon from './Icon.svelte'
  import AskText from './AskText.svelte'
  import { app, gs, closeOv, openOv, setLook, lookOf, toast } from './state.svelte'
  import { openSite } from './web.svelte'
  import { api, type ArtChoices, type WebPic, type SgdbGame } from './api'
  import { steamIdOf } from './steamid'
  import { searchName, searchNames, imageQuery, exactHit } from './artname'
  import { setG } from './state.svelte'
  import { backHandlers, focusFirst } from './nav'
  import { onMount } from 'svelte'
  import { tr, tf } from './lang.svelte'
  import { tick } from 'svelte'

  // what pictures are searched under: a Minecraft profile or a version number is not a game name
  const name0 = searchName(app.pic!.g.title, app.pic!.g.source)
  // a program from the PC's apps starts a game under another name: that name is searched when the title's own finds nothing
  const alt = searchNames(app.pic!.g.title, app.pic!.g.source, app.pic!.g.native_id).at(-1) ?? name0
  const KINDS = [['tile', 'Cover'], ['hero', 'Background'], ['logo', 'Logo']] as const
  type Kind = (typeof KINDS)[number][0]
  const g = $derived(app.pic!.g)
  let kind = $state<Kind>(app.pic!.kind)
  let choices = $state<ArtChoices | null>(null)
  let status = $state<'loading' | 'ok' | 'nokey' | 'nogame' | 'error'>('loading')
  let err = $state('')
  let file = $state<HTMLInputElement | null>(null)
  const current = $derived(g.img?.[kind])
  const own = $derived(!!lookOf(g.id)[kind])
  const none = $derived(lookOf(g.id)[kind] === 'none')
  const list = $derived(choices?.[kind] ?? [])

  // pictures from the web, no key needed: Steam's own art when the game is on Steam, and the cover
  // from the game's Wikipedia article
  let web = $state<Record<Kind, [string, string][]>>({ tile: [], hero: [], logo: [] })
  onMount(async () => {
    if (app.offline) return
    const [appid, wiki] = await Promise.all([
      steamIdOf(g, name0).catch(() => null),
      api.webArt(name0).catch(() => null),
    ])
    const out: Record<Kind, [string, string][]> = { tile: [], hero: [], logo: [] }
    if (appid) {
      const st = `https://cdn.cloudflare.steamstatic.com/steam/apps/${appid}/`
      out.tile.push([st + 'library_600x900_2x.jpg', 'Steam']); out.hero.push([st + 'library_hero.jpg', 'Steam']); out.logo.push([st + 'logo.png', 'Steam'])
    }
    if (wiki) out.tile.push([wiki, 'Web'])
    web = out
  })
  const webList = $derived(web[kind].filter(([u]) => u !== current && !badWeb[u]))
  let badWeb = $state<Record<string, boolean>>({})

  // SteamGridDB: the game remembered for this entry, else the cleaned-up name (and Steam's id for a Steam game)
  let sgName = $state(name0)
  let sgGames = $state<SgdbGame[] | null>(null)
  let sgBusy = $state(false)
  let sgAsk = $state(false)
  async function loadSg(id?: number) {
    const key = gs('sgdb_key', '')
    if (!key) { status = 'nokey'; return }
    status = 'loading'
    try {
      choices = id ? await api.sgdbChoicesId(key, id) : await api.sgdbChoices(key, sgName, g.source === 'steam' ? g.native_id : null)
      status = 'ok'; sgGames = null
    } catch (e) {
      err = String(e)
      status = /not found/i.test(err) ? 'nogame' : 'error'
      if (status === 'nogame' && !id && alt !== sgName) { sgName = alt; await loadSg(); return }
      if (status === 'nogame') showGames(sgName, true)
    }
  }
  /** The games SteamGridDB knows under a name, to choose from when the first search found none (or the wrong one). */
  async function showGames(term: string, auto = false) {
    const key = gs('sgdb_key', '')
    if (!key || term.trim().length < 2) return
    sgName = term.trim(); sgBusy = true
    sgGames = await api.sgdbGames(key, sgName).catch(() => [])
    sgBusy = false
    // a hit with the very same name (case, marks and edition words aside) is taken by itself; the others stay in the list
    const hit = exactHit(sgName, sgGames)
    if (hit && auto) { await takeGame(hit); return }
    await tick(); setTimeout(() => focusFirst('.lp .grid [data-f]'), 60)
  }
  function showGamesAgain() { status = 'nogame'; showGames(sgName) }
  async function takeGame(x: SgdbGame) {
    await setG('sgid:' + g.id, String(x.id))
    sgName = x.name
    await loadSg(x.id)
  }
  onMount(() => { const saved = parseInt(gs('sgid:' + g.id, '')); loadSg(saved > 0 ? saved : undefined) })
  $effect(() => { kind; setTimeout(() => focusFirst('.lp .grid [data-f]'), 80) })
  $effect(() => { backHandlers.look = () => (ask ? (ask = false) : closeOv('look')); return () => { delete backHandlers.look } })

  async function pick(url: string) { await setLook(g, kind, url); toast(url === 'none' ? 'Picture removed' : url ? 'Picture changed' : 'Back to the automatic picture') }

  // the shape each picture is shown in
  const SIZE: Record<Kind, [number, number] | null> = { tile: [600, 900], hero: null, logo: null }
  // any picture (a file, the clipboard, a link, a search result): cut to the shape it is shown in, kept small
  let working = $state(false)
  async function use(src: string, revoke = false) {
    const img = new Image()
    img.src = src
    try { await img.decode() } catch { toast('This picture cannot be read'); return }
    const c = document.createElement('canvas')
    const box = SIZE[kind]
    if (box) {
      const [w, h] = box
      c.width = w; c.height = h
      const s = Math.max(w / img.naturalWidth, h / img.naturalHeight)
      const dw = img.naturalWidth * s, dh = img.naturalHeight * s
      c.getContext('2d')!.drawImage(img, (w - dw) / 2, (h - dh) / 2, dw, dh)
    } else {
      // a background keeps its own shape and is only made smaller: it was cut to 1920 x 620 once, which a TV showed blurred
      const [mw, mh] = kind === 'hero' ? [2560, 1440] : [800, 300]
      const s = Math.min(1, kind === 'hero' ? Math.max(mw / img.naturalWidth, mh / img.naturalHeight) : Math.min(mw / img.naturalWidth, mh / img.naturalHeight), 4096 / img.naturalWidth, 4096 / img.naturalHeight)
      c.width = Math.round(img.naturalWidth * s); c.height = Math.round(img.naturalHeight * s)
      c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height)
    }
    if (revoke) URL.revokeObjectURL(src)
    await pick(kind === 'logo' ? c.toDataURL('image/png') : c.toDataURL('image/jpeg', 0.86))
  }
  async function fromBlob(f: Blob) {
    if (!f.type.startsWith('image/')) return false
    await use(URL.createObjectURL(f), true)
    return true
  }
  async function fromPc(e: Event) {
    const f = (e.target as HTMLInputElement).files?.[0]
    if (f) await fromBlob(f)
    ;(e.target as HTMLInputElement).value = ''
  }
  async function fromLink(url: string) {
    if (app.offline) { toast('Offline. This needs the internet.'); return }
    working = true
    try { await use(await api.artFetchAny(url.trim())) } catch (e) { toast(/https/.test(String(e)) ? 'Only https links work' : 'That link did not give a picture') }
    working = false
  }

  // the clipboard: a copied picture, or a copied link to one (from the web search, or from Google Images)
  const isLink = (t: string) => /^https:\/\/\S+$/i.test(t.trim())
  async function paste() {
    try {
      for (const it of await navigator.clipboard.read()) {
        const type = it.types.find(t => t.startsWith('image/'))
        if (type) { working = true; const ok = await fromBlob(await it.getType(type)); working = false; if (ok) return }
      }
    } catch { /* not allowed, or no picture: the text is tried next */ }
    try {
      const t = (await navigator.clipboard.readText()).trim()
      if (isLink(t)) { await fromLink(t); return }
    } catch { /* ignore */ }
    toast('Nothing to paste. Copy a picture or a link to one, then press Paste.')
  }
  async function onPaste(e: ClipboardEvent) {
    if (ask) return
    const d = e.clipboardData
    if (!d) return
    const f = [...d.files].find(x => x.type.startsWith('image/'))
    if (f) { e.preventDefault(); await fromBlob(f); return }
    const t = d.getData('text')
    if (isLink(t)) { e.preventDefault(); await fromLink(t) }
  }

  // pictures found on the open web (Openverse, Wikimedia Commons), for the words the person types
  let ask = $state(false)
  let query = $state('')
  let found = $state<WebPic[]>([])
  let finding = $state(false)
  let searched = $state(false)
  async function find(q: string) {
    query = q.trim()
    if (query.length < 2) return
    if (app.offline) { toast('Offline. This needs the internet.'); return }
    finding = true; searched = true
    try { found = await api.webImages(query) } catch { found = []; toast('The search did not work') }
    finding = false
    await tick(); setTimeout(() => focusFirst('.lp .grid [data-f]'), 60)
  }
  const foundList = $derived(found.filter(p => !badWeb[p.thumb]))
  async function useFound(p: WebPic) { await fromLink(p.url) }
  function googleImages() { openSite('https://www.google.com/search?tbm=isch&q=' + encodeURIComponent(imageQuery(g.title, g.source, kind)), 'Google Images', 'game') }
</script>

<div class="lp lg-scrim">
  <div class="panel lg" data-ov>
    <div class="top lg-rise" style:--i="0">
      <span class="lg-orb"><Icon name="image" size={30} sw={1.5} /></span>
      <div class="ttl">
        <div class="lg-cap cg">{g.title}</div>
        <div class="lg-title">Look</div>
      </div>
      <div class="tabs lg-inset quiet">{#each KINDS as [k, l]}<button class="lg-pill sm" class:pri={kind === k} data-f onclick={() => (kind = k)}>{tr(l)}</button>{/each}</div>
      <div class="acts">
        {#if own}<button class="lg-pill sm" data-f onclick={() => pick('')}><Icon name="refresh" size={22} />Automatic</button>{/if}
        <button class="lg-pill sm pri" data-f onclick={() => closeOv('look')}>Done</button>
      </div>
    </div>
    <div class="tools lg-rise" style:--i="1">
      <button class="lg-pill sm" data-f onclick={() => (ask = true)}><Icon name="search" size={22} />{tr('Search pictures')}</button>
      {#if gs('sgdb_key', '') && status !== 'nogame'}<button class="lg-pill sm" data-f onclick={() => showGamesAgain()}><Icon name="refresh" size={22} />{tr('Other game')}</button>{/if}
      <button class="lg-pill sm" data-f onclick={googleImages}><Icon name="globe" size={22} />{tr('Google Images')}</button>
      <button class="lg-pill sm" data-f onclick={paste}><Icon name="plus" size={22} />{tr('Paste picture or link')}</button>
      <button class="lg-pill sm" data-f onclick={() => file?.click()}><Icon name="image" size={22} />{tr('From this PC')}</button>
      <span class="hint">{tr('Google Images opens in Obsydyn. Copy a picture or its link there, then press Paste.')}</span>
    </div>
    <div class="grid scroll {kind}">
      {#if current}<button class="pic lg-inset cur" data-f onclick={() => pick('none')} title={tr('Remove this picture')}><span class="im"><img src={current} alt="" referrerpolicy="no-referrer" /></span><i>In use</i><span class="rm"><Icon name="x" size={18} />Remove</span></button>{/if}
      <button class="pic lg-inset quiet nopic" class:on={none} data-f onclick={() => pick(none ? '' : 'none')}><span class="lg-orb"><Icon name={none ? 'refresh' : 'x'} size={30} sw={1.5} /></span><b>{none ? 'Use the automatic picture' : 'No picture'}</b><small>{none ? 'Removed. Press to bring it back.' : kind === 'logo' ? 'Show the name as text' : 'Use the drawn artwork'}</small></button>
      {#each webList as [url, from] (url)}
        <button class="pic lg-inset" data-f onclick={() => pick(url)}><span class="im"><img src={url} alt="" loading="lazy" referrerpolicy="no-referrer" onerror={() => (badWeb[url] = true)} /></span><i class="src">{from}</i></button>
      {/each}
      {#each foundList as p (p.url)}
        <button class="pic lg-inset" data-f disabled={working} onclick={() => useFound(p)} title={p.title}><span class="im"><img src={p.thumb} alt="" loading="lazy" referrerpolicy="no-referrer" onerror={() => (badWeb[p.thumb] = true)} /></span><i class="src">{p.from}</i></button>
      {/each}
      {#if finding}<div class="msg lg-inset quiet">Searching the web…</div>
      {:else if searched && !foundList.length}<div class="msg lg-inset quiet">No pictures found for this search. Try other words, or Google Images.</div>{/if}
      {#if status === 'loading'}<div class="msg lg-inset quiet">Looking for pictures…</div>
      {:else if status === 'nokey'}
        <div class="note lg-inset"><span class="lg-orb"><Icon name="key" size={28} sw={1.5} /></span>
          <div class="nt"><div class="h3">Hundreds of pictures to choose from</div><div class="lg-sub">Add a free SteamGridDB key in Settings, Library, Game artwork. Until then: a picture from this PC.</div></div>
          <button class="lg-pill sm" data-f onclick={() => { closeOv('look'); app.settingsCat = 'library'; openOv('settings') }}><Icon name="key" size={22} />Add a key</button></div>
      {:else if status === 'nogame'}
        <div class="note lg-inset"><span class="lg-orb"><Icon name="search" size={28} sw={1.5} /></span>
          <div class="nt"><div class="h3">{tf('SteamGridDB has no game called {0}', sgName.replace(/(^|\s)(\p{L})/gu, (_m, a, b) => a + b.toUpperCase()))}</div><div class="lg-sub">{tr('Pick the game it is, or type another name.')}</div></div>
          <button class="lg-pill sm" data-f onclick={() => (sgAsk = true)}><Icon name="search" size={22} />{tr('Type a name')}</button></div>
        {#if sgBusy}<div class="msg lg-inset quiet">{tr('Looking for games…')}</div>{/if}
        {#each sgGames ?? [] as x (x.id)}
          <button class="pic lg-inset tilepic" data-f onclick={() => takeGame(x)} title={x.name}><span class="im">{#if x.thumb}<img src={x.thumb} alt="" loading="lazy" />{/if}</span><i class="src">{x.name}{x.year ? ' · ' + x.year : ''}</i></button>
        {/each}
      {:else if status === 'error'}<div class="msg lg-inset quiet">{err.includes('not found') ? 'SteamGridDB has no pictures for this game.' : 'The pictures could not be loaded. ' + err}</div>
      {:else}
        {#each list as [full, thumb] (full)}
          <button class="pic lg-inset" class:on={full === current} data-f onclick={() => pick(full)}><span class="im"><img src={thumb} alt="" loading="lazy" /></span></button>
        {:else}<div class="msg lg-inset quiet">SteamGridDB has no {kind === 'tile' ? 'covers' : kind === 'hero' ? 'backgrounds' : 'logos'} for this game yet.</div>{/each}
      {/if}
    </div>
    <input bind:this={file} type="file" accept="image/*" hidden onchange={fromPc} />
  </div>
</div>
<svelte:window onpaste={onPaste} />
{#if sgAsk}<AskText title="Name of the game" desc="What SteamGridDB should look for, for example Minecraft" value={sgName} saveLabel="Search" onsave={v => showGames(v, true)} onclose={() => (sgAsk = false)} />{/if}
{#if ask}<AskText title="Search pictures" desc="Words to look for, for example the name of the game" value={query || name0} saveLabel="Search" onsave={find} onclose={() => (ask = false)} />{/if}

<style>
  .lp { z-index: 70; animation: in 0.3s var(--ease); }
  @keyframes in { from { opacity: 0; } }
  .panel { width: 1640px; max-width: calc(1920px - 64px); box-sizing: border-box; height: 920px; max-height: calc(1080px - 64px); padding: 36px 44px 34px; display: flex; flex-direction: column; gap: 24px; }
  .top { display: flex; align-items: center; gap: 22px; padding-bottom: 24px; border-bottom: 1px solid rgba(255, 255, 255, 0.1); }
  .top .lg-orb { --s: 64px; }
  .ttl { display: flex; flex-direction: column; gap: 6px; min-width: 0; max-width: 380px; }
  .cg { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .tabs { display: flex; gap: 10px; padding: 8px; border-radius: 999px; margin-left: 18px; }
  .tabs .lg-pill { height: 50px; padding: 0 24px; }
  .tabs .lg-pill:not(.pri):not(:focus) { background: transparent; box-shadow: none; color: var(--dim); }
  .tabs .lg-pill:not(.pri):not(:focus)::before { opacity: 0; }
  /* the tab that is open and the one the controller is on stand next to each other: only the second one shines */
  .tabs .lg-pill.pri:not(:focus) { background: color-mix(in srgb, var(--ac) 24%, transparent); box-shadow: inset 0 0 0 2px color-mix(in srgb, var(--ac) 75%, #fff); }
  .tabs .lg-pill.pri:not(:focus)::before { opacity: 0; }
  .tabs .lg-pill:focus { transform: none; box-shadow: inset 0 1px 0 #fff, 0 6px 16px -6px rgba(0, 0, 0, 0.5); }
  .acts { display: flex; gap: 12px; margin-left: auto; }
  .tools { display: flex; align-items: center; gap: 12px; margin-top: -6px; }
  .hint { margin-left: 10px; font-size: 0.95rem; color: var(--dim); min-width: 0; }
  .grid { flex: 1; overflow-y: auto; display: grid; gap: 18px; align-content: start; padding: 40px 18px 24px; margin: -14px -18px 0; }
  .grid.tile { grid-template-columns: repeat(7, 1fr); }
  .grid.hero { grid-template-columns: repeat(3, 1fr); }
  .grid.logo { grid-template-columns: repeat(4, 1fr); }
  .grid.hero .tilepic, .grid.logo .tilepic { aspect-ratio: 2 / 3; }
  .pic { position: relative; padding: 8px; display: block; overflow: clip; transition: transform 0.25s var(--ease), box-shadow 0.25s, background 0.25s; }
  .tile .pic { aspect-ratio: 2 / 3; align-self: start; }
  .hero .pic { aspect-ratio: 31 / 10; align-self: start; }
  .logo .pic { aspect-ratio: 2 / 1; align-self: start; }
  /* placed, not sized in percent: WebKit takes the tile's outer height for 100% and the picture hung out below */
  .im { position: absolute; inset: 8px; display: block; border-radius: 22px; overflow: hidden; background: rgba(0, 0, 0, 0.25); }
  .pic img { width: 100%; height: 100%; object-fit: cover; display: block; }
  .logo .im { padding: 14px; box-sizing: border-box; background: rgba(0, 0, 0, 0.4); }
  .logo .pic img { object-fit: contain; }
  .pic.on:not(:focus), .cur:not(:focus) { box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.3), 0 0 0 2.5px color-mix(in srgb, var(--ac) 80%, #fff); background: linear-gradient(180deg, color-mix(in srgb, var(--ac) 26%, rgba(255, 255, 255, 0.08)), color-mix(in srgb, var(--ac) 8%, rgba(255, 255, 255, 0.02))); }
  .pic i { position: absolute; left: 18px; bottom: 18px; font-style: normal; font-size: 0.875rem; font-weight: 700; padding: 5px 14px; border-radius: 999px; background: var(--ac); color: #fff; box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.45), 0 4px 12px rgba(0, 0, 0, 0.4); }
  .pic i.src { background: rgba(10, 12, 24, 0.72); color: #fff; box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.25); }
  .nopic { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 10px; padding: 16px; text-align: center; color: var(--dim); }
  .nopic .lg-orb { --s: 60px; color: var(--lg-sub); }
  .nopic b { color: var(--ink); font-size: 1.0625rem; line-height: 1.25; }
  .nopic small { font-size: 0.9rem; line-height: 1.3; }
  .nopic:focus b, .nopic:focus small { color: #0a0c14; }
  .rm { position: absolute; right: 18px; top: 18px; display: none; align-items: center; gap: 4px; padding: 6px 14px; border-radius: 999px; background: rgba(10, 12, 24, 0.78); color: #fff; font-size: 0.85rem; font-weight: 700; }
  .cur:focus .rm, .cur:hover .rm { display: flex; }
  .msg { grid-column: 1 / -1; padding: 30px 34px; font-size: 1.1875rem; color: var(--dim); }
  .note { grid-column: 1 / -1; margin-top: 14px; padding: 26px 30px; display: flex; align-items: center; gap: 24px; }
  .note .lg-orb { --s: 64px; }
  .nt { flex: 1; display: flex; flex-direction: column; gap: 6px; }
  .h3 { font-size: 1.5rem; font-weight: 680; letter-spacing: -0.015em; }
</style>
