<script lang="ts">
  import Art from './Art.svelte'
  import Icon from './Icon.svelte'
  import { app, closeOv } from './state.svelte'
  import { backHandlers } from './nav'
  import { t } from './i18n'
  const g = $derived(app.launching)
  const steps = ['Checking the game', 'Putting your saves in place', 'Starting']
  let i = $state(0)
  $effect(() => { const a = setInterval(() => (i = Math.min(2, i + 1)), 500); return () => clearInterval(a) })
  function cancel() { app.launching = null; closeOv('launch') }
  $effect(() => { backHandlers.launch = cancel; return () => { delete backHandlers.launch } })
</script>

{#if g}
<div class="launch" data-ov>
  <Art {g} pos="60% 40%" />
  <div class="shade"></div>
  <div class="mid">
    <div class="eyebrow">{t('launching')}</div>
    <h1 class="h1">{g.title}</h1>
    <div class="step">{steps[i]}…</div>
    <div class="bar"><i></i></div>
    <button class="btn" data-f data-default onclick={cancel}><Icon name="x" size={22} />{t('cancel')}</button>
  </div>
</div>
{/if}

<style>
  .launch { position: absolute; inset: 0; z-index: 60; animation: in 0.4s var(--ease); }
  @keyframes in { from { opacity: 0; } }
  .shade { position: absolute; inset: 0; background: radial-gradient(80% 80% at 50% 50%, rgba(4, 5, 9, 0.55), rgba(4, 5, 9, 0.9)); }
  .mid { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 22px; }
  .h1 { font-size: 4.4rem; text-align: center; }
  .step { font-size: 1.4rem; color: var(--dim); font-weight: 550; }
  .bar { width: 520px; height: 6px; border-radius: 3px; background: rgba(255, 255, 255, 0.16); overflow: hidden; }
  .bar i { display: block; height: 100%; width: 40%; border-radius: 3px; background: linear-gradient(90deg, var(--ac), var(--ac2)); animation: slide 1.4s infinite var(--ease); }
  @keyframes slide { from { transform: translateX(-120%); } to { transform: translateX(320%); } }
  .btn { margin-top: 20px; }
</style>
