<script lang="ts">
  // A round this player accepted is about to begin.
  import Icon from './Icon.svelte'
  import Sheet from './Sheet.svelte'
  import { closeOv, playGame } from './state.svelte'
  import { backHandlers, focusFirst } from './nav'
  import { tr, raw } from './lang.svelte'
  import { rounds, dueGame } from './rounds.svelte'
  import { onMount } from 'svelte'

  const game = $derived(dueGame())
  const close = () => { rounds.due = null; closeOv('round') }
  function start() { const g = game; close(); if (g) playGame(g) }
  onMount(() => { setTimeout(() => focusFirst('[data-default]'), 80) })
  $effect(() => { backHandlers.round = close; return () => { delete backHandlers.round } })
</script>

{#if rounds.due}
  <Sheet eyebrow={tr('Game round')} title={raw(rounds.due.title)} sub={game ? tr('Your round starts soon.') : tr('Your round starts soon. This game is not installed here.')} z={92}>
    {#snippet mark()}<Icon name="users" size={54} />{/snippet}
    {#snippet actions()}
      {#if game}<button class="lg-pill pri" data-f data-default onclick={start}><Icon name="play" size={22} />{tr('Start')}</button>{/if}
      <button class="lg-pill quiet" data-f data-default={game ? undefined : ''} onclick={close}>{tr('Close')}</button>
    {/snippet}
  </Sheet>
{/if}
