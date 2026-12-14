<script lang="ts">
  // While Obsydyn looks for games: a slim bar at the top of the screen with where it is looking.
  import ProgressBar from './ProgressBar.svelte'
  import { app } from './state.svelte'
  const p = $derived(app.progress?.task === 'scan' && app.progress.done < app.progress.total && !app.ov.includes('scan') && !app.ov.includes('analyze') ? app.progress : null)
</script>

{#if p}
  <div class="sb lg" data-nosnow>
    <ProgressBar value={p.total ? p.done / p.total : null} label={p.label ? 'Looking for games: ' + p.label : 'Looking for games'} detail="{p.done + 1} of {p.total}" />
  </div>
{/if}

<style>
  .sb { position: absolute; left: 50%; top: 26px; transform: translateX(-50%); width: 520px; padding: 11px 26px 13px; border-radius: 30px; z-index: 90; --lg-shadow: 0 14px 36px -10px rgba(0, 0, 0, 0.55); }
  .sb :global(.row) { font-size: 0.9375rem; }
  .sb :global(.l) { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0; }
</style>
