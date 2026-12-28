<script lang="ts">
  // The time of the browser or of a child's program is over. Nothing is ended here: a program may hold unsaved work.
  import Icon from './Icon.svelte'
  import Sheet from './Sheet.svelte'
  import { closeOv, openOv } from './state.svelte'
  import { kt } from './kidstate.svelte'
  import { backHandlers, focusFirst } from './nav'
  import { tr } from './lang.svelte'
  import { onMount } from 'svelte'

  onMount(() => { setTimeout(() => focusFirst('[data-default]'), 80) })
  const close = () => closeOv('timeup')
  $effect(() => { backHandlers.timeup = close; return () => { delete backHandlers.timeup } })
  const WHY: Record<string, string> = {
    limit: 'The time for today is used up. Save your work and close the program.',
    bedtime: 'It is past bedtime. Save your work and close the program.',
    online: 'A parent has locked this account. The browser stays closed.',
  }
</script>

<Sheet tone="warn" eyebrow={tr('Family')} title={tr('Play time is over')} sub={tr(WHY[kt.over] ?? WHY.limit)} z={88}>
  {#snippet mark()}<Icon name="clock" size={54} />{/snippet}
  {#snippet actions()}
    <button class="lg-pill" data-f data-default onclick={close}>{tr('OK')}</button>
    {#if kt.over === 'limit'}<button class="lg-pill quiet" data-f onclick={() => { close(); openOv('extra') }}>{tr('Add time')}</button>{/if}
  {/snippet}
</Sheet>
