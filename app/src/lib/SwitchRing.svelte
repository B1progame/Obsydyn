<script lang="ts">
  // A calm ring that fills while both shoulder buttons are held: the quick player switch is coming.
  import Icon from './Icon.svelte'
  import { tr } from './lang.svelte'
  import { sw } from './switcher.svelte'
  const R = 34, C = 2 * Math.PI * R
</script>

{#if sw.progress > 0.12}
  <div class="ring lg-inset" role="status" aria-label={tr('Hold to switch player')}>
    <svg viewBox="0 0 80 80" width="76" height="76" aria-hidden="true">
      <circle cx="40" cy="40" r={R} class="bg" />
      <circle cx="40" cy="40" r={R} class="fg" stroke-dasharray={C} stroke-dashoffset={C * (1 - sw.progress)} />
    </svg>
    <span class="ic"><Icon name="users" size={28} sw={1.5} /></span>
  </div>
{/if}

<style>
  .ring { position: absolute; left: 50%; bottom: 75.6px; translate: -50% 0; width: 92px; height: 92px; border-radius: 50%; display: grid; place-items: center; z-index: 80; pointer-events: none; animation: in 0.25s var(--ease); }
  @keyframes in { from { opacity: 0; scale: 0.9; } }
  svg { position: absolute; transform: rotate(-90deg); }
  circle { fill: none; stroke-width: 4; }
  .bg { stroke: rgba(255, 255, 255, 0.14); }
  .fg { stroke: var(--ac, #fff); stroke-linecap: round; }
  .ic { display: grid; place-items: center; }
  @media (prefers-reduced-motion: reduce) { .ring { animation: none; } }
</style>
