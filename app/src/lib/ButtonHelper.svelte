<script lang="ts">
  // "Buttons in this game": the helper card, opened from the control center or the game page. Over a running
  // game it can also be shown again as the small card on top of the game.
  import { onMount } from 'svelte'
  import Icon from './Icon.svelte'
  import ButtonCard from './ButtonCard.svelte'
  import { app, closeOv, toast } from './state.svelte'
  import { backHandlers } from './nav'
  import { api, type HelperCard } from './api'
  import { layoutFor, layoutText } from './remap'
  import { tr } from './lang.svelte'

  let card = $state<HelperCard | null>(null)
  const id = $derived(app.helperFor ?? app.running[0]?.game ?? '')
  const game = $derived(app.games.find(g => g.id === id))
  const live = $derived(!!id && app.running.some(r => r.game === id))
  const remapText = () => { const l = layoutFor(id); return Object.keys(l).length ? layoutText(l) : null }
  onMount(() => { api.buttonHelper(id, remapText()).then(c => (card = c)).catch(e => toast(String(e))) })
  $effect(() => { backHandlers.bhelper = () => closeOv('bhelper'); return () => { delete backHandlers.bhelper } })
  function over() { api.buttonHelperPop(id, remapText(), true, card?.says ? tr(card.says) : tr('In this game: {0} prompts')).then(ok => { if (ok) closeOv('bhelper') }).catch(e => toast(String(e))) }
</script>

<div class="lg-scrim" style="z-index: 50">
  <div class="panel lg lg-rise" data-ov>
    <div class="lg-title">{tr('Buttons in this game')}</div>
    {#if game}<div class="lg-sub">{game.title}</div>{/if}
    {#if card}<ButtonCard {card} size={56} />{:else}<div class="lg-sub">{tr('Checking')}</div>{/if}
    <div class="acts">
      {#if live && card && card.rows.length}<button class="lg-pill" data-f onclick={over}><Icon name="eye" size={22} />{tr('Show over the game')}</button>{/if}
      <button class="lg-pill pri" data-f data-default onclick={() => closeOv('bhelper')}><Icon name="check" size={22} />{tr('Done')}</button>
    </div>
  </div>
</div>

<style>
  .panel { width: min(980px, 1766.4px); padding: 44px 52px; display: flex; flex-direction: column; gap: 22px; }
  .acts { display: flex; gap: 14px; justify-content: flex-end; margin-top: 4px; }
</style>
