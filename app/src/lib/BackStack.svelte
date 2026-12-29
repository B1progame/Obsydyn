<script lang="ts">
  // Home's background. The picture on screen greys out and goes, then the new game's comes: two pictures never lie
  // over each other. One that is leaving plays no trailer and reports no end.
  import { untrack } from 'svelte'
  import Backdrop from './Backdrop.svelte'
  import { app, byId } from './state.svelte'
  import type { Game } from './types'
  import { push, settle, type Layer } from './backstack'
  let { id, mode, onended = undefined }: { id: string; mode: (g: Game) => string; onended?: () => void } = $props()

  const OUT = 260, IN = 520
  // from here on nothing of the wallpaper is seen: it, its lights and its specks rest (App.svelte)
  $effect(() => {
    if (!id) { app.covered = false; return }
    const t = setTimeout(() => (app.covered = true), 400)
    return () => clearTimeout(t)
  })
  $effect(() => () => { app.covered = false })
  let n = 0
  let layers = $state.raw<Layer[]>(untrack(() => (id ? [{ id, key: 0, fade: '' }] : [])))
  $effect(() => {
    const want = id
    untrack(() => (layers = push(layers, want, ++n)))
    // racing through the row: the grey stays until a game has been selected for a moment
    const t = setTimeout(() => (layers = settle(layers, want, ++n)), OUT + 20)
    return () => clearTimeout(t)
  })
</script>

<div class="grey" class:on={!!id} aria-hidden="true"></div>
{#each layers as l (l.key)}
  {@const g = byId(l.id)}
  <div class="backdrop" class:out={l.fade === 'out'} style:--out="{OUT}ms" style:--in="{IN}ms">
    {#if g}<Backdrop {g} mode={mode(g)} live={l.fade !== 'out'} {onended} />{/if}
  </div>
{/each}

<style>
  /* what is seen between two pictures: a calm grey, not the wallpaper */
  .grey { position: absolute; inset: 0; background: linear-gradient(160deg, #2b2e36, #14161b 70%); opacity: 0; transition: opacity 0.3s ease; }
  .grey.on { opacity: 1; }
  /* transitions, not animations: turned round half way they go on from where they are, nothing jumps */
  .backdrop { position: absolute; inset: 0; overflow: hidden; opacity: 1; filter: none; transition: opacity var(--in) ease-out, filter var(--in) ease-in; }
  .backdrop.out { opacity: 0; filter: grayscale(1); transition: opacity var(--out) ease-in, filter calc(var(--out) * 0.5) ease-out; }
  @starting-style { .backdrop { opacity: 0; filter: grayscale(1); } }
</style>
