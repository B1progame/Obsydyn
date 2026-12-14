<script lang="ts">
  import Pin from './Pin.svelte'
  import { app, closeOv, playGame } from './state.svelte'
  import { backHandlers } from './nav'
  const g = $derived(app.detailFor)
  const owner = $derived(app.profiles.find(p => p.id === g?.owner) ?? app.profiles.find(p => p.kind.kind === 'full'))
  let cmp: ReturnType<typeof Pin> | undefined = $state()
  function ok() { closeOv('approve'); if (g) playGame(g, true) }
  function check(p: string) { if (p === owner?.pin) ok(); else cmp?.wrong() }
  $effect(() => { backHandlers.approve = () => closeOv('approve'); return () => { delete backHandlers.approve } })
</script>

<div class="ap" data-ov>
  <div class="eyebrow">{g?.title}</div>
  {#if owner?.pin}
    <Pin bind:this={cmp} title="{owner.name} has to approve this game" onsubmit={check} oncancel={() => closeOv('approve')} />
  {:else}
    <div class="h1">{owner?.name} has to approve this game</div>
    <div class="acts"><button class="lg-pill pri" data-f data-default onclick={ok}>Approve</button><button class="lg-pill" data-f onclick={() => closeOv('approve')}>Cancel</button></div>
  {/if}
</div>

<style>
  .ap { position: absolute; inset: 0; z-index: 75; background: rgba(4, 5, 9, 0.86); backdrop-filter: blur(40px); display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 30px; }
  .h1 { font-size: 2.6rem; text-align: center; }
  .acts { display: flex; gap: 16px; }
</style>
