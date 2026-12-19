<script lang="ts">
  import Pin from './Pin.svelte'
  import { pinAsk, lockText } from './parent.svelte'
  import { backHandlers } from './nav'
  let cmp: ReturnType<typeof Pin> | undefined = $state()
  async function submit(code: string) {
    const r = await pinAsk.check!(code)
    if (r.ok) { pinAsk.done?.(code); return }
    pinAsk.note = lockText(r) || ''
    cmp?.wrong()
  }
  $effect(() => { backHandlers.parentpin = () => pinAsk.done?.(null); return () => { delete backHandlers.parentpin } })
</script>

<div class="pp" data-ov role="dialog" aria-modal="true" aria-label={pinAsk.title}>
  <Pin bind:this={cmp} title={pinAsk.title} note={pinAsk.note} onsubmit={submit} oncancel={() => pinAsk.done?.(null)} />
</div>

<style>
  .pp { position: absolute; inset: 0; z-index: 96; background: var(--lg-sheet-bg); backdrop-filter: var(--lg-sheet-blur); display: flex; align-items: center; justify-content: center; animation: in 0.35s var(--ease); }
  @keyframes in { from { opacity: 0; } }
</style>
