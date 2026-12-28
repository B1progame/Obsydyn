<script lang="ts">
  // Settings for the couch: sleep offer, waking by controller, and the TV over HDMI-CEC (Linux only,
  // off until switched on, detected first).
  import Row from './Row.svelte'
  import { app, closeOv, openOv, gs, gbool, setG, toast } from './state.svelte'
  import { api, type CecInfo } from './api'
  import { pairs } from './Opt'
  import { tr, raw } from './lang.svelte'
  import { onMount } from 'svelte'

  let cec = $state<CecInfo | null>(null), busy = $state(false)
  onMount(() => { if (app.platform === 'linux') api.cecInfo().then(v => (cec = v)).catch(() => {}) })
  const offList = (): string[] => { try { const v = JSON.parse(gs('cec_off', '[]')); return Array.isArray(v) ? v : [] } catch { return [] } }
  const setTv = (id: string, on: boolean) => setG('cec_off', JSON.stringify(on ? offList().filter(x => x !== id) : [...offList().filter(x => x !== id), id]))
  async function test(on: boolean) {
    if (busy) return
    busy = true
    try { await api.cecTest(on) } catch (e) { toast(tr(String(e).replace(/^Error: /, ''))) }
    busy = false
  }
</script>

<div class="sub">Living room</div>
<Row label="Offer sleep when nothing happens" desc="Asks on the screen first. The PC only sleeps when you say so." kind="cycle" value={gs('idle_sleep', '0')} options={pairs([['0', 'Off'], ['15', '15 minutes'], ['30', '30 minutes'], ['60', '1 hour']])} onchange={v => setG('idle_sleep', String(v))} />
<Row label="Devices that may wake this PC" desc="Controllers, keyboards and mouse. Nothing changes without your press." kind="button" value="Open" onclick={() => { closeOv('settings'); openOv('wakeup') }} />
{#if app.platform !== 'linux'}
  <Row label="TV over HDMI-CEC" desc="Normal PC graphics outputs on Windows have no HDMI-CEC, so Obsydyn cannot switch the TV here." value="Not available" />
{:else if !cec}
  <Row label="TV over HDMI-CEC" value="Looking" />
{:else if !cec.tool}
  <Row label="TV over HDMI-CEC" desc="Needs cec-ctl or cec-client, and neither is installed." value="Not available" />
{:else if !cec.devices.length}
  <Row label="TV over HDMI-CEC" desc="No CEC adapter was found. Most PC graphics outputs have none; a USB CEC adapter adds it." value="Not available" />
{:else}
  <Row label="TV over HDMI-CEC" desc="Switches the TV on and to this PC when Obsydyn starts, and off when it closes." kind="toggle" on={gbool('cec')} onchange={v => setG('cec', String(!!v))} />
  {#if gbool('cec')}
    {#each cec.devices as d (d.id)}
      <Row label={raw(d.name)} desc="Use this TV" kind="toggle" on={!offList().includes(d.id)} onchange={v => setTv(d.id, !!v)} />
    {/each}
  {/if}
  <Row label="Test: switch the TV on" kind="button" value="Start" disabled={busy} onclick={() => test(true)} />
  <Row label="Test: switch the TV off" kind="button" value="Start" disabled={busy} onclick={() => test(false)} />
{/if}

<style>
  .sub { font-size: 0.9375rem; font-weight: 700; letter-spacing: 0.12em; text-transform: uppercase; color: var(--dim); margin: 40px 6px 14px; }
</style>
