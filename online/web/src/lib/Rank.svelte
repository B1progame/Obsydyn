<script lang="ts">
  let { items, format }: { items: { name: string; seconds: number }[]; format: (s: number) => string } = $props();
  const max = $derived(Math.max(1, ...items.map((x) => x.seconds)));
</script>
<ol class="rank">
  {#each items as it (it.name)}
    <li><span class="rank-name">{it.name}</span><span class="rank-time">{format(it.seconds)}</span><span class="track"><span style="transform:scaleX({it.seconds / max})"></span></span></li>
  {/each}
</ol>
