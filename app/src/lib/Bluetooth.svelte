<script lang="ts">
  import PadBtn from './PadBtn.svelte'
  // Bluetooth, console style: your paired devices, the ones nearby, and one quick way to pair a controller:
  // pick which kind it is, see how to put it into pairing mode, and it pairs by itself when it shows up.
  import { onMount, onDestroy } from 'svelte'
  import Icon from './Icon.svelte'
  import Signal from './Signal.svelte'
  import Row from './Row.svelte'
  import { closeOv, toast } from './state.svelte'
  import { api, type BtInfo, type BtDevice } from './api'
  import { backHandlers, focusFirst } from './nav'
  import { tr, tf } from './lang.svelte'
  import { PAD_HINTS } from './btHints'
  import { pairs } from './Opt'

  const ICON: Record<string, string> = { controller: 'pad', headset: 'headset', speaker: 'speaker', keyboard: 'keyboard', mouse: 'mouse', phone: 'phone', computer: 'monitor', other: 'bluetooth' }
  const KIND: Record<string, string> = { controller: 'Controller', headset: 'Headset', speaker: 'Speaker', keyboard: 'Keyboard', mouse: 'Mouse', phone: 'Phone', computer: 'Computer', other: 'Device' }

  let info = $state<BtInfo | null>(null)
  let busy = $state('')            // id of the device being worked on
  let sheet = $state<BtDevice | null>(null)
  let scanning = $state(false)
  // the quick controller pairing
  let wiz = $state(false)
  let wizKind = $state('ps5')
  let wizMsg = $state('')
  let wizBefore: string[] = []
  let alive = true

  const mine = $derived((info?.devices ?? []).filter(d => d.paired))
  const near = $derived((info?.devices ?? []).filter(d => !d.paired))
  const hint = $derived(PAD_HINTS.find(h => h.id === wizKind) ?? PAD_HINTS[0])

  async function load(secs = 0) {
    try {
      const r = await api.btInfo(secs)
      // the quick answer (paired devices only) keeps the nearby ones the last scan found
      if (alive) info = secs === 0 && info ? { ...r, devices: [...r.devices, ...info.devices.filter(o => !o.paired && !r.devices.some(n => n.id === o.id))] } : r
    } catch (e) { if (alive && !info) toast(String(e)) }
  }
  // looks for nearby devices again and again while this screen is open and Bluetooth is on
  async function scanLoop() {
    while (alive) {
      if (info?.on && !busy && !sheet) { scanning = true; await load(6); scanning = false; if (wiz) await tryAutoPair(); await new Promise(r => setTimeout(r, 1200)) }
      else await new Promise(r => setTimeout(r, 1500))
    }
  }
  onMount(() => { load().then(scanLoop) })
  onDestroy(() => { alive = false })
  $effect(() => { backHandlers.bluetooth = () => { if (sheet) sheet = null; else if (wiz) wiz = false; else closeOv('bluetooth') }; return () => { delete backHandlers.bluetooth } })

  function fail(e: unknown) {
    const m = String(e).replace(/^Error: /, '')
    if (m === 'system') { toast(tr('Your system needs its own settings for this one. Opening them.')); api.openOs('bluetooth').catch(() => {}); return }
    toast(tr(m))
  }

  async function run(d: BtDevice, what: 'pair' | 'connect' | 'disconnect' | 'forget') {
    sheet = null; busy = d.id
    try {
      if (what === 'pair') await api.btPair(d.id)
      else if (what === 'connect') await api.btConnect(d.id)
      else if (what === 'disconnect') await api.btDisconnect(d.id)
      else await api.btForget(d.id)
      toast(what === 'pair' ? tf('Paired with {0}', d.name) : what === 'connect' ? tf('Connected to {0}', d.name) : what === 'disconnect' ? tf('Disconnected from {0}', d.name) : tf('Forgot {0}', d.name))
    } catch (e) { fail(e) }
    busy = ''
    await load()
    setTimeout(() => focusFirst(), 60)
  }
  function pick(d: BtDevice) {
    if (busy) return
    if (!d.paired) run(d, 'pair')
    else if (!d.connected) run(d, 'connect')
    else sheet = d
  }
  async function power(on: boolean) { try { await api.btPower(on) } catch (e) { fail(e) } await load() }

  // ---- quick controller pairing ----
  function startWiz() { wizBefore = mine.map(d => d.id); wizMsg = ''; wiz = true; setTimeout(() => focusFirst(), 80) }
  async function tryAutoPair() {
    // a controller that was not paired before the helper started, and is nearby now
    const c = (info?.devices ?? []).find(d => !d.paired && d.kind === 'controller' && !wizBefore.includes(d.id))
    if (!c || busy) return
    wizMsg = tf('Found {0}. Pairing...', c.name)
    busy = c.id
    try { await api.btPair(c.id); toast(tf('Paired with {0}', c.name)); wiz = false } catch (e) { wizMsg = ''; fail(e) }
    busy = ''
    await load()
  }
  const stateOf = (d: BtDevice) => busy === d.id ? tr('Working...') : d.connected ? tr('Connected') : d.paired ? tr('Paired') : tr('Ready to pair')
</script>

<div class="bt lg-scrim">
  <div class="panel lg" data-ov>
    <header>
      <div class="mark lg-orb"><Icon name="bluetooth" size={40} /></div>
      <div class="head">
        <div class="lg-cap">Bluetooth</div>
        <div class="title">{!info ? tr('Looking') : !info.present ? tr('No Bluetooth adapter') : !info.on ? tr('Bluetooth is off') : mine.find(d => d.connected)?.name ?? tr('Nothing connected')}</div>
        <div class="sub">{#if info?.on}{mine.filter(d => d.connected).length ? tf('{0} connected', mine.filter(d => d.connected).length) + ' · ' : ''}{scanning ? tr('Looking for devices nearby...') : tr('Nearby devices are listed below')}{/if}</div>
      </div>
      <i class="pulse" class:on={scanning}></i>
    </header>

    {#if wiz}
      <div class="wiz">
        <div class="wl">
          <div class="h2">{tr('Pair a controller')}</div>
          <Row label="Which controller" kind="cycle" value={wizKind} options={pairs(PAD_HINTS.map(h => [h.id, h.name]))} onchange={v => (wizKind = String(v))} />
          <div class="hint lg-inset quiet"><Icon name="pad" size={30} /><p>{tr(hint.hint)}</p></div>
        </div>
        <div class="wr">
          <div class="ring lg-orb" class:go={!wizMsg}><Icon name="bluetooth" size={54} /></div>
          <div class="wm">{wizMsg || tr('Waiting for your controller...')}</div>
          <div class="muted">{tr('It pairs by itself as soon as it shows up.')}</div>
          <button class="lg-pill" data-f data-default onclick={() => (wiz = false)}>{tr('Cancel')}</button>
        </div>
      </div>
    {:else}
      <div class="cols">
        <div class="side">
          {#if info?.present}<Row label="Bluetooth" desc={info.on ? 'The adapter is on' : 'The adapter is off'} kind="toggle" on={info.on} onchange={v => power(!!v)} />{/if}
          {#if info?.on}<button class="quick lg-pill pri" data-f onclick={startWiz}><Icon name="pad" size={34} /><span>{tr('Pair a controller')}<small>{tr('Shows how, then pairs it for you')}</small></span></button>{/if}
          <Row label="System settings" desc="Everything else about Bluetooth" kind="button" value="Open" onclick={() => api.openOs('bluetooth').catch(e => toast(String(e)))} />
        </div>
        <div class="list scroll">
          {#if info?.on}
            <div class="eyebrow">{tr('Your devices')}</div>
            {#each mine as d (d.id)}
              <button class="dev lg-inset" class:cur={d.connected} data-f onclick={() => pick(d)} onoptions={() => (sheet = d)}>
                <span class="ic"><Icon name={ICON[d.kind] ?? 'bluetooth'} size={34} /></span>
                <span class="nm">{d.name}<small>{tr(KIND[d.kind] ?? 'Device')} · {stateOf(d)}</small></span>
                {#if d.connected}<Icon name="check" size={28} />{/if}
              </button>
            {:else}<div class="none">{tr('No paired devices yet.')}</div>{/each}
            <div class="eyebrow gap">{tr('Nearby')}</div>
            {#each near as d (d.id)}
              <button class="dev lg-inset" data-f onclick={() => pick(d)}>
                <span class="ic"><Icon name={ICON[d.kind] ?? 'bluetooth'} size={34} /></span>
                <span class="nm">{d.name}<small>{tr(KIND[d.kind] ?? 'Device')} · {stateOf(d)}</small></span>
                {#if d.rssi !== null}<Signal level={d.rssi} size={30} />{/if}
              </button>
            {:else}<div class="none">{scanning ? tr('Looking...') : tr('Nothing new nearby. Put the device in pairing mode.')}</div>{/each}
          {:else if info?.present}<div class="empty">{tr('Turn Bluetooth on to see your devices.')}</div>
          {:else if info}<div class="empty">{tr('This PC has no Bluetooth. A small USB Bluetooth stick adds it.')}</div>{/if}
        </div>
      </div>
    {/if}
    <div class="foot"><span><PadBtn k="a" size={26} /> {tr('Select')}</span><span><PadBtn k="y" size={26} /> {tr('Options')}</span><span><PadBtn k="b" size={26} /> {tr('Back')}</span></div>
  </div>

  {#if sheet}
    <div class="sheet lg-scrim">
      <div class="sc lg" data-ov>
        <div class="h2">{sheet.name}</div>
        <div class="muted">{tr(KIND[sheet.kind] ?? 'Device')} · {stateOf(sheet)}</div>
        <div class="sacts">
          {#if sheet.connected}<button class="lg-pill pri" data-f data-default onclick={() => run(sheet!, 'disconnect')}>{tr('Disconnect')}</button>
          {:else if sheet.paired}<button class="lg-pill pri" data-f data-default onclick={() => run(sheet!, 'connect')}>{tr('Connect')}</button>
          {:else}<button class="lg-pill pri" data-f data-default onclick={() => run(sheet!, 'pair')}>{tr('Pair')}</button>{/if}
          {#if sheet.paired}<button class="lg-pill danger" data-f onclick={() => run(sheet!, 'forget')}>{tr('Forget this device')}</button>{/if}
          <button class="lg-pill" data-f onclick={() => (sheet = null)}>{tr('Cancel')}</button>
        </div>
      </div>
    </div>
  {/if}
</div>

<style>
  .bt { z-index: 66; }
  @keyframes fade { from { opacity: 0; } }
  .panel { width: 1500px; height: 860px; display: flex; flex-direction: column; overflow: hidden; }
  @keyframes rise { from { transform: translateY(24px) scale(0.985); opacity: 0.4; } }
  header { display: flex; align-items: center; gap: 30px; padding: 40px 52px 32px; border-bottom: 1px solid rgba(255, 255, 255, 0.07); }
  .mark { --s: 96px; border-radius: 30px; box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.4), 0 6px 16px -6px rgba(0, 0, 0, 0.5), 0 0 60px color-mix(in srgb, var(--ac) 30%, transparent); }
  .head { flex: 1; min-width: 0; }
  .title { font-size: 2.5rem; font-weight: 760; letter-spacing: -0.01em; line-height: 1.25; margin-top: 2px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .sub { font-size: 1.1875rem; color: var(--dim); margin-top: 8px; min-height: 1.4em; }
  .pulse { width: 16px; height: 16px; border-radius: 50%; background: rgba(255, 255, 255, 0.2); }
  .pulse.on { background: var(--ac); animation: pu 1.3s ease-in-out infinite; }
  @keyframes pu { 50% { box-shadow: 0 0 0 12px color-mix(in srgb, var(--ac) 20%, transparent); } }
  .cols { flex: 1; min-height: 0; display: grid; grid-template-columns: 520px 1fr; gap: 36px; padding: 28px 52px 8px; }
  .side { display: flex; flex-direction: column; gap: 14px; }
  .quick { height: auto; padding: 22px 30px; border-radius: 38px; justify-content: flex-start; gap: 22px; text-align: left; white-space: normal; font-size: 1.5rem; font-weight: 700; }
  .quick small { display: block; font-size: 1.0625rem; font-weight: 550; color: rgba(255, 255, 255, 0.8); margin-top: 3px; }
  .quick:focus small { color: var(--lg-sub); }
  .list { display: flex; flex-direction: column; gap: 10px; padding: 30px 34px 40px; margin: -24px -34px -10px; }
  .gap { margin-top: 18px; }
  .dev { display: flex; align-items: center; gap: 22px; padding: 14px 28px 14px 16px; border-radius: 34px; font-size: 1.5rem; font-weight: 650; color: var(--ink); }
  .dev.cur:not(:focus) { background: linear-gradient(180deg, color-mix(in srgb, var(--ac) 30%, rgba(255, 255, 255, 0.12)), rgba(255, 255, 255, 0.05)); }
  .ic { width: 64px; height: 64px; border-radius: 22px; display: grid; place-items: center; background: rgba(255, 255, 255, 0.09); flex: none; }
  .dev:focus .ic { background: rgba(10, 12, 20, 0.08); }
  .nm { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 3px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .nm small { font-size: 1rem; font-weight: 550; color: var(--lg-sub); }
  .danger { color: #ff9a9a; }
  .none, .empty { padding: 26px 8px; color: var(--dim); font-size: 1.25rem; }
  .empty { padding: 60px 20px; text-align: center; font-size: 1.375rem; }
  .wiz { flex: 1; min-height: 0; display: grid; grid-template-columns: 1fr 520px; gap: 40px; padding: 30px 52px 8px; }
  .wl { display: flex; flex-direction: column; gap: 18px; }
  .hint { display: flex; gap: 22px; align-items: flex-start; padding: 26px 30px; border-radius: 34px; }
  .hint p { margin: 0; font-size: 1.375rem; line-height: 1.5; }
  .wr { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 18px; text-align: center; }
  .ring { --s: 150px; width: 150px; height: 150px; }
  .ring.go { animation: rg 1.8s ease-out infinite; }
  @keyframes rg { 0% { box-shadow: 0 0 0 0 color-mix(in srgb, var(--ac) 55%, transparent); } 100% { box-shadow: 0 0 0 46px transparent; } }
  .wm { font-size: 1.5rem; font-weight: 700; }
  .foot { display: flex; gap: 34px; padding: 18px 52px 26px; color: var(--dim); font-size: 1rem; border-top: 1px solid rgba(255, 255, 255, 0.09); }
  .foot span { display: inline-flex; align-items: center; gap: 10px; }
  .sheet { position: absolute; inset: 0; z-index: 4; }
  .sc { width: 760px; padding: 40px 44px; display: flex; flex-direction: column; gap: 12px; }
  .sacts { display: flex; flex-direction: column; gap: 12px; margin-top: 16px; }
  .sacts .lg-pill { justify-content: center; }
</style>
