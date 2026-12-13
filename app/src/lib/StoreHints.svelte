<script lang="ts">
  // The line at the bottom of a Store page: what each button does for the item that has focus.
  // An element says which set it wants with data-hint; data-wished marks a game that is on the wishlist.
  import { onMount } from 'svelte'
  import { app } from './state.svelte'
  type Key = 'A' | 'B' | 'X' | 'Y' | 'LB RB'
  let { sets = {}, floor = 28 }: { sets?: Record<string, [Key, string][]>; floor?: number } = $props()
  const BASE: Record<string, [Key, string][]> = {
    card: [['A', 'Open'], ['Y', 'Wishlist'], ['B', 'Back']],
    pick: [['A', 'Choose'], ['B', 'Back']],
    tabs: [['A', 'Select'], ['LB RB', 'Switch tab'], ['B', 'Back']],
  }
  let kind = $state('card')
  let wished = $state(false)
  const KBD: Record<string, string> = { A: 'Enter', B: 'Esc', X: 'Del', Y: 'O', 'LB RB': 'Q E' }
  const list = $derived((sets[kind] ?? BASE[kind] ?? BASE.pick).map(([k, l]) => [k, k === 'Y' && kind === 'card' ? (wished ? 'Remove from wishlist' : 'Add to wishlist') : l] as [Key, string]))
  onMount(() => {
    const on = (t: EventTarget | null) => {
      const el = (t as HTMLElement | null)?.closest?.('[data-f]') as HTMLElement | null
      if (!el) return
      kind = el.closest<HTMLElement>('[data-hint]')?.dataset.hint ?? 'pick'
      wished = el.dataset.wished === 'true'
    }
    const f = (e: Event) => on(e.target), g = (e: Event) => on((e as CustomEvent).detail)
    document.addEventListener('focusin', f); window.addEventListener('obs-focus', g)
    on(document.activeElement)
    return () => { document.removeEventListener('focusin', f); window.removeEventListener('obs-focus', g) }
  })
</script>

<div class="hints" style:bottom="{floor}px" aria-hidden="true">
  {#each list as [k, l]}
    <span class="h"><i class="g" class:wide={k === 'LB RB' || app.input === 'kbd'}>{app.input === 'kbd' ? KBD[k] : k}</i><span>{l}</span></span>
  {/each}
</div>

<style>
  .hints { position: absolute; left: 96px; z-index: 6; display: flex; gap: 34px; align-items: center; pointer-events: none; font-size: 1rem; font-weight: 600; color: var(--dim); }
  .h { display: inline-flex; align-items: center; gap: 12px; }
  .g { font-style: normal; font-size: 0.8125rem; font-weight: 750; min-width: 30px; height: 30px; padding: 0 9px; border-radius: 15px; display: inline-grid; place-items: center; color: var(--ink); border: 1.5px solid rgba(255, 255, 255, 0.4); background: rgba(255, 255, 255, 0.07); letter-spacing: 0.04em; }
  .g.wide { border-radius: 10px; }
</style>
