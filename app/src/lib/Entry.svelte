<script lang="ts">
  // Typing one value: a physical keyboard types straight in, a controller uses the on-screen keys.
  import Keys from './Keys.svelte'
  import { focusFirst } from './nav'
  let { title, value, hint = '', onsave }: { title: string; value: string; hint?: string; onsave: (v: string) => void } = $props()
  let v = $state('')
  $effect.pre(() => { v = value })
  $effect(() => { setTimeout(() => focusFirst(), 60) })
</script>

<div class="en" data-ov>
  <div class="panel glass">
    <div class="h2">{title}</div>
    {#if hint}<div class="lead">{hint}</div>{/if}
    <div class="field">{v}<i class="caret"></i></div>
    <Keys bind:value={v} onenter={() => onsave(v)} max={400} />
  </div>
</div>

<style>
  .en { position: absolute; inset: 0; z-index: 70; background: rgba(4, 5, 9, 0.72); backdrop-filter: blur(24px); display: grid; place-items: center; }
  .panel { width: 1180px; border-radius: 44px; padding: 40px 44px; display: flex; flex-direction: column; gap: 20px; }
  .field { min-height: 76px; border-radius: 38px; background: rgba(255, 255, 255, 0.08); display: flex; align-items: center; padding: 14px 30px; font-size: 1.375rem; word-break: break-all; }
  .caret { width: 3px; height: 34px; background: var(--ac); margin-left: 4px; animation: bl 1s steps(2) infinite; flex: none; }
  @keyframes bl { 50% { opacity: 0; } }
</style>
