<script lang="ts">
  // One line of text to type: an account name, a key. Typed with a keyboard or the on-screen keys.
  import TextCaret from './TextCaret.svelte'
  import Keys from './Keys.svelte'
  import { backHandlers, focusFirst } from './nav'
  let { title, desc = '', value: v0 = '', placeholder = '', secret = false, qr = '', raw = false, peek = false, saveLabel = 'Save', onsave, onclose }: { title: string; desc?: string; value?: string; placeholder?: string; secret?: boolean; qr?: string; raw?: boolean; peek?: boolean; saveLabel?: string; onsave: (v: string) => void; onclose: () => void } = $props()
  let value = $state('')
  $effect.pre(() => { value = v0 })
  // the question was asked from a button: the focus goes back there when it is answered or left
  const from = document.activeElement as HTMLElement | null
  $effect(() => () => { setTimeout(() => { if (from?.isConnected && (!document.activeElement || document.activeElement === document.body)) from.focus() }, 30) })
  $effect(() => { backHandlers.asktext = onclose; setTimeout(() => focusFirst(), 60); return () => { delete backHandlers.asktext } })
  // raw: spaces are kept as typed (a Wi-Fi password). peek: a button shows what was typed.
  let reveal = $state(false)
  const shown = $derived(secret && !reveal && value ? '•'.repeat(Math.min(value.length, 40)) : value)
  function save() { onsave(raw ? value : value.trim()); onclose() }
</script>

<div class="at lg-scrim">
  <div class="panel lg" data-ov>
    <div class="lg-title">{title}</div>
    {#if desc}<div class="lg-sub">{desc}</div>{/if}
    {#if qr}<div class="qr">{@html qr}</div>{/if}
    <div class="field lg-field"><TextCaret value={shown} {placeholder} /></div>
    <Keys bind:value onenter={save} max={120} label={title} phone={!secret} />
    <div class="row">
      {#if v0}<button class="lg-pill" data-f onclick={() => { onsave(''); onclose() }}>Remove</button>{/if}
      {#if peek}<button class="lg-pill" data-f onclick={() => (reveal = !reveal)}>{reveal ? 'Hide' : 'Show'}</button>{/if}
      <span class="sp"></span>
      <button class="lg-pill" data-f onclick={onclose}>Cancel</button>
      <button class="lg-pill pri" data-f onclick={save}>{saveLabel}</button>
    </div>
  </div>
</div>

<style>
  .at { z-index: 80; }
  .panel { width: 1180px; padding: 40px 44px; display: flex; flex-direction: column; gap: 18px; }
  .field { min-height: 76px; padding-top: 14px; padding-bottom: 14px; }
  .row { display: flex; align-items: center; gap: 12px; }
  .sp { flex: 1; }
  .qr { width: 220px; height: 220px; align-self: center; border-radius: 16px; overflow: hidden; }
  .qr :global(svg) { width: 100%; height: 100%; }
</style>
