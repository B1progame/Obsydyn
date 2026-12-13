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

<div class="at" data-ov>
  <div class="panel glass">
    <div class="h2">{title}</div>
    {#if desc}<div class="lead">{desc}</div>{/if}
    <div class="field"><TextCaret value={shown} {placeholder} /></div>
    <Keys bind:value onenter={save} max={120} />
    <div class="row">
      {#if v0}<button class="btn" data-f onclick={() => { onsave(''); onclose() }}>Remove</button>{/if}
      {#if peek}<button class="btn" data-f onclick={() => (reveal = !reveal)}>{reveal ? 'Hide' : 'Show'}</button>{/if}
      <span class="sp"></span>
      <button class="btn" data-f onclick={onclose}>Cancel</button>
      <button class="btn primary" data-f onclick={save}>{saveLabel}</button>
    </div>
  </div>
</div>

<style>
  .at { position: absolute; inset: 0; z-index: 80; background: rgba(4, 5, 9, 0.72); backdrop-filter: blur(24px); display: grid; place-items: center; }
  .panel { width: 1180px; border-radius: 44px; padding: 40px 44px; display: flex; flex-direction: column; gap: 18px; }
  .lead { margin: 0; }
  .field { min-height: 76px; border-radius: 38px; background: rgba(255, 255, 255, 0.08); display: flex; align-items: center; padding: 14px 30px; font-size: 1.375rem; word-break: break-all; }
  .row { display: flex; align-items: center; gap: 12px; }
  .sp { flex: 1; }
</style>
