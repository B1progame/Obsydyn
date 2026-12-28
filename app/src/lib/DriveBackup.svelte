<script lang="ts">
  // The chosen backup drive: asks once whether to back up when it is plugged in, then does as told.
  import Sheet from './Sheet.svelte'
  import Icon from './Icon.svelte'
  import { api } from './api'
  import { app, gs, setG, toast, openOv, closeOv, hasOv } from './state.svelte'
  import { backHandlers, focusFirst } from './nav'
  import { tr, tf, raw } from './lang.svelte'
  import { backupWhy, EJECT } from './backupText'

  let there = false
  let name = $state('')
  async function run() {
    try { await api.backupNow(true); toast(tr('Backup made and checked') + '. ' + tr(EJECT), 9000) }
    catch (e) { if (String(e) !== 'busy') toast(backupWhy(e), 7000) }
  }
  async function look() {
    if (!app.ready || app.intro || app.running.length) return
    const p = await api.backupPlug().catch(() => null)
    if (!p?.present) { there = false; if (hasOv('drivebackup')) closeOv('drivebackup'); return }
    if (there) return
    // wait until nothing else is open, then ask or back up
    if (app.ov.length) return
    there = true
    name = p.name
    const auto = p.auto || gs('backup_plug')
    if (auto === 'on') { if (Date.now() / 1000 - p.last > 3600) await run() }
    else if (auto !== 'off') openOv('drivebackup')
  }
  $effect(() => { const first = setTimeout(look, 4000), t = setInterval(look, 20000); return () => { clearTimeout(first); clearInterval(t) } })
  const later = () => closeOv('drivebackup')
  $effect(() => { if (!hasOv('drivebackup')) return; backHandlers.drivebackup = later; setTimeout(() => focusFirst(), 90); return () => { delete backHandlers.drivebackup } })
  async function choose(v: 'on' | 'off') { later(); await setG('backup_plug', v); if (v === 'on') await run() }
</script>

{#if hasOv('drivebackup')}
  <Sheet eyebrow={tr('Backup drive plugged in')} title={name || tr('Backup drive')} sub={tr('Back up saves and settings now, and by itself from now on?')} foot={tr('No passwords or sign-ins are copied. You can change this in Settings.')}>
    {#snippet mark()}<Icon name="drive" size={54} />{/snippet}
    {#snippet actions()}
      <button class="lg-pill pri" data-f data-default onclick={() => choose('on')}>{tr('Yes, every time')}</button>
      <button class="lg-pill" data-f onclick={() => { later(); run() }}>{tr('Only this time')}</button>
      <button class="lg-pill quiet" data-f onclick={() => choose('off')}>{tr('Never ask')}</button>
    {/snippet}
  </Sheet>
{/if}
