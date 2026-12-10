<script lang="ts">
  import { fallback } from './imgfallback'
  // A store game, inside Obsydyn: its trailer playing, screenshots, what it is, who made it, price,
  // controller support. Buying happens in the store itself; a game you own can start from here.
  import Art from './Art.svelte'
  import Icon from './Icon.svelte'
  import Trailer from './Trailer.svelte'
  import { app, closeOv, pv, setP, toast, storeCc, playGame, openGame } from './state.svelte'
  import { backHandlers } from './nav'
  import { api, type StoreDetails } from './api'
  const c = $derived(app.storeSel)
  const appid = $derived(c?.id.startsWith('steam:') ? c.id.slice(6) : '')
  const owned = $derived(appid ? app.games.find(g => g.source === 'steam' && g.native_id === appid) : undefined)
  const wished = $derived(c ? pv('wishlist', '').split(',').includes(c.id) : false)
  let d = $state<StoreDetails | null>(null)
  let shot = $state<string | null>(null)
  function wish() { if (!c) return; const w = new Set(pv('wishlist', '').split(',').filter(Boolean)); w.has(c.id) ? w.delete(c.id) : w.add(c.id); setP('wishlist', [...w].join(',')); toast(w.has(c.id) ? 'On your wishlist' : 'Off your wishlist') }
  $effect(() => {
    const id = appid
    d = null; shot = null
    if (id) api.storeDetails(id, storeCc()).then(v => { if (id === appid) d = v }).catch(() => {})
  })
  $effect(() => { backHandlers.storeitem = () => (shot ? (shot = null) : closeOv('storeitem')); return () => { delete backHandlers.storeitem } })
  const CTRL: Record<string, string> = { full: 'Full controller support', partial: 'Partial controller support' }
  function open() { if (!c?.url) return; api.openUrl(c.url); toast(`${c.store} opens in your browser. Buying and downloading happen there.`) }
</script>

{#if c}
<div class="si scroll" data-ov>
  <div class="top">
    <div class="media">
      {#if shot}<img class="im" src={shot} alt="" />
      {:else if d?.trailer}<Trailer src={d.trailer} poster={d.shots[0] ?? c.img} delay={600} />
      {:else if c.img}<img class="im" src={d?.shots[0] ?? c.img} alt="" use:fallback={c.small} />
      {:else}<Art scene={c.scene} pal={c.pal} seed={c.seed} />{/if}
    </div>
    <div class="info">
      <div class="eyebrow">{c.store}{d?.developers.length ? ' · ' + d.developers.join(', ') : ''}</div>
      <div class="h1">{c.title}</div>
      {#if d?.genres.length}<div class="tags">{#each d.genres.slice(0, 4) as x}<i>{x}</i>{/each}</div>{/if}
      <div class="pr">{#if d?.was || c.was}<s>{d?.was || c.was}</s>{/if}{d?.price || c.price || ''}{#if c.tag && c.tag.startsWith('-')}<b>{c.tag}</b>{/if}</div>
      <div class="facts">
        {#if d?.released}<span><Icon name="calendar" size={20} />{d.released}</span>{/if}
        {#if d?.controller}<span><Icon name="pad" size={20} />{CTRL[d.controller] ?? d.controller}</span>{/if}
        {#if d?.platforms.length}<span><Icon name="desktop" size={20} />{d.platforms.map(p => (p === 'windows' ? 'Windows' : p === 'linux' ? 'Linux, SteamOS' : 'Mac')).join(', ')}</span>{/if}
        {#if d?.metacritic}<span><Icon name="star" size={20} />Metacritic {d.metacritic}</span>{/if}
      </div>
      <div class="acts">
        {#if owned}<button class="btn primary" data-f data-default onclick={() => { closeOv('storeitem'); playGame(owned) }}><Icon name="play" size={24} />Play</button>
          <button class="btn" data-f onclick={() => { closeOv('storeitem'); openGame(owned) }}>In your library</button>
        {:else if c.url}<button class="btn primary" data-f data-default onclick={open}><Icon name="gift" size={24} />{c.price === 'Free' ? 'Claim on ' + c.store : 'Open on ' + c.store}</button>{/if}
        <button class="btn" data-f data-default={c.url || owned ? undefined : ''} onclick={wish}><Icon name="heart" size={24} />{wished ? 'On wishlist' : 'Wishlist'}</button>
        <button class="btn" data-f onclick={() => closeOv('storeitem')}>Close</button>
      </div>
    </div>
  </div>
  {#if d?.shots.length}
    <div class="shots">
      {#each d.shots as s, i}<button class="sh plain" class:on={shot === s} data-f onclick={() => (shot = shot === s ? null : s)} aria-label="Screenshot {i + 1}"><img src={s} alt="" loading="lazy" /></button>{/each}
    </div>
  {/if}
  {#if d?.about}<p class="about">{d.about}</p>{/if}
  {#if appid && !d}<div class="lead">Loading the store page…</div>{/if}
</div>
{/if}

<style>
  .si { position: absolute; inset: 0; z-index: 64; background: rgba(5, 6, 10, 0.92); backdrop-filter: blur(30px); padding: 64px 96px 48px; overflow-y: auto; display: flex; flex-direction: column; gap: 30px; animation: in 0.3s var(--ease); }
  @keyframes in { from { opacity: 0; } }
  .top { display: grid; grid-template-columns: 1040px 1fr; gap: 48px; align-items: start; }
  .media { position: relative; aspect-ratio: 16 / 9; border-radius: 34px; overflow: hidden; background: #000; box-shadow: 0 30px 80px rgba(0, 0, 0, 0.5); }
  .im { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
  .info { display: flex; flex-direction: column; gap: 18px; padding-top: 8px; }
  .h1 { font-size: 3.25rem; line-height: 1.05; }
  .tags { display: flex; gap: 8px; flex-wrap: wrap; }
  .tags i { font-style: normal; font-size: 0.95rem; font-weight: 650; padding: 6px 14px; border-radius: 14px; background: rgba(255, 255, 255, 0.08); border: 1px solid var(--line); }
  .pr { font-size: 2rem; font-weight: 750; display: flex; align-items: baseline; gap: 14px; }
  .pr s { color: var(--dim); font-weight: 500; font-size: 1.4rem; }
  .pr b { font-size: 1rem; padding: 4px 12px; border-radius: 12px; background: #fff; color: #0a0c14; }
  .facts { display: flex; flex-direction: column; gap: 10px; color: var(--dim); font-size: 1.125rem; }
  .facts span { display: flex; gap: 12px; align-items: center; }
  .acts { display: flex; gap: 12px; flex-wrap: wrap; margin-top: 6px; }
  .shots { display: flex; gap: 16px; overflow-x: auto; padding: 8px; margin: -8px; flex: none; }
  .sh { flex: none; width: 300px; aspect-ratio: 16 / 9; border-radius: 18px; overflow: hidden; border: 1px solid var(--line); transition: transform 0.2s var(--ease); }
  .sh img { width: 100%; height: 100%; object-fit: cover; display: block; }
  .sh.on { box-shadow: 0 0 0 4px var(--ac); }
  .sh:focus { transform: scale(1.06); box-shadow: 0 0 0 4px #fff; }
  .about { font-size: 1.375rem; line-height: 1.6; color: var(--dim); max-width: 1300px; margin: 0; }
</style>
