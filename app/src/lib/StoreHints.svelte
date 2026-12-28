<script module lang="ts">
  // a page and the dialog over it each have a line at the same spot: only the newest one is drawn
  const lines = $state<number[]>([])
  let next = 0
</script>

<script lang="ts">
  // The line at the bottom of a Store page: what each button does for the item that has focus.
  // An element says which set it wants with data-hint; data-wished marks a game that is on the wishlist.
  import { onMount } from 'svelte'
  import PadBtn from './PadBtn.svelte'
  import type { Btn } from './hints.svelte'
  type Key = 'A' | 'B' | 'X' | 'Y' | 'LB RB'
  let { sets = {}, floor = 28 }: { sets?: Record<string, [Key, string][]>; floor?: number } = $props()
  const BASE: Record<string, [Key, string][]> = {
    card: [['A', 'Open'], ['Y', 'Wishlist'], ['B', 'Back']],
    pick: [['A', 'Choose'], ['B', 'Back']],
    tabs: [['A', 'Select'], ['LB RB', 'Switch tab'], ['B', 'Back']],
  }
  let kind = $state('card')
  let wished = $state(false)
  const list = $derived((sets[kind] ?? BASE[kind] ?? BASE.pick).map(([k, l]) => [k, k === 'Y' && kind === 'card' ? (wished ? 'Remove from wishlist' : 'Add to wishlist') : l] as [Key, string]))
  const me = ++next
  onMount(() => {
    lines.push(me)
    const on = (t: EventTarget | null) => {
      const el = (t as HTMLElement | null)?.closest?.('[data-f]') as HTMLElement | null
      if (!el) return
      kind = el.closest<HTMLElement>('[data-hint]')?.dataset.hint ?? 'pick'
      wished = el.dataset.wished === 'true'
    }
    const f = (e: Event) => on(e.target), g = (e: Event) => on((e as CustomEvent).detail)
    document.addEventListener('focusin', f); window.addEventListener('obs-focus', g)
    on(document.activeElement)
    return () => { document.removeEventListener('focusin', f); window.removeEventListener('obs-focus', g); lines.splice(lines.indexOf(me), 1) }
  })
</script>

<div class="hints" style:bottom="{floor}px" style:visibility={lines[lines.length - 1] === me ? null : 'hidden'} aria-hidden="true">
  {#each list as [k, l]}
    <span class="h"><span class="keys">{#each k.toLowerCase().split(' ') as one}<PadBtn k={one as Btn} size={30} />{/each}</span><span>{l}</span></span>
  {/each}
</div>

<style>
  .hints { position: absolute; left: 96px; z-index: 6; display: flex; gap: 34px; align-items: center; pointer-events: none; font-size: 1rem; font-weight: 600; color: var(--dim); }
  .h { display: inline-flex; align-items: center; gap: 12px; }
  .keys { display: inline-flex; gap: 6px; }
</style>
