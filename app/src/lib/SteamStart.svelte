<script lang="ts">
  // "Start without Steam" for one Steam game (nosteam.rs decides at every start).
  import Row from './Row.svelte'
  import { gs, setG, toast } from './state.svelte'
  import { tr } from './lang.svelte'
  import type { Game } from './types'

  let { g }: { g: Game } = $props()
  const choice = $derived(gs('steamstart:' + g.id, ''))
  const asked = $derived(gs('needssteam:' + g.id, '') === '1')
  async function choose(v: string | boolean | number) {
    await setG('steamstart:' + g.id, String(v))
    // a new choice forgets what an earlier start showed
    await setG('needssteam:' + g.id, '')
    toast(tr('Used from the next start'))
  }
</script>

<Row label="Start through Steam" desc="Automatic uses Steam, except for a game that another Steam account on this PC installed" kind="cycle" value={choice} options={[{ v: '', l: tr('As in Settings') }, { v: 'auto', l: tr('Automatic') }, { v: 'without', l: tr('Without Steam') }, { v: 'with', l: tr('With Steam') }]} onchange={choose} />
<div class="lead">{tr('Without Steam there are no cloud saves, achievements, Steam play time, overlay or Workshop, and some games show other saves. A game that needs Steam starts through Steam.')}</div>
{#if asked && choice !== 'without' && choice !== 'with'}<div class="lead">{tr('This game asked for Steam, so Automatic starts it through Steam.')}</div>{/if}
  {#if asked && choice === 'without'}<div class="lead">{tr('This game needs Steam, so it starts through Steam.')}</div>{/if}

<style>
  .lead { font-size: 1rem; color: var(--faint); margin: 0 4px; }
</style>
