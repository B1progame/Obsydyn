<script lang="ts">
  // A row of bars with a label under each; the highest one is lit in the art's colour and carries its value.
  // Used for the months and the days of the week (plays and trophies). Bars grow from the baseline.
  let { values, labels, best, shown, height = 330 }: { values: number[]; labels: string[]; best: number; shown: string; height?: number } = $props()
  const max = $derived(Math.max(1, ...values))
</script>

<div class="bars" style:--h="{height}px" role="img" aria-label={labels.map((l, i) => l + ' ' + values[i]).join(', ')}>
  {#each values as v, i}
    <div class="col" class:hit={i === best} style:--i={i}>
      <div class="slot">
        {#if i === best}<span class="pv lg-num">{shown}</span>{/if}
        <i class="bar" style:height="{v > 0 ? Math.max(14, (v / max) * height) : 6}px"></i>
      </div>
      <span class="lb">{labels[i]}</span>
    </div>
  {/each}
</div>

<style>
  .bars { display: flex; gap: 16px; align-items: flex-end; width: 100%; }
  .col { flex: 1; min-width: 0; display: flex; flex-direction: column; align-items: center; gap: 12px; }
  .slot { height: calc(var(--h) + 60px); width: 100%; display: flex; flex-direction: column; justify-content: flex-end; align-items: center; gap: 10px; }
  .bar { display: block; width: 100%; border-radius: 20px 20px 8px 8px; background: rgba(255, 255, 255, 0.24); box-shadow: inset 0 0 0 1.5px rgba(255, 255, 255, 0.14); transform-origin: bottom; animation: wr-grow 1.1s calc(var(--i) * 60ms + 800ms) var(--ease) both; }
  .hit .bar { background: linear-gradient(180deg, color-mix(in srgb, var(--wa) 60%, #fff), var(--wa)); box-shadow: 0 0 50px color-mix(in srgb, var(--wa) 55%, transparent); }
  .pv { font-size: 34px; font-weight: 780; color: #fff; white-space: nowrap; }
  .lb { font-size: 24px; font-weight: 650; color: #fff; text-shadow: 0 0 6px rgba(0, 0, 0, 1), 0 0 14px rgba(0, 0, 0, 0.9), 0 1px 3px rgba(0, 0, 0, 1); margin-top: 4px; white-space: nowrap; }
  .hit .lb { color: #fff; font-weight: 760; }
  @keyframes wr-grow { from { transform: scaleY(0.04); opacity: 0; } to { transform: none; opacity: 1; } }
  @media (prefers-reduced-motion: reduce) { .bar { animation: none; } }
</style>
