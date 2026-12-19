<script lang="ts">
  // The console is locked (a time code ran out, or a parent locked it): games are refused by the core until a
  // time code is typed here, or a parent opens the lock with the parent PIN.
  import Icon from './Icon.svelte'
  import Sheet from './Sheet.svelte'
  import { openOv, toast } from './state.svelte'
  import { api } from './api'
  import { askParent, lockText } from './parent.svelte'
  import { ktRefresh } from './kidstate.svelte'
  import { backHandlers, focusFirst } from './nav'
  import { tr } from './lang.svelte'
  import { onMount } from 'svelte'

  onMount(() => { setTimeout(() => focusFirst('[data-default]'), 80) })
  // the lock has no way out with Back: only a code or the PIN
  $effect(() => { backHandlers.kidlock = () => {}; return () => { delete backHandlers.kidlock } })
  async function unlock() {
    const pin = await askParent(tr('Parent PIN'))
    if (pin === null) return
    const r = await api.ktUnlock(pin || undefined)
    if (!r.ok) { toast(lockText({ ok: false, locked: r.locked, left: r.left }) || r.error || tr('Wrong PIN')); return }
    await ktRefresh()
  }
</script>

<Sheet tone="warn" eyebrow={tr('Family')} title={tr('Play time is over')} sub={tr('Games stay closed until a parent allows more time. Type a time code from a parent, or ask a parent to unlock.')} z={90}>
  {#snippet mark()}<Icon name="lock" size={54} />{/snippet}
  {#snippet actions()}
    <button class="lg-pill" data-f data-default onclick={() => openOv('kidcode')}>{tr('Enter a time code')}</button>
    <button class="lg-pill" data-f onclick={unlock}>{tr('Parent unlock')}</button>
  {/snippet}
</Sheet>
