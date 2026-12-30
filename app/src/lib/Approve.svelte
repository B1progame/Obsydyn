<script lang="ts">
  import { tr, tf, raw } from './lang.svelte'
  import Pin from './Pin.svelte'
  import { app, closeOv, pid, playGame } from './state.svelte'
  import { api } from './api'
  import { backHandlers } from './nav'
  import { lockText } from './parent.svelte'
  const g = $derived(app.detailFor)
  const owner = $derived(app.profiles.find(p => p.id === g?.owner) ?? app.profiles.find(p => p.kind.kind === 'full'))
  const bed = $derived(app.approveFor === 'bedtime')
  // a parent decides: bedtime needs the parent PIN, a shared game its owner's PIN. The app checks it again when the game starts.
  const needs = $derived(bed ? app.profiles.some(p => p.kind.kind === 'full' && p.pin) : !!owner?.pin)
  let cmp: ReturnType<typeof Pin> | undefined = $state()
  let note = $state('')
  function ok(pin?: string) { closeOv('approve'); if (g) playGame(g, true, pin) }
  async function check(code: string) {
    const r = bed ? await api.parentCheck(code, pid()) : await api.pinCheck(owner!.id!, code)
    if (r.ok) ok(code); else { note = lockText(r); cmp?.wrong() }
  }
  $effect(() => { backHandlers.approve = () => closeOv('approve'); return () => { delete backHandlers.approve } })
</script>

<div class="ap" data-ov role="dialog" aria-modal="true" aria-label={g?.title}>
  <div class="eyebrow">{g?.title}</div>
  {#if needs}
    <Pin bind:this={cmp} {note} title={bed ? tr('It is past bedtime. A parent can allow one more game.') : tf('{0} has to approve this game', raw(owner?.name ?? ''))} onsubmit={check} oncancel={() => closeOv('approve')} />
  {:else}
    <div class="h1">{bed ? tr('It is past bedtime. A parent can allow one more game.') : tf('{0} has to approve this game', raw(owner?.name ?? ''))}</div>
    <div class="acts"><button class="lg-pill pri" data-f data-default onclick={() => ok()}>Approve</button><button class="lg-pill" data-f onclick={() => closeOv('approve')}>Cancel</button></div>
  {/if}
</div>

<style>
  .ap { position: absolute; inset: 0; z-index: 75; background: var(--lg-sheet-bg); backdrop-filter: var(--lg-sheet-blur); display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 30px; padding: 0 48px; box-sizing: border-box; animation: in 0.35s var(--ease); }
  @keyframes in { from { opacity: 0; } }
  .h1 { font-size: 2.6rem; line-height: 1.15; text-align: center; max-width: 1100px; text-wrap: balance; overflow-wrap: anywhere; }
  .acts { display: flex; flex-wrap: wrap; justify-content: center; gap: 16px; }
</style>
