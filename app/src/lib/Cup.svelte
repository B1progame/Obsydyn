<script lang="ts">
  // A trophy cup in its tier's metal, drawn (no pictures).
  import type { Tier } from './trophies.svelte'
  let { tier, size = 28, dim = false }: { tier: Tier; size?: number; dim?: boolean } = $props()
  const METAL: Record<Tier, [string, string, string]> = {
    platinum: ['#f4f7ff', '#b9c6e6', '#7f8db3'],
    gold: ['#ffe9a3', '#f0b93a', '#a86a12'],
    silver: ['#f3f5f8', '#c3c9d4', '#7d8594'],
    bronze: ['#f6c79a', '#c98444', '#7c4419'],
  }
  const id = 'cup-' + Math.random().toString(36).slice(2, 8)
  const m = $derived(METAL[tier])
</script>

<svg width={size} height={size} viewBox="0 0 32 32" class:dim aria-hidden="true">
  <defs>
    <linearGradient id={id} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color={m[0]} /><stop offset="0.5" stop-color={m[1]} /><stop offset="1" stop-color={m[2]} /></linearGradient>
  </defs>
  {#if tier === 'platinum'}
    <path d="M16 2.5l3.2 4.4 5.3-.9-.9 5.3 4.4 3.2-4.4 3.2.9 5.3-5.3-.9L16 26.5l-3.2-4.4-5.3.9.9-5.3-4.4-3.2 4.4-3.2-.9-5.3 5.3.9z" fill={`url(#${id})`} opacity="0.35" />
  {/if}
  <path d="M10 5h12v6.5a6 6 0 0 1-12 0z" fill={`url(#${id})`} />
  <path d="M10 7.5H6.8a.8.8 0 0 0-.8.9c.3 3 2 4.8 4.6 5.1M22 7.5h3.2a.8.8 0 0 1 .8.9c-.3 3-2 4.8-4.6 5.1" fill="none" stroke={m[1]} stroke-width="1.8" stroke-linecap="round" />
  <path d="M14.4 17.2h3.2l.6 4.3h-4.4z" fill={m[2]} />
  <rect x="10.5" y="21.5" width="11" height="4.6" rx="1.4" fill={`url(#${id})`} />
  <path d="M12.3 7.2c.2 2.4.9 4.2 2.2 5.4" stroke="#fff" stroke-opacity="0.55" stroke-width="1.2" fill="none" stroke-linecap="round" />
</svg>

<style>
  svg { flex: none; display: block; filter: drop-shadow(0 2px 6px rgba(0, 0, 0, 0.35)); }
  svg.dim { filter: grayscale(1) brightness(0.55); opacity: 0.6; }
</style>
