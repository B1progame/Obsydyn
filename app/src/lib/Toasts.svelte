<script lang="ts">
  import { app } from './state.svelte'
  import Icon from './Icon.svelte'
</script>

<div class="toasts" class:up={app.ov.includes('control')}>
  {#each app.toasts as t (t.id)}
    <div class="toast glass" class:ach={t.kind === 'ach'}>{#if t.kind === 'ach'}<span class="ic"><Icon name="trophy" size={30} /></span>{:else if t.kind === 'cap'}<span class="ic"><Icon name="camera" size={24} /></span>{/if}<span>{t.text}</span></div>
  {/each}
</div>

<style>
  .toasts { position: absolute; left: 0; right: 0; bottom: 44px; display: flex; flex-direction: column-reverse; gap: 10px; align-items: center; z-index: 90; pointer-events: none; }
  .toast { display: flex; align-items: center; gap: 14px; padding: 14px 26px; border-radius: 40px; font-size: 1.125rem; font-weight: 600; max-width: 900px; animation: in 0.5s var(--spring); background: rgba(20, 24, 40, 0.78) !important; backdrop-filter: blur(36px) saturate(1.6); box-shadow: 0 18px 50px rgba(0, 0, 0, 0.5), inset 0 1px 0 rgba(255, 255, 255, 0.18); }
  .ic { width: 40px; height: 40px; border-radius: 50%; display: grid; place-items: center; background: color-mix(in srgb, var(--ac) 35%, transparent); flex: none; }
  .ach .ic { background: linear-gradient(140deg, #ffd88a, #f59e0b); color: #2a1a00; }
  .ach { padding-right: 36px; }
  @keyframes in { from { opacity: 0; transform: translateY(20px) scale(0.96); } }
  .toasts.up { bottom: 330px; }
</style>
