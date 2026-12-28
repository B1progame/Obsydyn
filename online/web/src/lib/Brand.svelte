<script lang="ts">
  // the Obsydyn gem next to the name; Obsydyn Lite and the iPhone web app have the gem with a speech bubble
  import Gem from "./Gem.svelte";
  import { inLite, iosApp } from "./platform";
  const lite = inLite(), say = lite || iosApp();
</script>
<span class="brand">
  {#if say}
    <span class="lite-mark"><Gem size={32} /><svg class="lite-say" viewBox="0 0 36 30" aria-hidden="true"><path d="M9 1H27A8 8 0 0 1 35 9V13A8 8 0 0 1 27 21H18L12 27Q10 29 10 26V21H9A8 8 0 0 1 1 13V9A8 8 0 0 1 9 1Z" /><circle cx="11" cy="11" r="2.6" /><circle cx="18" cy="11" r="2.6" /><circle cx="25" cy="11" r="2.6" /></svg></span>{lite ? "Obsydyn Lite" : "Obsydyn"}
  {:else}<Gem size={32} />Obsydyn{/if}
</span>

<style>
  .lite-mark { position: relative; flex: none; margin-right: 4px; }
  .lite-say { position: absolute; right: -6px; bottom: -3px; width: 19px; overflow: visible; }
  .lite-say path { fill: #eef1ff; stroke: #0b0d20; stroke-width: 4; paint-order: stroke; }
  .lite-say circle { fill: #5b49d6; }
</style>
