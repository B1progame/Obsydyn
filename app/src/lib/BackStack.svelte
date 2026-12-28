<script lang="ts">
  // Home's background. A new game is faded in over the one before it; only the top layer plays a trailer or
  // reports its end, so nothing that belongs to a game already left can reach the screen.
  import { untrack } from 'svelte'
  import Backdrop from './Backdrop.svelte'
  import { byId } from './state.svelte'
  import type { Game } from './types'
  import { push, settle, type Layer } from './backstack'
  let { id, mode, onended = undefined }: { id: string; mode: (g: Game) => string; onended?: () => void } = $props()

  const FADE = 700
  let n = 0
  let layers = $state.raw<Layer[]>(untrack(() => (id ? [{ id, key: 0, fade: '' }] : [])))
  $effect(() => {
    const want = id
    untrack(() => (layers = push(layers, want, ++n)))
    const t = setTimeout(() => (layers = settle(layers)), FADE + 60)
    return () => clearTimeout(t)
  })
</script>

{#each layers as l, i (l.key)}
  {@const g = byId(l.id)}
  <div class="backdrop" class:in={l.fade === 'in'} class:out={l.fade === 'out'} style:--fade="{FADE}ms">
    {#if g}<Backdrop {g} mode={mode(g)} live={i === layers.length - 1 && l.fade !== 'out'} {onended} />{/if}
  </div>
{/each}

<style>
  .backdrop { position: absolute; inset: 0; overflow: hidden; }
  .in { animation: bdin var(--fade) ease both; }
  .out { animation: bdout var(--fade) ease forwards; }
  @keyframes bdin { from { opacity: 0; } }
  @keyframes bdout { to { opacity: 0; } }
</style>
