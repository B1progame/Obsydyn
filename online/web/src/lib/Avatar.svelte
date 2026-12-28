<script lang="ts">
  import { app } from "./state.svelte";

  let { name, id = name, size = 40, online = undefined, group = false }: { name: string; id?: string; size?: number; online?: boolean; group?: boolean } = $props();
  const tone = $derived(([...id].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 97, 11) % 6) + 1);
  const src = $derived(group ? undefined : app.pics[id]);
  // the letters stay underneath: they are what shows while it loads and if it fails
  let loaded = $state("");
  let failed = $state("");
</script>

<span class="av t{tone}" class:group class:pic={!!src && loaded === src} style="--size:{size}px">
  <span aria-hidden="true">{name.slice(0, 1).toUpperCase()}</span>
  {#if src && failed !== src}<img {src} alt="" draggable="false" class:ready={loaded === src} onload={() => (loaded = src)} onerror={() => (failed = src)} />{/if}
  {#if online}<i class="on" role="img" aria-label="Online"></i>{/if}
</span>
