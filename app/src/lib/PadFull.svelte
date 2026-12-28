<script lang="ts">
  // A question before a start: another program left the pad in the full report (many games then see
  // nothing), or Steam is still open and changes the pad in other games. After the reset the sheet waits
  // for the controller to come back, and the start goes on by itself.
  import Sheet from './Sheet.svelte'
  import Icon from './Icon.svelte'
  import { api } from './api'
  import { closeOv } from './state.svelte'
  import { backHandlers } from './nav'
  import { padAsk } from './padfx.svelte'
  import { tr } from './lang.svelte'
  const done = (a: string | null) => { closeOv('padfull'); padAsk.answer?.(a) }
  const steam = $derived(padAsk.kind === 'steam')
  const wait = $derived(padAsk.kind === 'wait')
  let failed = $state('')
  // disconnect, then look until the pad is back in its simple mode
  $effect(() => {
    if (!wait) return
    let gone = false, good = 0, t: ReturnType<typeof setTimeout>
    const look = async () => {
      const s = await api.padBtStatus().catch(() => null)
      if (gone) return
      // twice in a row: a pad just opened looks simple until its first report arrives
      good = s?.bt && !s.enhanced ? good + 1 : 0
      if (good >= 2) done('start')
      else t = setTimeout(look, 300)
    }
    api.padBtReset().then(() => {}, e => (failed = String(e))).then(look)
    return () => { gone = true; clearTimeout(t) }
  })
  $effect(() => { backHandlers.padfull = () => done(null); return () => { delete backHandlers.padfull } })
</script>

<Sheet z={200} eyebrow="Controller" title={wait ? tr('Press the PS button') : steam ? tr('Steam is still open and changes your controller') : tr('The game may not see your controller')}
  sub={wait ? (failed ? tr(failed) : tr('The controller was disconnected to repair it. Press the PS button: the game starts by itself.')) : steam ? tr('Close Steam before this game? Your answer is remembered. A gentler way: turn off the desktop layout in the controller settings of Steam.') : tr('Another program left it in full mode. Reset it, then press the PS button: the game starts by itself.')}>
  {#snippet mark()}<Icon name="pad" size={54} />{/snippet}
  {#snippet actions()}
    {#if wait}
      <button class="lg-pill" data-f data-default onclick={() => done(null)}>{tr('Cancel')}</button>
    {:else if steam}
      <!-- the focus starts on the answer that repairs the pad: it is remembered, and Steam is only closed while no Steam game or download runs -->
      <button class="lg-pill pri" data-f data-default onclick={() => done('close')}>{tr('Close Steam first')}</button>
      <button class="lg-pill" data-f onclick={() => done('leave')}>{tr('Leave it open')}</button>
    {:else}
      <button class="lg-pill pri" data-f data-default onclick={() => (padAsk.kind = 'wait')}>{tr('Reset controller')}</button>
      <button class="lg-pill" data-f onclick={() => done('start')}>{tr('Start anyway')}</button>
    {/if}
  {/snippet}
</Sheet>
