<script lang="ts">
  // The button helper card's body: for each prompt of the game, the button of the controller in the hand.
  // Drawn symbols on both sides (glyphs.ts). Used inside Obsydyn; the pop-up window over a game draws the same card.
  import { tr, tf } from './lang.svelte'
  import { glyphSvg } from './glyphs'
  import type { HelperCard } from './api'
  let { card, size = 40 }: { card: HelperCard; size?: number } = $props()
  const g = (x: { set: string; id: string }) => glyphSvg(x.set, x.id, size)
  const PADS: Record<string, string> = { xbox: 'Xbox', playstation: 'PlayStation', nintendo: 'Nintendo' }
</script>

<div class="bc">
  <div class="top">
    <div class="k">{card.known ? tr('In this game') : tr('Buttons')}</div>
    <div class="who">{tf('{0} prompts, on your {1} controller', tr(card.layout_name), tr(PADS[card.pad] ?? card.pad_name))}</div>
  </div>
  {#if card.says}<div class="says">{tr(card.says)}</div>{/if}
  {#if card.rows.length}
    <div class="rows">
      {#each card.rows as r (r.game.id)}
        <div class="r lg-inset quiet" style:min-height="{size + 24}px">
          <span class="s">{@html g(r.game)}</span>
          <span class="eq">=</span>
          {#if r.pad}<span class="s">{@html g(r.pad)}</span><span class="n">{tr(r.pad.label)}</span>{:else}<span class="n off">{tr('not on your controller')}</span>{/if}
        </div>
      {/each}
    </div>
  {/if}
  {#if card.remapped}<div class="foot">{tr('Your layout for this game is applied.')}</div>{/if}
</div>

<style>
  .bc { display: flex; flex-direction: column; gap: 18px; }
  .top { display: flex; flex-direction: column; gap: 6px; }
  .k { font-size: 0.85rem; font-weight: 700; letter-spacing: 0.14em; text-transform: uppercase; color: var(--faint); }
  .who { font-size: 1.375rem; font-weight: 650; color: var(--ink); }
  .says { font-size: 1.0625rem; color: var(--dim); }
  .rows { display: grid; grid-template-columns: 1fr 1fr; gap: 10px 14px; }
  .r { display: flex; align-items: center; gap: 14px; padding: 8px 22px; min-height: 58px; }
  .s { display: grid; place-items: center; flex: none; }
  .s :global(svg) { display: block; }
  .eq { color: var(--faint); font-size: 1.125rem; }
  .n { font-size: 1.25rem; font-weight: 600; color: var(--ink); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .n.off { color: var(--faint); font-weight: 500; }
  .foot { font-size: 0.9375rem; color: var(--faint); }
</style>
