<script lang="ts">
  // While Obsydyn looks for games: a slim bar at the top of the screen with where it is looking.
  import ProgressBar from './ProgressBar.svelte'
  import { app } from './state.svelte'
  const p = $derived(app.progress?.task === 'scan' && app.progress.done < app.progress.total && !app.ov.includes('scan') && !app.ov.includes('analyze') ? app.progress : null)
</script>

{#if p}
  <div class="sb glass">
    <ProgressBar value={p.total ? p.done / p.total : null} label={p.label ? 'Looking for games: ' + p.label : 'Looking for games'} detail="{p.done + 1} of {p.total}" />
  </div>
{/if}

<style>
  .sb { position: absolute; left: 50%; top: 124px; transform: translateX(-50%); width: 560px; padding: 16px 24px 18px; border-radius: 24px; z-index: 90; animation: drop 0.35s var(--ease); }
</style>
