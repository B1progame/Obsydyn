<script lang="ts">
  import { i18n } from "./i18n.svelte";
  let { data, labelA, labelB, labelLimit, unit = "h" }: { data: { day: string; games: number; apps: number; limit?: number }[]; labelA: string; labelB: string; labelLimit: string; unit?: string } = $props();
  let W = $state(720);
  const H = 250, L = 34, B = 28, T = 12;
  const max = $derived(Math.max(3600, ...data.map((d) => Math.max(d.games, d.apps, d.limit ?? 0))));
  const step = $derived([3600, 7200, 10800, 14400, 21600, 43200].find((s) => max / s <= 4) ?? 43200);
  const top = $derived(Math.ceil(max / step) * step);
  const slot = $derived((W - L) / Math.max(1, data.length));
  const bw = $derived(Math.max(2, Math.min(18, slot * 0.34)));
  const y = (s: number) => T + (H - B - T) * (1 - s / top);
  const ticks = $derived(Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step));
  const every = $derived(data.length > 14 ? (W < 500 ? 7 : 5) : 1);
  const dl = (d: string) => (data.length > 8 ? d.slice(8) : new Date(d + "T12:00:00Z").toLocaleDateString(i18n.lang, { weekday: "short" }));
  const limitPts = $derived(data.map((d, i) => (d.limit ? `${L + slot * i + slot / 2},${y(d.limit)}` : "")).filter(Boolean).join(" "));
</script>

<div bind:clientWidth={W}>
  <svg class="chart" width={W} height={H} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${labelA}, ${labelB}`}>
    {#each ticks as tk}
      <line x1={L} x2={W} y1={y(tk)} y2={y(tk)} class="grid" />
      <text x={L - 8} y={y(tk) + 4} text-anchor="end">{tk / 3600}{unit}</text>
    {/each}
    {#each data as d, i}
      {@const cx = L + slot * i + slot / 2}
      <rect x={cx - bw - 1} y={y(d.games)} width={bw} height={Math.max(0, H - B - y(d.games))} rx={Math.min(4, bw / 2)} class="s-games" />
      <rect x={cx + 1} y={y(d.apps)} width={bw} height={Math.max(0, H - B - y(d.apps))} rx={Math.min(4, bw / 2)} class="s-apps" />
      {#if (data.length - 1 - i) % every === 0}<text x={cx} y={H - 8} text-anchor="middle">{dl(d.day)}</text>{/if}
    {/each}
    {#if limitPts.includes(" ")}<polyline points={limitPts} class="s-limit" />{/if}
  </svg>
</div>
<div class="legend"><span><i class="k-games"></i>{labelA}</span><span><i class="k-apps"></i>{labelB}</span>{#if limitPts}<span><i class="k-limit"></i>{labelLimit}</span>{/if}</div>
