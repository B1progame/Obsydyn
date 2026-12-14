<script lang="ts">
  // One line of text to type: an account name, a key. Typed with a keyboard or the on-screen keys.
  import TextCaret from './TextCaret.svelte'
  import Keys from './Keys.svelte'
  import { backHandlers, focusFirst } from './nav'
  let { title, desc = '', value: v0 = '', placeholder = '', secret = false, raw = false, peek = false, saveLabel = 'Save', onsave, onclose }: { title: string; desc?: string; value?: string; placeholder?: string; secret?: boolean; raw?: boolean; peek?: boolean; saveLabel?: string; onsave: (v: string) => void; onclose: () => void } = $props()
  let value = $state('')
  $effect.pre(() => { value = v0 })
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
    <div class="field lg-field"><TextCaret value={shown} {placeholder} /></div>
    <Keys bind:value onenter={save} max={120} />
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
</style>
