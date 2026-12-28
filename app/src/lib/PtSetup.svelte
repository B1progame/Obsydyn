<script lang="ts">
  // The question before protontricks is set up (Steam games need it for Windows components), and its progress.
  // It comes from Flathub as a Flatpak for this user only: no administrator rights, nothing else on the system changes.
  import Icon from './Icon.svelte'
  import ProgressBar from './ProgressBar.svelte'
  import { tr } from './lang.svelte'
  import { api } from './api'
  import { toast } from './state.svelte'
  import { backHandlers, focusFirst } from './nav'
  import { tk, closePtSetup } from './tricksui.svelte'

  const job = $derived(tk.job)
  const busy = $derived(job.active && job.what === 'install')
  const failed = $derived(!job.active && job.what === 'install' && !!job.error)
  const done = $derived(!job.active && job.what === 'install' && job.ok)
  let started = $state(false)
  async function go() { started = true; try { await api.tricksPtInstall() } catch (e) { started = false; toast(String(e), 6000) } }
  $effect(() => { setTimeout(() => focusFirst(), 60) })
  $effect(() => { backHandlers.ptsetup = () => { if (!busy) closePtSetup() }; return () => { delete backHandlers.ptsetup } })
</script>

<div class="pt lg-scrim">
  <div class="panel lg" data-ov role="dialog" aria-modal="true" aria-label={tr('Set up protontricks?')}>
    <header><span class="lg-orb"><Icon name="download" size={28} /></span>
      <div><div class="lg-title">{done ? tr('protontricks is ready') : tr('Set up protontricks?')}</div>
        <div class="lg-sub">{tr('Steam keeps each game in its own Windows folder. protontricks adds Windows components there.')}</div></div></header>
    {#if busy}
      <div class="wait"><ProgressBar value={null} label={tr('Setting up protontricks')} detail={job.line || tr('Asking Flathub. This can take a few minutes.')} /></div>
      <div class="acts"><button class="lg-pill sm" data-f data-default onclick={() => api.tricksCancel()}>{tr('Cancel')}</button></div>
    {:else if done}
      <div class="res lg-inset"><div class="rw">{tr('You can now add Windows components to Steam games from their game page.')}</div></div>
      <div class="acts"><button class="lg-pill pri" data-f data-default onclick={closePtSetup}><Icon name="check" size={26} />{tr('Done')}</button></div>
    {:else}
      <div class="res lg-inset">
        <div class="rw">{tr('From Flathub, the Flatpak store, for your user only: no administrator rights, and nothing else on the system changes. About 20 MB, and more if Flatpak needs its runtime too.')}</div>
        {#if failed}<div class="rw bad">{tr(job.error)}</div>{/if}
      </div>
      <div class="acts">
        <button class="lg-pill pri" data-f data-default disabled={started && busy} onclick={go}><Icon name="download" size={26} />{failed ? tr('Try again') : tr('Set up')}</button>
        <span class="sp"></span>
        <button class="lg-pill sm" data-f onclick={closePtSetup}>{tr('Not now')}</button>
      </div>
    {/if}
  </div>
</div>

<style>
  .pt { z-index: 82; }
  .panel { width: 1000px; max-width: calc(1920px - 64px); box-sizing: border-box; padding: 40px 44px; display: flex; flex-direction: column; gap: 18px; }
  header { display: flex; align-items: center; gap: 22px; }
  .wait { padding: 36px 8px 18px; }
  .res { padding: 24px 28px; border-radius: 28px; display: flex; flex-direction: column; gap: 10px; }
  .rw { font-size: 1.125rem; color: var(--dim); }
  .bad { color: var(--ink); }
  .acts { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
  .sp { flex: 1; }
  /* shared panel rhythm: a quiet header rule, one clear primary, calmer secondary */
  header { padding-bottom: 22px; border-bottom: 1px solid rgba(255, 255, 255, 0.09); margin-bottom: 2px; }
  header :global(.lg-orb) { --s: 84px; flex: none; }
  .acts { padding-top: 22px; margin-top: 4px; border-top: 1px solid rgba(255, 255, 255, 0.09); }
  .acts :global(.lg-pill.pri) { height: 64px; padding: 0 34px; font-size: 1.1875rem; }
  .acts :global(.lg-pill.sm:not(.pri)) { height: 54px; padding: 0 24px; font-size: 1.0625rem; }
</style>
