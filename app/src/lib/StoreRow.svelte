<script lang="ts">
  // A titled row of Store cards that scrolls sideways; the focused card slides to the middle.
  import StoreCard from './StoreCard.svelte'
  import type { Pick, Badge } from './storedata.svelte'
  let { title, note = '', items, onpick, badges = {}, narrow = false }: { title: string; note?: string; items: Pick[]; onpick: (p: Pick) => void; badges?: Record<string, Badge | null>; narrow?: boolean } = $props()
  // one card per game, whatever the lists hold
  const uniq = $derived(items.filter((x, i) => items.findIndex(y => y.id === x.id) === i))
  let row = $state<HTMLElement | null>(null)
  let more = $state({ l: false, r: false })
  const measure = () => { if (row) more = { l: row.scrollLeft > 6, r: row.scrollLeft + row.clientWidth < row.scrollWidth - 6 } }
  // offsetLeft is the unscaled layout position, so this stays right however the stage is scaled
  function centre(e: FocusEvent) {
    const el = e.target as HTMLElement
    if (!row || el.parentElement !== row) return
    row.scrollTo({ left: el.offsetLeft - (row.clientWidth - el.offsetWidth) / 2, behavior: 'smooth' })
  }
  $effect(() => { uniq.length; row && queueMicrotask(measure) })
</script>

{#if uniq.length}
  <div class="sec">
    {#if title}<div class="hd"><div class="h2">{title}</div>{#if note}<span class="note">{note}</span>{/if}</div>{/if}
    <div class="rowx" class:l={more.l} class:r={more.r} bind:this={row} onfocusin={centre} onscroll={measure}>
      {#each uniq as it (it.id)}<StoreCard {it} {onpick} {narrow} badge={badges[it.id] ?? null} />{/each}
    </div>
  </div>
{/if}

<style>
  .hd { display: flex; align-items: baseline; gap: 18px; margin-left: 6px; }
  .note { font-size: 1rem; color: var(--faint); }
  .rowx { position: relative; display: flex; gap: 26px; overflow-x: auto; overflow-y: hidden; scrollbar-width: none; padding: 22px 34px 26px; margin: -22px -34px -26px; scroll-padding: 0 34px; }
  .rowx.r { -webkit-mask-image: linear-gradient(90deg, #000 calc(100% - 90px), transparent); mask-image: linear-gradient(90deg, #000 calc(100% - 90px), transparent); }
  .rowx.l { -webkit-mask-image: linear-gradient(90deg, transparent, #000 70px); mask-image: linear-gradient(90deg, transparent, #000 70px); }
  .rowx.l.r { -webkit-mask-image: linear-gradient(90deg, transparent, #000 70px, #000 calc(100% - 90px), transparent); mask-image: linear-gradient(90deg, transparent, #000 70px, #000 calc(100% - 90px), transparent); }
</style>
