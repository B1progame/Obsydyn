<script lang="ts">
  // In the call and in the call settings. A pill like its neighbours, so the pad reaches it the same way.
  import { tr } from '../lang.svelte'
  import { app as me } from './web/call/state.svelte'
  import { noiseFailed, noiseHere, noiseOn, toggleNoise } from './noise.svelte'
  let { small = false, hint = false }: { small?: boolean; hint?: boolean } = $props()
</script>

{#if noiseHere() && me.user}
  <button class="lg-pill quiet" class:sm={small} data-f role="switch" aria-checked={noiseOn()} onclick={toggleNoise}>{tr('Remove background noise')}: {noiseOn() ? tr('On') : tr('Off')}</button>
  {#if noiseFailed()}<small class="noise" role="status">{tr('Did not work just now: the plain microphone is in use.')}</small>
  {:else if hint}<small class="noise">{tr('Filters fans and keyboards out of your voice, on your device.')}</small>{/if}
{/if}

<style>
  .lg-pill { text-align: center; }
  .noise { flex-basis: 100%; opacity: 0.75; }
</style>
