<script lang="ts">
  // Settings, Updates: going back to the previous version, and the developer channels (Nightly).
  import Row from './Row.svelte'
  import { app, gbool, gs, setG, toast, checkUpdates } from './state.svelte'
  import { tr, tf } from './lang.svelte'
  import { api, type Rollback } from './api'

  let rb = $state<Rollback | null | undefined>(undefined)
  let armed = $state(false)
  let busy = $state(false)
  $effect(() => { if (app.native) api.updateRollbackInfo().then(v => (rb = v)).catch(() => (rb = null)) })
  const dev = $derived(gbool('upd_dev', false))
  async function back() {
    if (!rb) return
    if (!armed) { armed = true; toast(tf('Press again to go back{0}. Obsydyn closes and reopens.', rb.version ? ' to ' + rb.version : ''), 4000); setTimeout(() => (armed = false), 4000); return }
    busy = true
    try { await api.updateRollback(rb) } catch (e) { busy = false; armed = false; toast(String(e)) }
  }
</script>

{#if app.native && rb}
  <Row label="Go back to the previous version" desc={(rb.version ? tf('Version {0}. ', rb.version) : '') + (rb.source === 'kept' ? tr('The installer from before is kept on this PC. Your games, profiles and settings stay.') : tr('Downloaded from the project\'s releases. Your games, profiles and settings stay.'))} kind="button" danger={armed} value={busy ? 'Working…' : armed ? 'Confirm' : 'Go back'} disabled={busy} onclick={back} />
{/if}
<Row label="Show developer channels" desc="For people who test unfinished builds." kind="toggle" on={dev} onchange={v => { setG('upd_dev', String(!!v)); if (!v && gs('upd_channel') === 'nightly') setG('upd_channel', '') }} />
{#if dev}
  <Row label="Nightly builds" desc="Built every night from the newest work. Can break. The project does not publish them yet, so nothing new is found until it does. Release tags look like v0.3.0-nightly.20261214." kind="toggle" on={gs('upd_channel', '') === 'nightly'} onchange={v => { setG('upd_channel', v ? 'nightly' : ''); app.updRel = null; checkUpdates(true) }} />
{/if}
