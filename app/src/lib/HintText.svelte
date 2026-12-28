<script lang="ts">
  // A sentence with button hints in it: "Press [a] to open". Translated here, then the marks become symbols.
  import PadBtn from './PadBtn.svelte'
  import { tr } from './lang.svelte'
  import type { Btn } from './hints.svelte'
  let { text, size = 22 }: { text: string; size?: number } = $props()
  const parts = $derived(String(tr(text)).split(/\[(a|b|x|y|lb|rb|menu|view|guide)\]/))
</script>

<span data-raw>{#each parts as part, i}{#if i % 2}<PadBtn k={part as Btn} {size} />{:else}{part}{/if}{/each}</span>
