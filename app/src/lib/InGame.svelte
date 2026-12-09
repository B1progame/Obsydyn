<script lang="ts">
  // Stands in for a running demo game. Real games run in their own window.
  import Art from './Art.svelte'
  import Icon from './Icon.svelte'
  import { app, byId, toast, openOv } from './state.svelte'
  import { backHandlers } from './nav'
  import { api } from './api'
  $effect(() => { backHandlers.ingame = () => openOv('control'); return () => { delete backHandlers.ingame } })
  const run = $derived(app.running.find(r => r.game.startsWith('demo:')))
  const g = $derived(run ? byId(run.game) : undefined)
  const mm = $derived(String(Math.floor((run?.elapsed_secs ?? 0) / 60)).padStart(2, '0') + ':' + String((run?.elapsed_secs ?? 0) % 60).padStart(2, '0'))
</script>

{#if g}
<div class="ig" data-ov>
  <Art {g} pos="50% 60%" />
  <div class="hud">
    <div class="eyebrow">Demo game running</div>
    <h1 class="h1">{g.title}</h1>
    <div class="muted">{mm}. A real game would fill the screen here. Press C or the PS button for the control center.</div>
    <button class="btn" data-f data-default onclick={() => api.quitGame(g.id).then(() => toast('Asked the game to close…'))}><Icon name="x" size={22} />Close game</button>
  </div>
</div>
{/if}

<style>
  .ig { position: absolute; inset: 0; z-index: 50; }
  .hud { position: absolute; left: 96px; bottom: 96px; display: flex; flex-direction: column; gap: 16px; align-items: flex-start; padding: 32px 40px; border-radius: 34px; background: rgba(4, 5, 9, 0.5); backdrop-filter: blur(24px); max-width: 900px; }
  .h1 { font-size: 3.4rem; }
  .muted { font-size: 1.2rem; }
</style>
