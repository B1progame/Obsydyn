<script lang="ts">
  // The Obsydyn mark with its nine facets (same shape and colours as Logo.svelte in the app).
  // "live" lets every facet catch the pointer's light; "second" runs a light along the outline.
  let { size = 28, live = false, second = null, wave = false }: { size?: number | string; live?: boolean; second?: number | null; wave?: boolean } = $props();
  const id = $props.id();
  // points, light colour, dark colour, how much the facet faces right / down
  const facets: [string, string, string, number, number][] = [
    ["10,40 30,22 38,40", "#6f8dff", "#2b3fa8", -1, -0.6], ["30,22 50,40 38,40", "#b4c6ff", "#4e6dff", -0.5, -0.9], ["30,22 70,22 50,40", "#eef2ff", "#9fb3ff", 0, -1.2],
    ["70,22 62,40 50,40", "#d9b8ff", "#7d54e8", 0.5, -0.9], ["70,22 90,40 62,40", "#c18bff", "#5a2fc2", 1, -0.6],
    ["10,40 34,40 50,86", "#28b6ea", "#16358f", -1, 0.5], ["34,40 50,40 50,86", "#7ad8ff", "#3b6cf0", -0.4, 0.9], ["50,40 66,40 50,86", "#9d8cff", "#4a35c9", 0.4, 0.9], ["66,40 90,40 50,86", "#e08cff", "#7a2ec0", 1, 0.5],
  ];
</script>

<svg class="gem" class:live class:wave width={size} height={size} viewBox="0 0 100 100" aria-hidden="true">
  <defs>{#each facets as f, i}<linearGradient id="{id}-{i}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color={f[1]} /><stop offset="1" stop-color={f[2]} /></linearGradient>{/each}</defs>
  {#each facets as f, i}<polygon points={f[0]} fill="url(#{id}-{i})" />{/each}
  {#if live}{#each facets as f, i}<polygon class="glint" points={f[0]} style="--fx:{f[3]};--fy:{f[4]};--n:{i}" />{/each}{/if}
  <path class="cuts" d="M30 22H70L90 40L50 86L10 40Z M10 40H90 M30 22L38 40L50 40L62 40L70 22 M30 22L50 40L70 22 M34 40L50 86L66 40 M50 40V86" />
  {#if second !== null}<path class="runner" d="M50 22H70L90 40L50 86L10 40L30 22H50" pathLength="60" style="stroke-dashoffset:{-second}" />{/if}
</svg>

<style>
  .gem { display: block; overflow: visible; flex: none; }
  .cuts { fill: none; stroke: rgba(255, 255, 255, 0.55); stroke-width: 1.1; stroke-linejoin: round; }
  .live .cuts { stroke-width: 0.45; stroke: rgba(255, 255, 255, 0.62); }
  .glint { fill: #fff; opacity: clamp(0, calc(0.05 + var(--tilt-x, -0.2) * var(--fx) * 0.75 + var(--tilt-y, -0.2) * var(--fy) * 0.75), 0.6); transition: opacity 0.35s ease-out; }
  .runner { fill: none; stroke: #fff; stroke-width: 1.5; stroke-linecap: round; stroke-dasharray: 2.4 57.6; filter: drop-shadow(0 0 1.6px #fff) drop-shadow(0 0 4px #9fb3ff); }
  /* one facet after the other lights up: waiting, or somebody talking */
  .wave .glint { animation: facet 1.8s ease-in-out infinite; animation-delay: calc(var(--n) * 0.2s); }
  @keyframes facet { 0%, 45%, 100% { opacity: 0.04; } 18% { opacity: 0.75; } }
  @media (prefers-reduced-motion: reduce) { .wave .glint { animation: none; } }
</style>
