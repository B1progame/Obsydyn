<!-- The real picture of a game over its drawn stand-in. It lies on top, so nothing moves when it arrives,
     and the stand-in stays where there is none. -->
<script lang="ts">
  import { onMount, type Snippet } from "svelte";
  import { ensurePics, pics } from "./pics.svelte";
  import { nameKey } from "./sync";
  import { messagePic } from "../media/payload";

  let { name, id = "", sent = "", children }: { name: string; id?: string; sent?: string; children: Snippet } = $props();
  const inside = $derived(messagePic(sent));
  const src = $derived(pics.byId[id] ?? pics.byName[nameKey(name)] ?? (inside ? "data:image/jpeg;base64," + inside : ""));
  onMount(ensurePics);
</script>

<span class="gp">
  {@render children()}
  {#if src}<img {src} alt="" decoding="async" draggable="false" />{/if}
</span>

<style>
  .gp { display: grid; position: relative; width: 100%; height: 100%; border-radius: inherit; overflow: hidden; }
  .gp > :global(*) { grid-area: 1 / 1; }
  img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
</style>
