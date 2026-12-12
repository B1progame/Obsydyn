<script lang="ts">
  // The picture of a trophy that has no picture from its service: a drawn badge in the tier's metal with
  // a glyph for what it is for (Obsydyn's play-time trophies), or, for Minecraft, the advancement's frame
  // (task, goal, challenge) around the item picture taken from the installed game, shown pixel-crisp.
  import type { Tier } from './trophies.svelte'
  let { tier = 'bronze', glyph = 'star', label = '', frame = '', src = '', dim = false }: { tier?: Tier; glyph?: string; label?: string; frame?: '' | 'task' | 'goal' | 'challenge'; src?: string; dim?: boolean } = $props()
  const METAL: Record<Tier, [string, string, string]> = {
    platinum: ['#f4f7ff', '#b9c6e6', '#7f8db3'],
    gold: ['#ffe9a3', '#f0b93a', '#a86a12'],
    silver: ['#f3f5f8', '#c3c9d4', '#7d8594'],
    bronze: ['#f6c79a', '#c98444', '#7c4419'],
  }
  const id = 'ta-' + Math.random().toString(36).slice(2, 8)
  const m = $derived(METAL[tier])
  // each glyph is drawn on a 24 x 24 grid
  const GLYPHS: Record<string, string> = {
    play: 'M9 6.2v11.6l9.4-5.8z',
    clock: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM12 7.5V12l3.2 2',
    hourglass: 'M7 4h10v3.6L13.2 12l3.8 4.4V20H7v-3.6l3.8-4.4L7 7.6z',
    bolt: 'M13.4 3L6 13.4h5L10.2 21 18 10.4h-5z',
    calendar: 'M5 7.5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2V18a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2zM5 10.5h14M9 4v3M15 4v3',
    back: 'M5 12a7 7 0 1 0 2.2-5.1M4.6 4.2v3.8h3.8',
    cube: 'M12 3.5l7.5 4.2v8.6L12 20.5l-7.5-4.2V7.7zM4.5 7.7L12 12l7.5-4.3M12 12v8.5',
    star: 'M12 3.6l2.5 5.2 5.7.8-4.1 4 1 5.7L12 16.6l-5.1 2.7 1-5.7-4.1-4 5.7-.8z',
  }
  const FILLED = new Set(['play', 'bolt', 'star'])
  const d = $derived(GLYPHS[glyph] ?? GLYPHS.star)
</script>

{#if frame}
  <svg viewBox="0 0 68 68" class:dim aria-hidden="true">
    {#if frame === 'challenge'}
      <polygon points="34,3 41,10 51,8 53,18 63,21 58,30 64,38 55,43 55,53 45,53 40,62 34,57 28,62 23,53 13,53 13,43 4,38 10,30 5,21 15,18 17,8 27,10" fill="#4b2477" stroke="#c995ff" stroke-width="2.5" stroke-linejoin="round" />
    {:else if frame === 'goal'}
      <rect x="3" y="9" width="62" height="50" rx="25" fill="#34404f" stroke="#a9bdd6" stroke-width="2.5" />
    {:else}
      <rect x="4" y="4" width="60" height="60" rx="9" fill="#3a3a41" stroke="#9a9aa6" stroke-width="2.5" />
    {/if}
    {#if src}
      <image href={src} x="18" y="18" width="32" height="32" style="image-rendering: pixelated" />
    {:else}
      <g transform="translate(20 20) scale(1.2)" fill="none" stroke="#e8e8f2" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d={GLYPHS.cube} /></g>
    {/if}
  </svg>
{:else}
  <svg viewBox="0 0 68 68" class:dim aria-hidden="true">
    <defs>
      <linearGradient id={id} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color={m[1]} /><stop offset="1" stop-color={m[2]} /></linearGradient>
      <radialGradient id="{id}h" cx="0.3" cy="0.2" r="0.8"><stop offset="0" stop-color="#fff" stop-opacity="0.45" /><stop offset="1" stop-color="#fff" stop-opacity="0" /></radialGradient>
    </defs>
    <rect width="68" height="68" fill={`url(#${id})`} />
    <rect width="68" height="68" fill={`url(#${id}h)`} />
    <circle cx="34" cy="31" r="21" fill="none" stroke={m[0]} stroke-opacity="0.55" stroke-width="1.5" />
    <g transform="translate(16 12) scale(1.5)" fill={FILLED.has(glyph) ? '#fff' : 'none'} fill-opacity="0.95" stroke="#fff" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path {d} /></g>
    {#if label}<text x="34" y="62" text-anchor="middle" font-size="13" font-weight="800" fill="#fff" stroke="rgba(0,0,0,0.35)" stroke-width="0.6" paint-order="stroke">{label}</text>{/if}
  </svg>
{/if}

<style>
  svg { display: block; width: 100%; height: 100%; }
  svg.dim { filter: grayscale(1) brightness(0.6); opacity: 0.75; }
</style>
