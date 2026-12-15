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
  .pp { position: absolute; inset: 0; z-index: 96; background: rgba(4, 5, 9, 0.88); backdrop-filter: blur(40px); display: flex; align-items: center; justify-content: center; }
</style>
