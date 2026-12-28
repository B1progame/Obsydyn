<script lang="ts">
  // "Off for tonight", within reach; and with full, the separate switches for the PC's own volume and brightness.
  import Row from './Row.svelte'
  import { pv, pbool, setP } from './state.svelte'
  import { nightHours, skippedTonight, skipTonight } from './night.svelte'
  import { api } from './api'
  let { full = false }: { full?: boolean } = $props()
  let bright = $state<number | null>(null)
  $effect(() => { if (full) api.nightPcInfo().then(i => (bright = i.brightness)).catch(() => {}) })
  const num = (k: string, d: string) => parseFloat(pv(k, d))
</script>

{#if pbool('night') && nightHours()}
  <Row label="Night mode off for tonight" desc="It comes back tomorrow evening." kind="toggle" on={skippedTonight()} onchange={v => skipTonight(!!v)} />
{/if}
{#if full && pbool('night')}
  <Row label="Also turn the PC volume down" desc="Sets the volume of this PC lower at night and puts it back in the morning." kind="toggle" on={pbool('night_pcvol')} onchange={v => setP('night_pcvol', String(!!v))} />
  {#if pbool('night_pcvol')}<Row label="PC volume at night" kind="slider" pct={num('night_pcvol_to', '0.25')} onchange={v => setP('night_pcvol_to', String(v))} />{/if}
  {#if bright !== null}
    <Row label="Also dim the screen" desc="Sets the brightness of the screen lower at night and puts it back in the morning." kind="toggle" on={pbool('night_pcbright')} onchange={v => setP('night_pcbright', String(!!v))} />
    {#if pbool('night_pcbright')}<Row label="Screen brightness at night" kind="slider" pct={num('night_pcbright_to', '0.4')} onchange={v => setP('night_pcbright_to', String(v))} />{/if}
  {/if}
{/if}
