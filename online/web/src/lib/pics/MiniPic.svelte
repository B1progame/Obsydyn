<!-- In a line of text about a game: my own picture of it, when I have the same game. Else what stood there. -->
<script lang="ts">
  import { onMount, type Snippet } from "svelte";
  import { ensurePics, pics } from "./pics.svelte";
  import { nameKey } from "./sync";

  let { name, children }: { name: string; children?: Snippet } = $props();
  const src = $derived(pics.byName[nameKey(name)]);
  onMount(ensurePics);
</script>

{#if src}<img class="mini-pic" {src} alt="" decoding="async" />{:else}{@render children?.()}{/if}

<style>
  .mini-pic { width: 24px; height: 32px; flex: none; border-radius: 5px; object-fit: cover; box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.14); }
</style>
