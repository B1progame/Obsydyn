<script lang="ts">
  import Art from './Art.svelte'
  import Icon from './Icon.svelte'
  import { app, closeOv, pv, setP, toast } from './state.svelte'
  import { backHandlers } from './nav'
  import { api } from './api'
  const c = $derived(app.storeSel)
  const wished = $derived(c ? pv('wishlist', '').split(',').includes(c.id) : false)
  let qr = $state(false)
  function wish() { if (!c) return; const w = new Set(pv('wishlist', '').split(',').filter(Boolean)); w.has(c.id) ? w.delete(c.id) : w.add(c.id); setP('wishlist', [...w].join(',')) }
  $effect(() => { backHandlers.storeitem = () => (qr ? (qr = false) : closeOv('storeitem')); return () => { delete backHandlers.storeitem } })
  const cells = $derived(Array.from({ length: 169 }, (_, i) => { const x = i % 13, y = (i / 13) | 0; const corner = (x < 4 && y < 4) || (x > 8 && y < 4) || (x < 4 && y > 8); return corner ? (x % 3 === 1 && y % 3 === 1) || x === 0 || y === 0 || x === 3 || y === 3 || x === 9 || x === 12 || y === 9 || y === 12 : ((x * 7 + y * 13 + (c?.id.length ?? 1) * 5) % 5) < 2 }))
</script>

{#if c}
<div class="si" data-ov>
  <div class="card glass">
    <div class="art">{#if c.img}<img class="im" src={c.img} alt="" />{:else}<Art scene={c.scene} pal={c.pal} seed={c.seed} />{/if}</div>
    <div class="body">
      <div class="eyebrow">{c.store}</div>
      <div class="h1">{c.title}</div>
      <div class="muted">{c.sub}</div>
      {#if qr}
        <div class="qr">{#each cells as on}<i class:on></i>{/each}</div>
        <div class="muted">Scan with your phone to buy. The game then downloads through {c.store}.</div>
      {:else}
        <div class="pr">{#if c.was}<s>{c.was} EUR</s>{/if}{c.price}{c.price === 'Free' ? '' : ' EUR'}</div>
        <div class="acts">
          {#if c.url}<button class="btn primary" data-f data-default onclick={() => { api.openUrl(c.url!); toast(`${c.store} opens in your browser. Sign in there to claim it.`); closeOv('storeitem') }}><Icon name="gift" size={24} />{c.price === 'Free' ? 'Claim on ' + c.store : 'Open on ' + c.store}</button>{/if}
          <button class="btn" class:primary={!c.url} data-f data-default={c.url ? undefined : ''} onclick={() => (qr = true)}><Icon name="bag" size={24} />Buy with QR code</button>
          <button class="btn" data-f onclick={() => { toast(`${c.store} store window opens here in the app.`); closeOv('storeitem') }}>Open in store window</button>
          <button class="btn" data-f onclick={wish}><Icon name="heart" size={24} />{wished ? 'On wishlist' : 'Wishlist'}</button>
        </div>
      {/if}
    </div>
  </div>
</div>
{/if}

<style>
  .si { position: absolute; inset: 0; z-index: 64; background: rgba(4, 5, 9, 0.7); backdrop-filter: blur(26px); display: grid; place-items: center; animation: in 0.3s var(--ease); }
  @keyframes in { from { opacity: 0; } }
  .card { width: 1240px; height: 560px; border-radius: 44px; display: grid; grid-template-columns: 460px 1fr; overflow: hidden; }
  .art { position: relative; }
  .im { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
  .body { padding: 48px 52px; display: flex; flex-direction: column; gap: 16px; justify-content: center; }
  .pr { font-size: 2rem; font-weight: 750; margin: 8px 0; } .pr s { color: var(--dim); font-weight: 500; margin-right: 14px; font-size: 1.4rem; }
  .acts { display: flex; gap: 12px; flex-wrap: wrap; }
  .qr { display: grid; grid-template-columns: repeat(13, 1fr); width: 260px; height: 260px; padding: 14px; background: #fff; border-radius: 20px; gap: 0; }
  .qr i { background: transparent; } .qr i.on { background: #0a0c14; }
</style>
