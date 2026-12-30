<script lang="ts">
  // A game that starts through umu can take minutes the first time (Proton is downloaded once): a slim bar says so.
  import ProgressBar from './ProgressBar.svelte'
  import { app, byId } from './state.svelte'
  import { tf, tr } from './lang.svelte'
  // a start that is over within a few seconds needs no words
  const r = $derived(app.running.find(x => x.starting && x.phase !== undefined && x.elapsed_secs >= 4 && (x.phase || x.elapsed_secs >= 12)))
  const title = $derived(r ? (byId(r.game)?.title ?? '') : '')
  const line = $derived(!r ? '' : r.phase === 'download' ? tr('Proton is being downloaded. Only the first time, this can take a few minutes.') : r.phase === 'unpack' ? tr('Proton is being unpacked. Only the first time.') : tr('Getting ready. The first start of a game takes longer.'))
</script>

{#if r && !app.ov.includes('crash')}
  <div class="sp lg" data-nosnow role="status" aria-live="polite">
    <ProgressBar value={null} label={tf('{0} is starting', title)} detail="{Math.floor(r.elapsed_secs / 60)}:{String(r.elapsed_secs % 60).padStart(2, '0')}" />
    <small>{line}</small>
  </div>
{/if}

<style>
  .sp { position: absolute; right: 48px; bottom: 44px; width: 430px; padding: 15px 28px 16px; border-radius: 30px; z-index: 90; --lg-shadow: 0 14px 36px -10px rgba(0, 0, 0, 0.55); }
  .sp :global(.l) { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0; }
  small { display: block; margin-top: 7px; font-size: 0.875rem; color: var(--dim); }
</style>
