<script lang="ts">
  import { fallback } from './imgfallback'
  import Art from './Art.svelte'
  import Icon from './Icon.svelte'
  import type { Card } from './catalog'
  let { items, onpick, wide = false, wished = [] }: { items: Card[]; onpick: (c: Card) => void; wide?: boolean; wished?: string[] } = $props()
</script>

<div class="cards" class:wide>
  {#each items as c (c.id)}
    <button class="cd plain" data-f onclick={() => onpick(c)} onoptions={() => onpick(c)}>
      {#if c.img}<img class="im" src={c.img} alt="" loading="lazy" use:fallback={c.small} />{:else}<Art scene={c.scene} pal={c.pal} seed={c.seed} />{/if}
      <span class="sh"></span>
      {#if c.tag}<i class="tag">{c.tag}</i>{/if}
      {#if wished.includes(c.id)}<i class="wi"><Icon name="heart" size={20} /></i>{/if}
      <span class="tx">{c.title}<small>{c.sub}</small>{#if c.price}<em>{#if c.was}<s>{c.was}</s>{/if}{c.price}</em>{/if}</span>
    </button>
  {/each}
</div>

<style>
  .im { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
  .cards { display: flex; gap: 22px; padding: 12px 6px 22px; margin: -12px -6px; flex-wrap: wrap; }
  .cd { position: relative; width: 300px; aspect-ratio: 4/5; border-radius: 28px; overflow: hidden; border: 1px solid var(--line); text-align: left; flex: none; }
  .wide .cd { width: 420px; aspect-ratio: 16/10; }
  .sh { position: absolute; inset: 0; background: linear-gradient(0deg, rgba(0, 0, 0, 0.9), transparent 62%); }
  .tx { position: absolute; left: 20px; right: 20px; bottom: 18px; display: flex; flex-direction: column; gap: 5px; font-size: 1.4375rem; font-weight: 700; line-height: 1.15; overflow-wrap: anywhere; }
  .tx small { font-size: 0.9375rem; font-weight: 550; color: rgba(255, 255, 255, 0.68); }
  .tx em { font-style: normal; font-size: 1.1875rem; font-weight: 700; color: var(--ink); margin-top: 4px; }
  .tx s { color: var(--dim); font-weight: 500; margin-right: 10px; }
  .tag { position: absolute; top: 16px; left: 16px; font-style: normal; font-size: 0.9375rem; font-weight: 750; padding: 6px 14px; border-radius: 16px; background: #fff; color: #0a0c14; }
  .wi { position: absolute; top: 14px; right: 14px; width: 38px; height: 38px; border-radius: 50%; background: rgba(0, 0, 0, 0.5); display: grid; place-items: center; color: #ff8fb1; }
  .cd:focus { transform: scale(1.05); box-shadow: 0 0 0 4px #fff, 0 0 0 9px rgba(255, 255, 255, 0.14), 0 30px 70px rgba(0, 0, 0, 0.6), 0 0 80px color-mix(in srgb, var(--ac) 35%, transparent); }
</style>
