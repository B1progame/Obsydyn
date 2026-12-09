<script lang="ts">
  import { app } from './state.svelte'
  import Icon from './Icon.svelte'
</script>

<div class="toasts">
  {#each app.toasts as t (t.id)}
    <div class="toast glass" class:ach={t.kind === 'ach'}>{#if t.kind === 'ach'}<span class="ic"><Icon name="trophy" size={30} /></span>{:else if t.kind === 'cap'}<span class="ic"><Icon name="eye" size={28} /></span>{/if}<span>{t.text}</span></div>
  {/each}
</div>

<style>
  .toasts { position: absolute; top: 140px; right: 64px; display: flex; flex-direction: column; gap: 12px; align-items: flex-end; z-index: 90; pointer-events: none; }
  .toast { display: flex; align-items: center; gap: 16px; padding: 18px 28px; border-radius: 22px; font-size: 1.1875rem; font-weight: 550; max-width: 620px; animation: in 0.5s var(--spring); }
  .ic { width: 52px; height: 52px; border-radius: 16px; display: grid; place-items: center; background: color-mix(in srgb, var(--ac) 35%, transparent); flex: none; }
  .ach .ic { background: linear-gradient(140deg, #ffd88a, #f59e0b); color: #2a1a00; }
  .ach { padding-right: 36px; }
  @keyframes in { from { opacity: 0; transform: translateY(-16px) scale(0.96); } }
</style>
