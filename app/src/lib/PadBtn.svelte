<script lang="ts">
  // The one button hint: the symbol of the controller used last, or the key when a keyboard is in use.
  import { app } from './state.svelte'
  import { glyphSvg } from './glyphs'
  import { glyphOf, hintPad, KEY_OF, nameOf, type Btn } from './hints.svelte'
  let { k, size = 22 }: { k: Btn; size?: number } = $props()
  const g = $derived(glyphOf(hintPad.family, k))
</script>

{#if app.input === 'kbd' && KEY_OF[k]}<kbd class="padkey" data-raw data-btn={k}>{KEY_OF[k]}</kbd>{:else}<span class="padglyph" role="img" aria-label={nameOf(hintPad.family, k)} data-raw data-btn={k} data-family={g.set}>{@html glyphSvg(g.set, g.id, size)}</span>{/if}

<style>
  .padglyph { display: inline-flex; vertical-align: middle; margin: -0.15em 0.05em; line-height: 0; }
  .padkey { display: inline-block; vertical-align: baseline; font: inherit; font-size: 0.82em; font-weight: 700; line-height: 1.45; padding: 0 0.5em; border-radius: 0.5em; border: 1.5px solid rgba(255, 255, 255, 0.4); background: rgba(255, 255, 255, 0.07); }
</style>
