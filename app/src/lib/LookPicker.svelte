<script lang="ts">
  // Choosing a game's cover, background or logo: every picture SteamGridDB has for it (with the
  // person's free key), a picture from this PC, or back to automatic.
  import Icon from './Icon.svelte'
  import { app, gs, closeOv, openOv, setLook, lookOf, toast } from './state.svelte'
  import { api, type ArtChoices } from './api'
  import { backHandlers, focusFirst } from './nav'
  import { onMount } from 'svelte'
  import { tr } from './lang.svelte'

  const KINDS = [['tile', 'Cover'], ['hero', 'Background'], ['logo', 'Logo']] as const
  type Kind = (typeof KINDS)[number][0]
  const g = $derived(app.pic!.g)
  let kind = $state<Kind>(app.pic!.kind)
  let choices = $state<ArtChoices | null>(null)
  let status = $state<'loading' | 'ok' | 'nokey' | 'error'>('loading')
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
      (g.source === 'steam' ? Promise.resolve(g.native_id) : api.steamFind(g.title)).catch(() => null),
      api.webArt(g.title).catch(() => null),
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

  onMount(async () => {
    const key = gs('sgdb_key', '')
    if (!key) { status = 'nokey'; return }
    try { choices = await api.sgdbChoices(key, g.title, g.source === 'steam' ? g.native_id : null); status = 'ok' }
    catch (e) { status = 'error'; err = String(e) }
  })
  $effect(() => { kind; setTimeout(() => focusFirst('.lp .grid [data-f]'), 80) })
  $effect(() => { backHandlers.look = () => closeOv('look'); return () => { delete backHandlers.look } })

  async function pick(url: string) { await setLook(g, kind, url); toast(url === 'none' ? 'Picture removed' : url ? 'Picture changed' : 'Back to the automatic picture') }

  // a picture from this PC, cut to the shape it is shown in and kept small
  const SIZE: Record<Kind, [number, number] | null> = { tile: [600, 900], hero: [1920, 620], logo: null }
  async function fromPc(e: Event) {
    const f = (e.target as HTMLInputElement).files?.[0]
    if (!f || !f.type.startsWith('image/')) return
    const img = new Image()
    img.src = URL.createObjectURL(f)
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
      const s = Math.min(1, 800 / img.naturalWidth, 300 / img.naturalHeight)
      c.width = Math.round(img.naturalWidth * s); c.height = Math.round(img.naturalHeight * s)
      c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height)
    }
    URL.revokeObjectURL(img.src)
    await pick(kind === 'logo' ? c.toDataURL('image/png') : c.toDataURL('image/jpeg', 0.86))
  }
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
        <button class="lg-pill sm" data-f onclick={() => file?.click()}><Icon name="image" size={22} />From this PC</button>
        {#if own}<button class="lg-pill sm" data-f onclick={() => pick('')}><Icon name="refresh" size={22} />Automatic</button>{/if}
        <button class="lg-pill sm pri" data-f onclick={() => closeOv('look')}>Done</button>
      </div>
    </div>
    <div class="grid scroll {kind}">
      {#if current}<button class="pic lg-inset cur" data-f onclick={() => pick('none')} title={tr('Remove this picture')}><span class="im"><img src={current} alt="" referrerpolicy="no-referrer" /></span><i>In use</i><span class="rm"><Icon name="x" size={18} />Remove</span></button>{/if}
      <button class="pic lg-inset quiet nopic" class:on={none} data-f onclick={() => pick(none ? '' : 'none')}><span class="lg-orb"><Icon name={none ? 'refresh' : 'x'} size={30} sw={1.5} /></span><b>{none ? 'Use the automatic picture' : 'No picture'}</b><small>{none ? 'Removed. Press to bring it back.' : kind === 'logo' ? 'Show the name as text' : 'Use the drawn artwork'}</small></button>
      {#each webList as [url, from] (url)}
        <button class="pic lg-inset" data-f onclick={() => pick(url)}><span class="im"><img src={url} alt="" loading="lazy" referrerpolicy="no-referrer" onerror={() => (badWeb[url] = true)} /></span><i class="src">{from}</i></button>
      {/each}
      {#if status === 'loading'}<div class="msg lg-inset quiet">Looking for pictures…</div>
      {:else if status === 'nokey'}
        <div class="note lg-inset"><span class="lg-orb"><Icon name="key" size={28} sw={1.5} /></span>
          <div class="nt"><div class="h3">Hundreds of pictures to choose from</div><div class="lg-sub">Add a free SteamGridDB key in Settings, Library, Game artwork. Until then: a picture from this PC.</div></div>
          <button class="lg-pill sm" data-f onclick={() => { closeOv('look'); app.settingsCat = 'library'; openOv('settings') }}><Icon name="key" size={22} />Add a key</button></div>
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

<style>
  .lp { z-index: 70; animation: in 0.3s var(--ease); }
  @keyframes in { from { opacity: 0; } }
  .panel { width: 1640px; height: 920px; padding: 36px 44px 34px; display: flex; flex-direction: column; gap: 24px; }
  .top { display: flex; align-items: center; gap: 22px; padding-bottom: 24px; border-bottom: 1px solid rgba(255, 255, 255, 0.1); }
  .top .lg-orb { --s: 64px; }
  .ttl { display: flex; flex-direction: column; gap: 6px; min-width: 0; max-width: 380px; }
  .cg { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .tabs { display: flex; gap: 6px; padding: 7px; border-radius: 999px; margin-left: 18px; }
  .tabs .lg-pill { height: 50px; padding: 0 24px; }
  .tabs .lg-pill:not(.pri):not(:focus) { background: transparent; box-shadow: none; color: var(--dim); }
  .acts { display: flex; gap: 12px; margin-left: auto; }
  .grid { flex: 1; overflow-y: auto; display: grid; gap: 18px; align-content: start; padding: 14px; margin: -14px; }
  .grid.tile { grid-template-columns: repeat(7, 1fr); }
  .grid.hero { grid-template-columns: repeat(3, 1fr); }
  .grid.logo { grid-template-columns: repeat(4, 1fr); }
  .pic { position: relative; padding: 8px; display: block; overflow: hidden; transition: transform 0.25s var(--ease), box-shadow 0.25s, background 0.25s; }
  .tile .pic { aspect-ratio: 2 / 3; }
  .hero .pic { aspect-ratio: 31 / 10; }
  .logo .pic { aspect-ratio: 2 / 1; }
  .im { display: block; width: 100%; height: 100%; border-radius: 22px; overflow: hidden; background: rgba(0, 0, 0, 0.25); }
  .pic img { width: 100%; height: 100%; object-fit: cover; display: block; }
  .logo .im { padding: 14px; background: rgba(0, 0, 0, 0.4); }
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
  .note { grid-column: 1 / -1; padding: 26px 30px; display: flex; align-items: center; gap: 24px; }
  .note .lg-orb { --s: 64px; }
  .nt { flex: 1; display: flex; flex-direction: column; gap: 6px; }
  .h3 { font-size: 1.5rem; font-weight: 680; letter-spacing: -0.015em; }
</style>
