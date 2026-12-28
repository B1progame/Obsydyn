<script lang="ts">
  // One game in a Store row or grid: picture, price, and what is new about it. A opens it, Y wishlists it.
  import { fallback } from './imgfallback'
  import Art from './Art.svelte'
  import Icon from './Icon.svelte'
  import { look, isWished, owned, toggleWish, type Pick, type Badge } from './storedata.svelte'
  let { it, onpick, badge = null, narrow = false }: { it: Pick; onpick: (p: Pick) => void; badge?: Badge | null; narrow?: boolean } = $props()
  let loaded = $state(false)
  // the real picture is shown once it has loaded (also when the browser already had it)
  function seen(img: HTMLImageElement) {
    loaded = false
    const ok = () => { if (img.naturalWidth) loaded = true }
    if (img.complete) ok()
    img.addEventListener('load', ok)
    return { destroy() { img.removeEventListener('load', ok) } }
  }
  const wished = $derived(isWished(it.id))
  const mine = $derived(owned(it.id, it.title))
  const lk = $derived(look(it.id))
  const tag = $derived(badge?.text ?? it.tag ?? '')
  const kind = $derived(badge?.kind ?? (tag.startsWith('-') ? 'sale' : tag === 'Soon' ? 'soon' : tag === 'New' ? 'new' : ''))
</script>

<button class="sc plain" class:narrow data-f data-hint="card" data-wished={wished} onclick={() => onpick(it)} onoptions={() => toggleWish(it)} aria-label={it.title}>
  <span class="pic">
    <!-- the drawn picture is always there; the real one fades in over it, so no card is ever an empty box -->
    <Art scene={lk.scene} pal={lk.pal} seed={lk.seed} />
    {#if it.img}{#key it.img}<img src={it.img} alt="" loading="lazy" decoding="async" draggable="false" class:ok={loaded} use:fallback={it.small} use:seen />{/key}{/if}
    {#if tag}<i class="tag {kind}">{tag}</i>{/if}
    {#if wished}<i class="wi"><Icon name="heart" size={20} /></i>{/if}
    {#if mine}<i class="own"><Icon name="check" size={16} sw={2.4} />In library</i>{/if}
  </span>
  <span class="meta">
    <span class="tt">{it.title}</span>
    <span class="pr"><small>{it.sub || it.store || ''}</small>{#if it.price}<em class:free={it.price === 'Free'}>{#if it.was}<s>{it.was}</s>{/if}{it.price}</em>{/if}</span>
  </span>
</button>

<style>
  .sc { width: 380px; flex: none; display: flex; flex-direction: column; gap: 14px; text-align: left; border-radius: 26px; }
  .sc.narrow { width: 300px; }
  .sc:focus { transform: scale(1.04); }
  .pic { position: relative; aspect-ratio: 460 / 215; border-radius: 24px; overflow: hidden; border: 1px solid var(--line); background: rgba(255, 255, 255, 0.05); display: block; transition: box-shadow 0.28s var(--ease); }
  .pic img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; opacity: 0; transition: opacity 0.35s var(--ease); }
  .pic img.ok { opacity: 1; }
  @media (prefers-reduced-motion: reduce) { .pic img { transition: none; } }
  .sc:focus .pic { box-shadow: 0 0 0 4px #fff, 0 0 0 9px rgba(255, 255, 255, 0.14), 0 26px 60px rgba(0, 0, 0, 0.55), 0 0 70px color-mix(in srgb, var(--ac) 30%, transparent); }
  .tag { position: absolute; top: 14px; left: 14px; font-style: normal; font-size: 0.9375rem; font-weight: 750; padding: 5px 13px; border-radius: 15px; background: #fff; color: #0a0c14; }
  .tag.free, .tag.new { background: var(--ac2, var(--ac)); color: #0a0c14; }
  .tag.soon { background: rgba(8, 10, 16, 0.62); color: #fff; border: 1px solid rgba(255, 255, 255, 0.3);  }
  .wi { position: absolute; top: 12px; right: 12px; width: 36px; height: 36px; border-radius: 50%; background: rgba(0, 0, 0, 0.55); display: grid; place-items: center; color: #ff8fb1; }
  .wi :global(svg) { fill: currentColor; }
  .own { position: absolute; left: 12px; bottom: 12px; display: inline-flex; align-items: center; gap: 6px; font-style: normal; font-size: 0.8125rem; font-weight: 650; padding: 4px 11px 4px 8px; border-radius: 13px; background: rgba(8, 10, 16, 0.7);  }
  .meta { display: flex; flex-direction: column; gap: 4px; padding: 0 6px; }
  .tt { font-size: 1.25rem; font-weight: 680; line-height: 1.2; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .pr { display: flex; justify-content: space-between; align-items: baseline; gap: 12px; font-size: 1rem; color: var(--dim); }
  .pr small { font-size: 0.9375rem; font-weight: 550; color: var(--faint); }
  .pr em { font-style: normal; font-weight: 700; font-size: 1.1875rem; color: var(--ink); white-space: nowrap; }
  .pr em.free { color: var(--ac2, var(--ac)); }
  .pr s { color: var(--faint); font-weight: 500; font-size: 0.9375rem; margin-right: 10px; }
</style>
