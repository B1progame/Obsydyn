<script lang="ts">
  // Dark modules on a white rounded card, the gem in the middle.
  import { qrPath } from "./qr/code";
  import Gem from "./Gem.svelte";

  let { text, label }: { text: string; label: string } = $props();
  const q = $derived(qrPath(text, "H"));
</script>

<div class="qr-card" data-qr={text}>
  <svg viewBox="-2 -2 {q.n + 4} {q.n + 4}" role="img" aria-label={label} shape-rendering="crispEdges"><path d={q.d} fill="#05070d" /></svg>
  <span aria-hidden="true"><Gem size="100%" /></span>
</div>

<style>
  .qr-card { position: relative; width: var(--qr, 224px); aspect-ratio: 1; padding: 8px; background: #fff; border-radius: 20px; box-shadow: 0 18px 50px rgb(0 0 0 / 45%); }
  svg { display: block; width: 100%; height: 100%; }
  span { position: absolute; inset: 0; margin: auto; width: 20%; height: 20%; box-sizing: border-box; padding: 2.5%; background: #fff; border-radius: 26%; display: grid; place-items: center; }
</style>
