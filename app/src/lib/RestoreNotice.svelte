<script lang="ts">
  // The restore chosen before the restart did not happen: said once, until confirmed.
  import { closeOv, app } from './state.svelte'
  import { tr, tf, raw } from './lang.svelte'
  import { backHandlers, focusFirst } from './nav'
  const WHY: Record<string, string> = { damaged: 'The backup is damaged or incomplete.', newpin: 'Some PINs could not be restored and no new adult PIN was given.' }
  const reason = $derived(app.restoreFailed)
  const ok = () => closeOv('restorefail')
  $effect(() => { backHandlers.restorefail = ok; const t = setTimeout(() => focusFirst(), 60); return () => { clearTimeout(t); delete backHandlers.restorefail } })
</script>

<div class="rn" data-ov role="alertdialog" aria-modal="true" aria-labelledby="rn-title">
  <div class="lg-title" id="rn-title">{tr('The backup was not restored')}</div>
  {#if reason.startsWith('incomplete')}
    <p>{tr('The restore was interrupted and could not be undone yet. Your data is in a folder named before-restore. Restart Obsydyn to try again.')}</p>
  {:else}
    <p>{tr('Your data is unchanged.')}</p>
    <p class="muted">{tf('Reason: {0}', WHY[reason] ? tr(WHY[reason]) : raw(reason))}</p>
  {/if}
  <button class="lg-pill" data-f data-default onclick={ok}>OK</button>
</div>

<style>
  .rn { position: absolute; inset: 0; z-index: 97; background: var(--lg-sheet-bg); backdrop-filter: var(--lg-sheet-blur); display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 1.2rem; padding: 8%; text-align: center; }
  p { max-width: 40rem; margin: 0; }
</style>
