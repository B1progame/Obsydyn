<script lang="ts">
  // A dare in a message: the game and its course. The game itself is on the website; no game code is here.
  import { tr } from '../lang.svelte'
  import { call } from '../online.svelte'
  import type { Dare } from './web/game/dare'

  let { dare }: { dare: Dare } = $props()
  const name = $derived(dare.game === 'jet' ? 'Redline' : dare.game === 'flow' ? 'Flow' : dare.game === 'orbit' ? 'Orbit' : tr('Wave'))
  const open = () => void call('online_open', { page: dare.game, user: dare.seed || null }).catch(() => {})
</script>

<div class="dare lg-inset">
  <span><b>{name}</b><small>{tr('Same course')}</small></span>
  <button class="lg-pill sm" data-f onclick={open}>{tr('Play')}</button>
</div>

<style>
  .dare { display: flex; align-items: center; gap: 18px; padding: 10px 12px 10px 20px; border-radius: 22px; align-self: flex-start; flex: none; }
  .dare.lg-inset { margin-top: -4px; }
  span { display: flex; flex-direction: column; }
  small { color: var(--faint); font-size: 0.875rem; }
</style>
