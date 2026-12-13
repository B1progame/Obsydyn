<script lang="ts">
  // Network, console style: the connection you have now, Wi-Fi on or off, the networks in range, and
  // connect (a password typed on Obsydyn's own keys) or forget. Where the system will not do something
  // without its own window, that one action opens the system's page instead.
  import { onMount, onDestroy } from 'svelte'
  import Icon from './Icon.svelte'
  import Signal from './Signal.svelte'
  import Row from './Row.svelte'
  import AskText from './AskText.svelte'
  import ProgressBar from './ProgressBar.svelte'
  import { app, closeOv, toast } from './state.svelte'
  import { api, type NetInfo, type WifiNet } from './api'
  import { backHandlers, focusFirst } from './nav'
  import { tr, tf } from './lang.svelte'

  let info = $state<NetInfo | null>(null)
  let scanning = $state(false)
  let busy = $state('')          // the name being connected to
  let asking = $state<WifiNet | null>(null)
  let sheet = $state<WifiNet | null>(null)
  let alive = true

  async function load(scan = false) {
    if (scan) scanning = true
    try { const r = await api.netInfo(scan); if (alive) info = r } catch (e) { if (alive && !info) toast(String(e)) }
    scanning = false
  }
  onMount(() => { load().then(() => load(true)); const t = setInterval(() => { if (!busy && !asking) load() }, 7000); return () => clearInterval(t) })
  onDestroy(() => { alive = false })
  $effect(() => { backHandlers.network = () => { if (asking) asking = null; else if (sheet) sheet = null; else closeOv('network') }; return () => { delete backHandlers.network } })

  /** An error that is exactly "system" means: this one step needs the system's own page */
  function fail(e: unknown) {
    const m = String(e).replace(/^Error: /, '')
    if (m === 'system') { toast(tr('Your system needs its own settings for this one. Opening them.')); api.openOs('network').catch(() => {}); return }
    toast(tr(m))
  }

  async function connect(n: WifiNet, password: string | null) {
    sheet = null; busy = n.ssid
    try { await api.netConnect(n.ssid, password); toast(tf('Connected to {0}', n.ssid)) } catch (e) { fail(e) }
    busy = ''
    load()
    setTimeout(() => focusFirst(), 60)
  }
  function pick(n: WifiNet) {
    if (busy) return
    if (n.connected) { sheet = n; return }
    if (n.secure && !n.known) { asking = n; return }
    connect(n, null)
  }
  async function forget(n: WifiNet) {
    sheet = null
    try { await api.netForget(n.ssid); toast(tf('Forgot {0}', n.ssid)) } catch (e) { fail(e) }
    load()
  }
  async function drop() { sheet = null; try { await api.netDisconnect() } catch (e) { fail(e) } load() }
  async function power(on: boolean) {
    try { await api.netWifiPower(on) } catch (e) { fail(e) }
    await load()
  }

  const word = (n: WifiNet) => n.connected ? tr('Connected') : n.known ? tr('Saved') : n.secure ? tr('Secured') : tr('Open')
  const level = (s: number) => s >= 75 ? tr('Excellent') : s >= 50 ? tr('Good') : s >= 25 ? tr('Fair') : tr('Weak')
  const online = $derived(!!info?.ssid || !!info?.wired.connected)
</script>

<div class="nw" data-ov>
  <div class="panel">
    <header>
      <div class="mark"><Icon name={info?.wired.connected && !info?.ssid ? 'ethernet' : 'wifi'} size={40} /></div>
      <div class="head">
        <div class="eyebrow">Network</div>
        <div class="title">{info?.ssid ?? (info?.wired.connected ? tr('Cable') : info ? tr('Not connected') : tr('Looking'))}</div>
        <div class="sub">
          {#if info?.ssid}<Signal level={info.signal ?? 0} size={22} /> {level(info.signal ?? 0)}{info.wired.connected ? ' · ' + tr('Cable also connected') : ''}
          {:else if info?.wired.connected}{info.wired.name || tr('Wired connection')}
          {:else if info && !info.wifi_present && !info.wired.present}{tr('No network adapter found')}
          {:else if info && info.wifi_present && !info.wifi_on}{tr('Wi-Fi is off')}
          {:else if info}{tr('Pick a network from the list')}{/if}
        </div>
      </div>
      <i class="pulse" class:on={online}></i>
    </header>

    <div class="cols">
      <div class="side">
        {#if info?.wifi_present}<Row label="Wi-Fi" desc={info.wifi_on ? 'The adapter is on' : 'The adapter is off'} kind="toggle" on={info.wifi_on} onchange={v => power(!!v)} />{/if}
        <div class="card">
          <Icon name="ethernet" size={30} />
          <div class="ct"><b>Cable</b><small>{!info ? '' : !info.wired.present ? tr('No cable adapter') : info.wired.connected ? (info.wired.name || tr('Connected')) : tr('Not plugged in')}</small></div>
          <i class="dot" class:on={info?.wired.connected}></i>
        </div>
        <Row label={scanning ? 'Looking for networks...' : 'Look again'} kind="button" value="Refresh" disabled={!info?.wifi_on} onclick={() => load(true)} />
        <Row label="System settings" desc="Advanced options, a hidden network, a proxy" kind="button" value="Open" onclick={() => api.openOs('network').catch(e => toast(String(e)))} />
      </div>

      <div class="list scroll">
        {#if busy}<div class="busy"><ProgressBar value={null} label={tf('Connecting to {0}', busy)} /></div>{/if}
        {#if info && info.wifi_present && info.wifi_on}
          {#each info.networks as n (n.ssid)}
            <button class="net plain" class:cur={n.connected} data-f onclick={() => pick(n)} onoptions={() => (sheet = n)} disabled={!!busy && busy !== n.ssid}>
              <span class="sig"><Signal level={n.signal} size={34} /></span>
              <span class="nm">{n.ssid}<small>{word(n)}</small></span>
              {#if n.secure}<Icon name="lock" size={24} />{/if}
              {#if n.connected}<Icon name="check" size={28} />{/if}
            </button>
          {:else}
            <div class="empty">{scanning ? tr('Looking for networks...') : tr('No networks found. Try Look again.')}</div>
          {/each}
        {:else if info && !info.wifi_present}
          <div class="empty">{tr('This PC has no Wi-Fi adapter. Use a cable, or plug in a Wi-Fi stick.')}</div>
        {:else if info}
          <div class="empty">{tr('Turn Wi-Fi on to see the networks in range.')}</div>
        {/if}
      </div>
    </div>
    <div class="foot"><span><i>A</i> {tr('Connect')}</span><span><i>Y</i> {tr('Options')}</span><span><i>B</i> {tr('Back')}</span></div>
  </div>

  {#if sheet}
    <div class="sheet" data-ov>
      <div class="sc glass">
        <div class="h2">{sheet.ssid}</div>
        <div class="muted">{word(sheet)} · {level(sheet.signal)}{sheet.secure ? ' · ' + tr('Password protected') : ''}</div>
        <div class="sacts">
          {#if !sheet.connected}<button class="btn primary" data-f data-default onclick={() => { const n = sheet!; if (n.secure && !n.known) { sheet = null; asking = n } else connect(n, null) }}>{tr('Connect')}</button>{/if}
          {#if sheet.connected}<button class="btn" data-f data-default onclick={drop}>{tr('Disconnect')}</button>{/if}
          {#if sheet.known}<button class="btn danger" data-f onclick={() => forget(sheet!)}>{tr('Forget this network')}</button>{/if}
          <button class="btn" data-f onclick={() => (sheet = null)}>{tr('Cancel')}</button>
        </div>
      </div>
    </div>
  {/if}

  {#if asking}
    <AskText title={asking.ssid} desc={tr('Type the password. It goes straight to the system and Obsydyn does not keep it.')} secret raw peek saveLabel={tr('Connect')}
      onsave={v => { const n = asking!; if (v) connect(n, v) }} onclose={() => (asking = null)} />
  {/if}
</div>

<style>
  .nw { position: absolute; inset: 0; z-index: 66; display: grid; place-items: center; background: radial-gradient(70% 60% at 50% 45%, rgba(12, 14, 28, 0.6), rgba(3, 4, 8, 0.88)); backdrop-filter: blur(30px); animation: fade 0.35s var(--ease); }
  @keyframes fade { from { opacity: 0; } }
  .panel { width: 1500px; height: 860px; border-radius: 48px; display: flex; flex-direction: column; overflow: hidden; background: linear-gradient(180deg, rgba(22, 25, 44, 0.94), rgba(12, 14, 26, 0.96)); border: 1px solid rgba(255, 255, 255, 0.12); box-shadow: 0 60px 140px rgba(0, 0, 0, 0.6), inset 0 1px 0 rgba(255, 255, 255, 0.08); animation: rise 0.5s var(--ease); }
  @keyframes rise { from { transform: translateY(24px) scale(0.985); opacity: 0.4; } }
  header { position: relative; display: flex; align-items: center; gap: 30px; padding: 40px 52px 32px; border-bottom: 1px solid rgba(255, 255, 255, 0.07); }
  .mark { width: 96px; height: 96px; flex: none; display: grid; place-items: center; border-radius: 30px; background: linear-gradient(150deg, rgba(255, 255, 255, 0.16), rgba(255, 255, 255, 0.04)); border: 1px solid rgba(255, 255, 255, 0.16); box-shadow: 0 0 60px color-mix(in srgb, var(--ac) 30%, transparent); }
  .head { flex: 1; min-width: 0; }
  .title { font-size: 2.5rem; font-weight: 760; letter-spacing: -0.01em; line-height: 1.1; margin-top: 6px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .sub { display: flex; align-items: center; gap: 10px; font-size: 1.1875rem; color: var(--dim); margin-top: 8px; }
  .pulse { width: 16px; height: 16px; border-radius: 50%; background: rgba(255, 255, 255, 0.2); }
  .pulse.on { background: #5be39b; box-shadow: 0 0 0 8px rgba(91, 227, 155, 0.14), 0 0 30px rgba(91, 227, 155, 0.6); }
  .cols { flex: 1; min-height: 0; display: grid; grid-template-columns: 520px 1fr; gap: 36px; padding: 28px 52px 8px; }
  .side { display: flex; flex-direction: column; gap: 14px; }
  .card { display: flex; align-items: center; gap: 20px; padding: 20px 26px; border-radius: 28px; background: rgba(255, 255, 255, 0.05); border: 1px solid var(--line); }
  .ct { flex: 1; display: flex; flex-direction: column; gap: 3px; font-size: 1.25rem; }
  .ct small { font-size: 1rem; color: var(--dim); }
  .dot { width: 14px; height: 14px; border-radius: 50%; background: rgba(255, 255, 255, 0.2); }
  .dot.on { background: #5be39b; box-shadow: 0 0 20px rgba(91, 227, 155, 0.6); }
  .list { display: flex; flex-direction: column; gap: 10px; padding: 6px 14px 30px; margin: 0 -14px; }
  .busy { padding: 8px 6px 14px; }
  .net { display: flex; align-items: center; gap: 22px; padding: 14px 28px 14px 22px; border-radius: 30px; text-align: left; background: rgba(255, 255, 255, 0.05); border: 1px solid var(--line); font-size: 1.5rem; font-weight: 650; }
  .net.cur { background: color-mix(in srgb, var(--ac) 16%, rgba(255, 255, 255, 0.06)); border-color: color-mix(in srgb, var(--ac) 40%, transparent); }
  .net:focus { background: linear-gradient(135deg, rgba(255, 255, 255, 0.95), rgba(232, 238, 255, 0.88)); color: #0a0c14; transform: scale(1.015); }
  .net:focus small { color: rgba(10, 12, 20, 0.6); }
  .net:disabled { opacity: 0.45; }
  .sig { width: 44px; display: grid; place-items: center; }
  .nm { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 3px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .nm small { font-size: 1rem; font-weight: 550; color: var(--dim); }
  .empty { padding: 60px 20px; color: var(--dim); font-size: 1.375rem; text-align: center; }
  .foot { display: flex; gap: 34px; padding: 18px 52px 26px; color: var(--faint); font-size: 1rem; border-top: 1px solid rgba(255, 255, 255, 0.06); }
  .foot span { display: inline-flex; align-items: center; gap: 10px; }
  .foot i { font-style: normal; width: 30px; height: 30px; border-radius: 50%; display: grid; place-items: center; font-size: 0.8125rem; font-weight: 750; background: rgba(255, 255, 255, 0.1); color: var(--ink); }
  .sheet { position: absolute; inset: 0; z-index: 4; display: grid; place-items: center; background: rgba(4, 5, 9, 0.6); backdrop-filter: blur(18px); }
  .sc { width: 760px; border-radius: 40px; padding: 40px 44px; display: flex; flex-direction: column; gap: 12px; }
  .sacts { display: flex; flex-direction: column; gap: 12px; margin-top: 16px; }
  .sacts .btn { justify-content: center; }
</style>
