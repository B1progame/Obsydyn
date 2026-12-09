<script lang="ts">
  import Art from './Art.svelte'
  import Icon from './Icon.svelte'
  import Cards from './Cards.svelte'
  import { STORE, STORE_FEATURED, type Card } from './catalog'
  import { app, gs, setP, pv, toast, openOv } from './state.svelte'
  const wished = $derived(pv('wishlist', '').split(',').filter(Boolean))
  let sel = $state<Card | null>(null)
  const f = STORE_FEATURED
  function wish(c: Card) { const w = new Set(wished); w.has(c.id) ? w.delete(c.id) : w.add(c.id); setP('wishlist', [...w].join(',')); toast(w.has(c.id) ? 'Added to your wishlist' : 'Removed from your wishlist') }
  function pick(c: Card) { sel = c; openOv('storeitem') }
  $effect(() => { app.storeSel = sel })
</script>

<section class="pg scroll">
  <button class="feat" data-f data-default onclick={() => pick(f)}>
    <Art scene={f.scene} pal={f.pal} seed={f.seed} /><span class="fs"></span>
    <span class="ft"><i class="tag">{f.tag}</i><span class="h1">{f.title}</span><span class="lead">{f.sub}</span><span class="pr"><s>{f.was} EUR</s> {f.price} EUR</span></span>
  </button>
  {#each STORE as s}
    <div class="sec"><div class="h2">{s.name}</div><Cards items={s.items} onpick={pick} {wished} /></div>
  {/each}
  <div class="lead">Prices are examples. Buying opens the store's own window or a QR code for your phone, and the download is handled by the store tools.</div>
</section>

<style>
  .feat { position: relative; height: 420px; border-radius: 40px; overflow: hidden; border: 1px solid var(--line); text-align: left; flex: none; }
  .feat:focus { transform: scale(1.015); box-shadow: 0 0 0 4px #fff, 0 40px 90px rgba(0, 0, 0, 0.6); }
  .fs { position: absolute; inset: 0; background: linear-gradient(90deg, rgba(4, 5, 9, 0.88), transparent 70%); }
  .ft { position: absolute; left: 56px; bottom: 48px; display: flex; flex-direction: column; gap: 14px; max-width: 760px; }
  .ft .lead { margin: 0; }
  .tag { font-style: normal; font-size: 0.9375rem; font-weight: 750; padding: 6px 14px; border-radius: 16px; background: #fff; color: #0a0c14; width: fit-content; }
  .pr { font-size: 1.5rem; font-weight: 700; } .pr s { color: var(--dim); font-weight: 500; margin-right: 12px; }
</style>
