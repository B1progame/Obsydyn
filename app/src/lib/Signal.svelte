<script lang="ts">
  // Four bars for a signal strength: 0 to 100 for Wi-Fi, or dBm for Bluetooth (below zero).
  let { level = 0, size = 26 }: { level?: number; size?: number } = $props()
  const bars = $derived((level < 0 ? Math.max(0, Math.min(100, (level + 100) * 1.6)) : level) > 0 ? 1 + Math.min(3, Math.floor(((level < 0 ? Math.max(0, Math.min(100, (level + 100) * 1.6)) : level) - 1) / 25)) : 0)
</script>

<svg class="sg" viewBox="0 0 24 24" width={size} height={size} aria-hidden="true">
  {#each [0, 1, 2, 3] as i}<rect x={3.5 + i * 4.6} y={19 - (i + 1) * 4} width="3" height={(i + 1) * 4} rx="1.2" class:on={i < bars} />{/each}
</svg>

<style>
  .sg rect { fill: rgba(255, 255, 255, 0.22); }
  .sg rect.on { fill: currentColor; }
</style>
