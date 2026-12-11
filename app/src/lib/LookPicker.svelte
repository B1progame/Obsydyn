<script lang="ts">
  // Choosing a game's cover, background or logo: every picture SteamGridDB has for it (with the
  // person's free key), a picture from this PC, or back to automatic.
  import Icon from './Icon.svelte'
  import { app, gs, closeOv, openOv, setLook, lookOf, toast } from './state.svelte'
  import { api, type ArtChoices } from './api'
  import { backHandlers, focusFirst } from './nav'
  import { onMount } from 'svelte'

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

<div class="lp" data-ov>
  <div class="panel glass">
    <div class="top">
      <div><span class="eyebrow">{g.title}</span><div class="h2">Look</div></div>
      <div class="tabs">{#each KINDS as [k, l]}<button class="chip plain" class:on={kind === k} data-f onclick={() => (kind = k)}>{l}</button>{/each}</div>
      <div class="acts">
        <button class="btn" data-f onclick={() => file?.click()}><Icon name="image" size={22} />From this PC</button>
        {#if own}<button class="btn" data-f onclick={() => pick('')}><Icon name="refresh" size={22} />Automatic</button>{/if}
        <button class="btn" data-f onclick={() => closeOv('look')}>Done</button>
      </div>
    </div>
    <div class="grid scroll {kind}">
      {#if current}<button class="pic plain cur" data-f onclick={() => pick('none')} title="Remove this picture"><img src={current} alt="" referrerpolicy="no-referrer" /><i>In use</i><span class="rm"><Icon name="x" size={18} />Remove</span></button>{/if}
      <button class="pic plain nopic" class:on={none} data-f onclick={() => pick(none ? '' : 'none')}><Icon name={none ? 'refresh' : 'x'} size={34} /><b>{none ? 'Use the automatic picture' : 'No picture'}</b><small>{none ? 'Removed. Press to bring it back.' : kind === 'logo' ? 'Show the name as text' : 'Use the drawn artwork'}</small></button>
      {#each webList as [url, from] (url)}
        <button class="pic plain" data-f onclick={() => pick(url)}><img src={url} alt="" loading="lazy" referrerpolicy="no-referrer" onerror={() => (badWeb[url] = true)} /><i class="src">{from}</i></button>
      {/each}
      {#if status === 'loading'}<div class="lead">Looking for pictures…</div>
      {:else if status === 'nokey'}
        <div class="note glass"><div class="h3">Hundreds of pictures to choose from</div><div class="muted">Add a free SteamGridDB key in Settings, Library, Game artwork. Until then: a picture from this PC.</div>
          <button class="btn" data-f onclick={() => { closeOv('look'); app.settingsCat = 'library'; openOv('settings') }}><Icon name="key" size={22} />Add a key</button></div>
      {:else if status === 'error'}<div class="lead">{err.includes('not found') ? 'SteamGridDB has no pictures for this game.' : 'The pictures could not be loaded. ' + err}</div>
      {:else}
        {#each list as [full, thumb] (full)}
          <button class="pic plain" class:on={full === current} data-f onclick={() => pick(full)}><img src={thumb} alt="" loading="lazy" /></button>
        {:else}<div class="lead">SteamGridDB has no {kind === 'tile' ? 'covers' : kind === 'hero' ? 'backgrounds' : 'logos'} for this game yet.</div>{/each}
      {/if}
    </div>
    <input bind:this={file} type="file" accept="image/*" hidden onchange={fromPc} />
  </div>
</div>

<style>
  .lp { position: absolute; inset: 0; z-index: 70; background: rgba(4, 5, 9, 0.74); backdrop-filter: blur(24px); display: grid; place-items: center; animation: in 0.3s var(--ease); }
  @keyframes in { from { opacity: 0; } }
  .panel { width: 1640px; height: 900px; border-radius: 44px; padding: 36px 44px; display: flex; flex-direction: column; gap: 22px; }
  .top { display: flex; align-items: center; gap: 30px; }
  .tabs { display: flex; gap: 10px; }
  .chip { height: 50px; padding: 0 22px; border-radius: 25px; background: rgba(255, 255, 255, 0.07); border: 1px solid var(--line); color: var(--dim); font-weight: 650; font-size: 1.0625rem; }
  .chip.on { background: #fff; color: #0a0c14; }
  .chip:focus { box-shadow: 0 0 0 3px var(--ac); }
  .acts { display: flex; gap: 12px; margin-left: auto; }
  .grid { flex: 1; overflow-y: auto; display: grid; gap: 22px; align-content: start; padding: 10px; margin: -10px; }
  .grid.tile { grid-template-columns: repeat(7, 1fr); }
  .grid.hero { grid-template-columns: repeat(3, 1fr); }
  .grid.logo { grid-template-columns: repeat(4, 1fr); }
  .pic { position: relative; border-radius: 22px; overflow: hidden; background: rgba(255, 255, 255, 0.05); border: 1px solid var(--line); transition: transform 0.2s var(--ease), box-shadow 0.2s; }
  .tile .pic { aspect-ratio: 2 / 3; }
  .hero .pic { aspect-ratio: 31 / 10; }
  .logo .pic { aspect-ratio: 2 / 1; padding: 18px; background: rgba(0, 0, 0, 0.45); }
  .pic img { width: 100%; height: 100%; object-fit: cover; display: block; }
  .logo .pic img { object-fit: contain; }
  .pic.on { box-shadow: 0 0 0 4px var(--ac); }
  .pic:focus { transform: scale(1.05); box-shadow: 0 0 0 4px #fff, 0 20px 50px rgba(0, 0, 0, 0.5); z-index: 2; }
  .pic i { position: absolute; left: 10px; bottom: 10px; font-style: normal; font-size: 0.875rem; font-weight: 750; padding: 4px 12px; border-radius: 12px; background: #fff; color: #0a0c14; }
  .pic i.src { background: rgba(0, 0, 0, 0.6); color: #fff; backdrop-filter: blur(8px); }
  .nopic { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; padding: 16px; text-align: center; color: var(--dim); background: repeating-linear-gradient(135deg, rgba(255, 255, 255, 0.04) 0 12px, rgba(255, 255, 255, 0.015) 12px 24px); }
  .nopic b { color: var(--ink); font-size: 1rem; }
  .nopic small { font-size: 0.85rem; }
  .rm { position: absolute; right: 10px; top: 10px; display: none; align-items: center; gap: 4px; padding: 5px 12px; border-radius: 14px; background: rgba(0, 0, 0, 0.7); font-size: 0.85rem; font-weight: 700; }
  .cur:focus .rm, .cur:hover .rm { display: flex; }
  .note { grid-column: 1 / -1; padding: 26px 30px; border-radius: 28px; display: flex; flex-direction: column; gap: 10px; align-items: flex-start; }
  .h3 { font-size: 1.375rem; font-weight: 700; }
</style>
