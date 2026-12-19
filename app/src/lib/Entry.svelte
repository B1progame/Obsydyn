<script lang="ts">
  import TextCaret from './TextCaret.svelte'
  // Typing one value: a physical keyboard types straight in, a controller uses the on-screen keys.
  import Keys from './Keys.svelte'
  import { focusFirst } from './nav'
  let { title, value, hint = '', path = false, onsave }: { title: string; value: string; hint?: string; path?: boolean; onsave: (v: string) => void } = $props()
  import PathPick from './PathPick.svelte'
  let v = $state('')
  $effect.pre(() => { v = value })
  $effect(() => { setTimeout(() => focusFirst(), 60) })
</script>

<div class="en" data-ov>
  <div class="panel glass">
    <div class="h2">{title}</div>
    {#if hint}<div class="lead">{hint}</div>{/if}
    <div class="field"><TextCaret value={v} /></div>
    {#if path}<PathPick {title} onpick={p => { v = p; onsave(p) }} />{/if}
    <Keys bind:value={v} onenter={() => onsave(v)} max={400} />
  </div>
</div>

<style>
  .en { position: absolute; inset: 0; z-index: 70; background: var(--lg-dim-bg); backdrop-filter: var(--lg-sheet-blur); display: grid; place-items: center; }
  .panel { width: 1180px; border-radius: 44px; padding: 40px 44px; display: flex; flex-direction: column; gap: 20px; }
  .field { min-height: 76px; border-radius: 38px; background: rgba(255, 255, 255, 0.08); display: flex; align-items: center; padding: 14px 30px; font-size: 1.375rem; word-break: break-all; }
</style>
