<script lang="ts">
  import Art from './Art.svelte'
  import Icon from './Icon.svelte'
  import { app, closeOv } from './state.svelte'
  import { backHandlers } from './nav'
  import { t } from './i18n'
  import { tr } from './lang.svelte'
  import { api } from './api'
  import { steamSw, steamSwitchReset, watchSteamSwitch } from './steamacc.svelte'
  const g = $derived(app.launching)
  const steps = ['Checking the game', 'Putting your saves in place', 'Starting']
  let i = $state(0)
  $effect(() => { const a = setInterval(() => (i = Math.min(2, i + 1)), 500); return () => clearInterval(a) })
  function cancel() { app.launching = null; steamSwitchReset(); closeOv('launch') }
  $effect(() => { let off = () => {}; watchSteamSwitch().then(f => (off = f)); return () => off() })
  $effect(() => { backHandlers.launch = cancel; return () => { delete backHandlers.launch } })
</script>

{#if g}
<div class="launch" data-ov>
  <Art {g} pos="60% 40%" />
  <div class="shade"></div>
  <div class="mid">
    {#if steamSw.ask}
      <div class="eyebrow">{tr('Steam account')}</div>
      <h1 class="h1">{tr('Sign in to Steam as')} {steamSw.ask}</h1>
      <div class="step note">{tr('Steam does not remember this account on this PC yet. Open Steam, sign in with "Remember me" ticked, close Steam, then start the game again.')}</div>
      <div class="acts">
        <button class="lg-pill lg-float pri" data-f data-default onclick={() => api.steamOpen().catch(() => {})}>{tr('Open Steam')}</button>
        <button class="lg-pill lg-float" data-f onclick={cancel}><Icon name="x" size={22} />{t('cancel')}</button>
      </div>
    {:else if steamSw.name}
      <div class="eyebrow">{t('launching')}</div>
      <h1 class="h1">{g.title}</h1>
      <div class="step">{tr('Switching Steam to')} {steamSw.name}…</div>
      <div class="step sub">{tr(steamSw.step)}</div>
      <div class="bar"><i class="fill" style:width="{Math.max(4, steamSw.pct)}%"></i></div>
      <button class="lg-pill lg-float" data-f data-default onclick={cancel}><Icon name="x" size={22} />{t('cancel')}</button>
    {:else}
    <div class="eyebrow">{t('launching')}</div>
    <h1 class="h1">{g.title}</h1>
    <div class="step">{steps[i]}…</div>
    <div class="bar"><i></i></div>
    <button class="lg-pill lg-float" data-f data-default onclick={cancel}><Icon name="x" size={22} />{t('cancel')}</button>
    {/if}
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
  .bar { width: 520px; height: 8px; border-radius: 4px; background: rgba(255, 255, 255, 0.14); box-shadow: inset 0 1px 2px rgba(0, 0, 0, 0.35), 0 1px 0 rgba(255, 255, 255, 0.12); overflow: hidden; }
  .bar i { display: block; height: 100%; width: 40%; border-radius: 4px; background: linear-gradient(90deg, var(--ac), var(--ac2)); animation: slide 1.4s infinite var(--ease); }
  @keyframes slide { from { transform: translateX(-120%); } to { transform: translateX(320%); } }
  .lg-pill { margin-top: 20px; }
  .note { max-width: 760px; text-align: center; line-height: 1.5; }
  .sub { font-size: 1.05rem; margin-top: -10px; }
  .acts { display: flex; gap: 14px; }
  .bar i.fill { animation: none; transition: width 0.5s var(--ease); }
</style>
