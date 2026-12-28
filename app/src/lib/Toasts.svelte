<script lang="ts">
  import HintText from './HintText.svelte'
  import { app } from './state.svelte'
  import Icon from './Icon.svelte'
  import { st } from './start.svelte'
  // the "Game ended" card sits at the bottom too: messages stack above it, not on it
  const card = $derived(!!st.ended && !app.running.length)
</script>

<div class="toasts" class:over={card} class:up={app.ov.includes('control')} role="status" aria-live="polite" aria-atomic="false">
  {#each app.toasts as t (t.id)}
    <div class="toast lg" class:ach={t.kind === 'ach'}>{#if t.kind === 'ach'}<span class="ic"><Icon name="trophy" size={30} /></span>{:else if t.kind === 'cap'}<span class="ic"><Icon name="camera" size={24} /></span>{/if}<span><HintText text={t.text} /></span></div>
  {/each}
</div>

<style>
  .toasts { position: absolute; left: 0; right: 0; bottom: 44px; display: flex; flex-direction: column-reverse; gap: 10px; align-items: center; z-index: 90; pointer-events: none; }
  .toast { display: flex; align-items: center; gap: 14px; padding: 14px 26px; border-radius: 40px; font-size: 1.125rem; font-weight: 600; max-width: 900px; animation: in 0.5s var(--spring); --lg-shadow: 0 18px 44px -10px rgba(0, 0, 0, 0.55); }
  .ic { position: relative; width: 40px; height: 40px; border-radius: 50%; display: grid; place-items: center; background: radial-gradient(120% 120% at 30% 15%, color-mix(in srgb, var(--ac) 55%, rgba(255, 255, 255, 0.4)), color-mix(in srgb, var(--ac) 30%, transparent)); box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.45); flex: none; }
  .ach .ic { background: linear-gradient(140deg, #ffd88a, #f59e0b); color: #2a1a00; }
  .ach { padding-right: 36px; }
  @keyframes in { from { opacity: 0; transform: translateY(20px) scale(0.96); } }
  .toasts.over { bottom: 158px; }
  .toasts.up { bottom: 484px; }
</style>
