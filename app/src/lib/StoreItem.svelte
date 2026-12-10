<script lang="ts">
  import Art from './Art.svelte'
  import Icon from './Icon.svelte'
  import { app, closeOv, pv, setP, toast } from './state.svelte'
  import { backHandlers } from './nav'
  import { api } from './api'
  const c = $derived(app.storeSel)
  const wished = $derived(c ? pv('wishlist', '').split(',').includes(c.id) : false)
  function wish() { if (!c) return; const w = new Set(pv('wishlist', '').split(',').filter(Boolean)); w.has(c.id) ? w.delete(c.id) : w.add(c.id); setP('wishlist', [...w].join(',')) }
  $effect(() => { backHandlers.storeitem = () => closeOv('storeitem'); return () => { delete backHandlers.storeitem } })
</script>

{#if c}
<div class="si" data-ov>
  <div class="card glass">
    <div class="art">{#if c.img}<img class="im" src={c.img} alt="" />{:else}<Art scene={c.scene} pal={c.pal} seed={c.seed} />{/if}</div>
    <div class="body">
      <div class="eyebrow">{c.store}</div>
      <div class="h1">{c.title}</div>
      {#if c.sub && c.sub !== c.store}<div class="muted">{c.sub}</div>{/if}
      {#if c.price}<div class="pr">{#if c.was}<s>{c.was}</s>{/if}{c.price}</div>{/if}
      <div class="acts">
        {#if c.url}<button class="btn primary" data-f data-default onclick={() => { api.openUrl(c.url!); toast(`${c.store} opens in your browser. Buying and downloading happen there.`); closeOv('storeitem') }}><Icon name="gift" size={24} />{c.price === 'Free' ? 'Claim on ' + c.store : 'Open on ' + c.store}</button>{/if}
        <button class="btn" data-f data-default={c.url ? undefined : ''} onclick={wish}><Icon name="heart" size={24} />{wished ? 'On wishlist' : 'Wishlist'}</button>
      </div>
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
</style>
