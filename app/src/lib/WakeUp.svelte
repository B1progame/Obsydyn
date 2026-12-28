<script lang="ts">
  // Start the PC from the couch: by the PlayStation controller (Bluetooth wake) and by voice or phone (Wake-on-LAN).
  // A wake option of a device changes only after a press (WakeDevices); nothing else is touched.
  import Icon from './Icon.svelte'
  import Row from './Row.svelte'
  import Keys from './Keys.svelte'
  import TextCaret from './TextCaret.svelte'
  import WakeDevices from './WakeDevices.svelte'
  import { closeOv, toast } from './state.svelte'
  import { api, type WakeInfo } from './api'
  import { backHandlers, focusFirst } from './nav'
  import { tr, tf, raw } from './lang.svelte'
  import { onMount } from 'svelte'

  let w = $state<WakeInfo | null>(null)
  let mode = $state<'info' | 'target'>('info')
  let mac = $state('')
  onMount(async () => { w = await api.wakeInfo().catch(() => null); mac = w?.target ?? ''; setTimeout(() => focusFirst('[data-default]'), 500) })
  const back = () => (mode === 'target' ? go('info') : closeOv('wakeup'))
  $effect(() => { backHandlers.wakeup = back; return () => { delete backHandlers.wakeup } })
  function go(m: typeof mode) { mode = m; setTimeout(() => focusFirst(m === 'target' ? '.keys [data-f], [data-default]' : '[data-default]'), 60) }
  const magic = (m: boolean | null) => (m === true ? tr('On') : m === false ? tr('Off') : tr('Not known'))
  async function saveTarget() {
    const ok = await api.wakeTarget(mac)
    if (!ok) { toast(tr('That is not a PC address. It looks like 3c:7c:3f:12:ab:90.')); return }
    w = await api.wakeInfo(); go('info'); toast(mac.trim() ? tr('PC address saved.') : tr('PC address removed.'))
  }
  async function test() { try { await api.wakeSend(); toast(tr('Wake-up packet sent.')) } catch (e) { toast(String(e)) } }
</script>

<div class="wk lg-scrim" role="dialog" aria-modal="true" aria-label={tr('Voice and wake-up')}>
  <div class="card lg scroll" data-ov>
    <header><span class="mk lg-orb"><Icon name="power" size={44} /></span><div><h1>{tr('Voice and wake-up')}</h1></div></header>
    {#if mode === 'info'}
      <section aria-label={tr('Devices that may wake this PC')}>
        <WakeDevices />
      </section>

      <section aria-label={tr('Voice and phone')}>
        <div class="sub">{tr('Wake by voice or phone (Wake-on-LAN)')}</div>
        {#if w}
          {#each w.nics as n (n.mac)}
            <div class="line"><span>{raw(n.name)}<small>{raw(n.desc)}, {raw(n.mac)}</small></span><b class:good={n.magic === true}>{n.wifi ? tr('Wi-Fi, rarely works') : magic(n.magic)}</b></div>
          {:else}<div class="line dim">{tr('No network adapter was found.')}</div>{/each}
        {/if}
        <ol>
          <li>{tr('Use a network cable if you can. Wake-on-LAN over Wi-Fi works on very few PCs.')}</li>
          <li>{tr('In the BIOS, switch on "Wake on LAN" or "Power on by PCI-E".')}</li>
          <li>{tr('In the adapter properties (Device Manager, Advanced), set "Wake on Magic Packet" to Enabled, and tick the same under Power Management.')}</li>
          <li>{tr('Turn off "Fast startup" in the Windows power options, or the PC may not wake from shutdown.')}</li>
        </ol>
        <p class="dim">{tr('A sleeping PC cannot answer its own phone page, so the wake-up packet has to come from something that stays on: your router, Home Assistant, or a second PC or Steam Deck running Obsydyn that has this PC\'s address saved below.')}</p>
        <Row label="PC to wake" desc="For a second Obsydyn that stays on: its phone page and the local API then get a Wake button." kind="button" value={w?.target ? raw(w.target) : 'Set address'} onclick={() => go('target')} />
        {#if w?.target}<div class="acts"><button class="lg-pill" data-f onclick={test}>{tr('Send a wake-up packet')}</button></div>{/if}
      </section>

      <section aria-label={tr('Siri')}>
        <div class="sub">{tr('Hey Siri and Google Home')}</div>
        <p class="dim">{tr('Siri and Google Home start a game for a set time through the local API. The exact steps are in the Apple Home guide in the docs folder. After the time, the game closes and the console locks until a parent code.')}</p>
      </section>
      <div class="acts"><button class="lg-pill" data-f onclick={back}>{tr('Close')}</button></div>
    {:else}
      <div class="field lg-field"><TextCaret value={mac} placeholder={tr('3c:7c:3f:12:ab:90')} /></div>
      <div class="acts">
        <button class="lg-pill pri" data-f data-default onclick={saveTarget}><Icon name="check" size={22} />{tr('Save')}</button>
        <button class="lg-pill" data-f onclick={() => go('info')}>{tr('Cancel')}</button>
      </div>
      <Keys bind:value={mac} onenter={saveTarget} max={17} />
    {/if}
  </div>
</div>

<style>
  .wk { z-index: 82; }
  .card { width: min(1280px, 1804.8px); max-height: 960px; overflow: auto; padding: 40px 52px; display: flex; flex-direction: column; gap: 20px; }
  header { display: flex; align-items: center; gap: 24px; }
  .mk { --s: 84px; border-radius: 26px; color: #fff; display: grid; place-items: center; }
  h1 { font-size: 2.25rem; font-weight: 760; }
  .sub { font-size: 0.9375rem; font-weight: 700; letter-spacing: 0.12em; text-transform: uppercase; color: var(--dim); margin: 6px 0 12px; }
  p { font-size: 1.125rem; line-height: 1.45; margin-bottom: 10px; }
  p.dim, .dim { color: var(--dim); }
  ol { margin: 4px 0 12px 1.4em; font-size: 1.125rem; line-height: 1.5; display: flex; flex-direction: column; gap: 4px; }
  .line { display: flex; align-items: center; justify-content: space-between; gap: 16px; padding: 9px 4px; font-size: 1.125rem; border-bottom: 1px solid var(--line); }
  .line small { display: block; color: var(--dim); font-size: 0.9375rem; }
  .line b { font-weight: 650; color: var(--dim); }
  .line b.good { color: color-mix(in srgb, #7be0a4 80%, #fff); }
  .acts { display: flex; gap: 14px; margin-top: 6px; }
  .acts :global(.lg-pill) { height: 64px; padding: 0 28px; font-size: 1.1875rem; }
  .field { height: 76px; min-height: 0; border-radius: 38px; padding: 0 30px; font-size: 1.75rem; font-weight: 600; word-break: normal; }
  section :global(.srow) { margin-bottom: 8px; }
</style>
