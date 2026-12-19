<script lang="ts">
  // The child types a time code from a parent with the controller (the same number pad as the PIN).
  import Pin from './Pin.svelte'
  import { closeOv } from './state.svelte'
  import { ktUse } from './kidstate.svelte'
  import { lockText } from './parent.svelte'
  import { backHandlers, focusFirst } from './nav'
  import { tr, tf } from './lang.svelte'
  import { DIGITS } from './kidcode'
  import { onMount } from 'svelte'
  let cmp: ReturnType<typeof Pin> | undefined = $state()
  let note = $state('')
  onMount(() => { setTimeout(() => focusFirst('.pin [data-default]'), 80) })
  const close = () => closeOv('kidcode')
  async function submit(code: string) {
    const r = await ktUse(code)
    if (r.ok) { close(); return }
    note = lockText({ ok: false, locked: r.locked, left: r.left }) || tf('That code does not work. {0} tries left.', r.left)
    cmp?.wrong()
  }
  $effect(() => { backHandlers.kidcode = close; return () => { delete backHandlers.kidcode } })
</script>

<div class="kc lg-scrim" role="dialog" aria-modal="true" aria-label={tr('Time code')}>
  <div class="card lg" data-ov>
    <Pin bind:this={cmp} title={tr('Enter your time code')} {note} length={DIGITS} onsubmit={submit} oncancel={close} />
  </div>
</div>

<style>
  .kc { z-index: 95; }
  .card { padding: 48px 64px 52px; }
</style>
