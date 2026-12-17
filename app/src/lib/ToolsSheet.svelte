<script lang="ts">
  // The question before a download (and its progress): "Download umu-launcher?" when a Windows game needs it,
  // or the list behind "Set up everything". Same sheet as the other panels; Escape or B says no.
  import Icon from './Icon.svelte'
  import ProgressBar from './ProgressBar.svelte'
  import { tr, tf } from './lang.svelte'
  import { api } from './api'
  import { backHandlers } from './nav'
  import { tl, TEXT, bytes, startTools, closeSheet, jobLine } from './toolsui.svelte'

  const s = $derived(tl.sheet)
  const busy = $derived(tl.job.active)
  const items = $derived(s?.items ?? [])
  const total = $derived(items.reduce((n, i) => n + i.size, 0))
  const names = $derived((s?.ids ?? []).map(i => TEXT[i]?.name ?? i).join(', '))
  const ask = $derived(s?.mode === 'ask')
  function no() { if (busy) api.toolsCancel(); closeSheet(true) }
  $effect(() => { backHandlers.tools = no; return () => { delete backHandlers.tools } })
</script>

<div class="ts lg-scrim">
  <div class="panel lg" data-ov role="dialog" aria-modal="true" aria-label={names}>
    <header><span class="lg-orb"><Icon name="download" size={28} /></span>
      <div><div class="lg-title">{ask ? tf('Download {0}?', names) : (s?.ids.length ?? 0) > 1 ? tr('Set up everything?') : tf('Download {0}?', names)}</div>
        <div class="lg-sub">{ask ? tr('This Windows game needs it. After the download the game starts by itself.') : tr('Nothing is downloaded before you say yes.')}</div></div></header>

    {#if busy}
      <div class="wait"><ProgressBar value={tl.job.phase === 'verify' || tl.job.phase === 'place' ? null : tl.job.fraction} label={jobLine(tl.job)} detail={tl.job.left.length ? tf('{0} more waiting', String(tl.job.left.length)) : ''} /></div>
      <div class="acts"><button class="lg-pill sm" data-f data-default onclick={() => api.toolsCancel()}>{tr('Cancel')}</button></div>
    {:else}
      <div class="res lg-inset">
        {#if s?.fail}<div class="rw">{tr(s.fail)}</div>
        {:else if !s?.items}<div class="rw">{tr('Asking GitHub for the newest version…')}</div>
        {:else}
          {#each items as i (i.id)}<div class="it"><span class="n">{TEXT[i.id]?.name ?? i.id}</span><span class="v">{i.version}</span><span class="z">{bytes(i.size)}</span></div>{/each}
          {#if items.length > 1}<div class="it tot"><span class="n">{tr('Total')}</span><span class="v"></span><span class="z">{bytes(total)}</span></div>{/if}
        {/if}
        <div class="rw">{tr('From github.com over https, checked against the checksum the project publishes. Saved in your own folder, with no administrator rights. Nothing on the system changes.')}</div>
      </div>
      <div class="acts">
        <button class="lg-pill pri" data-f data-default disabled={!items.length} onclick={() => startTools(s?.ids ?? [])}><Icon name="download" size={26} />{ask ? tr('Download and play') : tr('Download')}</button>
        <span class="sp"></span>
        <button class="lg-pill sm" data-f onclick={no}>{ask ? tr('Not now') : tr('Cancel')}</button>
      </div>
    {/if}
  </div>
</div>

<style>
  .ts { z-index: 80; }
  .panel { width: 1000px; padding: 40px 44px; display: flex; flex-direction: column; gap: 18px; }
  header { display: flex; align-items: center; gap: 22px; }
  .wait { padding: 36px 8px 18px; }
  .res { padding: 24px 28px; border-radius: 28px; display: flex; flex-direction: column; gap: 12px; }
  .it { display: flex; align-items: baseline; gap: 18px; font-size: 1.25rem; }
  .it .n { font-weight: 700; min-width: 230px; }
  .it .v { color: var(--dim); flex: 1; }
  .it .z { font-variant-numeric: tabular-nums; }
  .tot { border-top: 1px solid rgba(255, 255, 255, 0.12); padding-top: 12px; }
  .rw { font-size: 1rem; color: var(--faint); }
  .acts { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
  .sp { flex: 1; }
</style>
