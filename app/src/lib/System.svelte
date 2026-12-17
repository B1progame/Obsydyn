<script lang="ts">
  // System: one calm window for the PC behind Home's System card: storage, controllers, network,
  // performance and what version of Obsydyn this is. It reuses the storage, performance and
  // presets pieces; the full tools open from here.
  import { onMount, onDestroy } from 'svelte'
  import Icon from './Icon.svelte'
  import Row from './Row.svelte'
  import Presets from './Presets.svelte'
  import { app, closeOv, openOv, toast, checkUpdates } from './state.svelte'
  import { api, type StorageOverview, type NetInfo, type Reading, type PerfInfo } from './api'
  import { pads } from './devices.svelte'
  import { fx } from './padfx.svelte'
  import { backHandlers, focusFirst } from './nav'
  import { tr, tf } from './lang.svelte'

  const TABS = [['storage', 'folder', 'Storage'], ['controllers', 'pad', 'Controllers'], ['network', 'wifi', 'Network'], ['perf', 'gauge', 'Performance'], ['about', 'gem', 'About']] as const
  let tab = $state<string>('storage')
  let sto = $state<StorageOverview | null>(null)
  let net = $state<NetInfo | null>(null)
  let rd = $state<Reading | null>(null)
  let pf = $state<PerfInfo | null>(null)
  let alive = true

  onMount(() => {
    api.storageOverview().then(v => alive && (sto = v)).catch(() => {})
    api.storageScan(false).catch(() => {})
    api.netInfo().then(v => alive && (net = v)).catch(() => {})
    const f = () => { if (tab === 'perf') { api.sensors().then(r => alive && (rd = r)).catch(() => {}); api.perfInfo().then(v => alive && (pf = v)).catch(() => {}) } if (tab === 'storage' && sto?.games.some(g => g.bytes === null)) api.storageOverview().then(v => alive && (sto = v)).catch(() => {}) }
    f(); const t = setInterval(f, 1800)
    setTimeout(() => focusFirst('[data-default]'), 80)
    return () => clearInterval(t)
  })
  onDestroy(() => { alive = false })
  $effect(() => { backHandlers.system = () => close(); return () => { delete backHandlers.system } })

  const gb = (b: number) => (b >= 1e12 ? (b / 1e12).toFixed(1).replace(/\.0$/, '') + ' TB' : b >= 1e9 ? Math.round(b / 1e9) + ' GB' : Math.max(1, Math.round(b / 1e6)) + ' MB')
  const pc = (v: number | null) => (v === null ? '–' : Math.round(v) + '%')
  const deg = (v: number | null) => (v === null || Number.isNaN(v) ? '' : Math.round(v) + '°C')
  const top = $derived((sto?.games ?? []).filter(g => g.bytes !== null).slice(0, 6))
  const online = $derived(!app.offline && (!net || !!net.ssid || net.wired.connected || !net.wifi_present))
  const link = $derived(net?.ssid ? tr('Wi-Fi') + ' · ' + net.ssid : net?.wired.connected ? tr('Cable') : net ? tr('Not connected') : tr('Looking'))
  const upd = $derived(app.updRel ? tf('Update available: {0}', app.updRel.version) : app.upd === 'checking' ? tr('Checking…') : app.upd === 'current' ? tr('Up to date') : tr('Not checked yet'))
  const close = () => closeOv('system')
  // another page opens in place of this window, so it never stays on top of it
  function go(ov: string) { close(); openOv(ov) }
  function settings(cat: string) { app.settingsCat = cat; go('settings') }
  async function hdr(on: boolean) { try { await api.perfSetHdr(on); pf = await api.perfInfo() } catch (e) { toast(String(e)) } }
</script>

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
<div class="sy lg-scrim" onclick={e => { if (e.target === e.currentTarget) close() }}>
  <div class="panel lg" data-ov>
    <header>
      <div class="mark lg-orb"><Icon name="monitor" size={40} /></div>
      <div class="head">
        <div class="lg-cap">System</div>
        <div class="title">{sto?.drives[0] ? tf('{0} free of {1}', gb(sto.drives[0].free), gb(sto.drives[0].total)) : tr('This PC')}</div>
        <div class="sub"><i class="pulse" class:on={online}></i>{online ? tr('Online') : tr('Offline')} · {pads.list.length ? tf('{0} controllers', pads.list.length) : tr('No controller')}</div>
      </div>
    </header>
    <div class="cols">
      <nav class="rail">
        {#each TABS as t, i (t[0])}
          <button class="tab lg-pill quiet" class:on={tab === t[0]} data-f data-default={i === 0 ? '' : undefined} onclick={() => (tab = t[0])} onfocus={() => (tab = t[0])}><Icon name={t[1]} size={26} />{tr(t[2])}</button>
        {/each}
      </nav>
      <section class="pane">
        {#if tab === 'storage'}
          {#each sto?.drives ?? [] as d (d.mount)}
            <div class="drive lg-inset quiet">
              <div class="dl"><b>{d.mount}</b><span>{tf('{0} free', gb(d.free))} · {tf('{0} used', gb(d.total - d.free))}</span></div>
              <div class="bar"><i style:width="{Math.round(((d.total - d.free) / d.total) * 100)}%" class:full={d.free / d.total < 0.1}></i></div>
            </div>
          {/each}
          {#if top.length}<div class="sub2">{tr('Biggest games')}</div>{/if}
          {#each top as g (g.id)}<div class="g"><span>{g.title}</span><b>{gb(g.bytes ?? 0)}</b></div>{/each}
          {#if sto && !top.length}<div class="muted">{tr('Counting the games…')}</div>{/if}
          <Row label="Storage manager" desc="Every game by size, and moving them between drives" kind="button" value="Open" onclick={() => go('storage')} />
        {:else if tab === 'controllers'}
          {#each pads.list as p (p.index)}<div class="item lg-inset quiet"><Icon name="pad" size={30} /><span class="tx">{p.name}</span></div>{:else}<div class="muted">{tr('No controller found. Connect one, then press a button on it.')}</div>{/each}
          {#each fx.batteries as b (b.id)}<div class="item lg-inset quiet"><span class="batt" class:low={(b.pct ?? 100) <= 20 && !b.charging && !b.wired}><i style:width="{b.wired ? 100 : (b.pct ?? 0)}%"></i></span><span class="tx">{b.name}<small>{b.wired ? tr('Wired') : `${b.pct ?? '?'}%${b.charging ? ', ' + tr('charging') : ''}`}</small></span></div>{/each}
          <Row label="Test buttons" desc="See every button, stick and trigger live" kind="button" value="Open test" onclick={() => go('padtest')} />
          <Row label="Controller settings" kind="button" value="Open" onclick={() => settings('controllers')} />
        {:else if tab === 'network'}
          <div class="item lg-inset quiet"><Icon name={net?.wired.connected && !net?.ssid ? 'ethernet' : 'wifi'} size={30} /><span class="tx">{link}<small>{online ? tr('Online') : tr('Offline')}</small></span></div>
          <Row label="Network" desc="Wi-Fi networks, connecting and forgetting" kind="button" value="Open" onclick={() => go('network')} />
        {:else if tab === 'perf'}
          <div class="meters">
            <div class="m lg-inset"><small>CPU</small><b>{pc(rd?.cpu ?? null)}</b><span>{deg(rd?.cpu_temp ?? null) || '\u00a0'}</span></div>
            <div class="m lg-inset"><small>GPU</small><b>{pc(rd?.gpu ?? null)}</b><span>{deg(rd?.gpu_temp ?? null) || '\u00a0'}</span></div>
            <div class="m lg-inset"><small>{tr('Memory')}</small><b>{rd ? (rd.mem_used / 1e9).toFixed(1) + ' GB' : '–'}</b><span>{rd ? tf('of {0} GB', Math.round(rd.mem_total / 1e9)) : '\u00a0'}</span></div>
          </div>
          {#if pf?.hdr?.supported}<Row label="HDR" desc="Windows turns HDR on for the screen" kind="toggle" on={pf.hdr.enabled} onchange={v => hdr(!!v)} />{/if}
          <div class="sub2">{tr('Display and sound presets')}</div>
          <Presets />
        {:else}
          <Row label="Obsydyn" value={app.version} />
          <Row label="Updates" desc={upd} kind="button" value="Check now" onclick={() => checkUpdates()} />
          <Row label="Update settings" kind="button" value="Open" onclick={() => settings('updates')} />
        {/if}
      </section>
    </div>
    <div class="foot"><button class="back lg-pill quiet" data-f onclick={close}><Icon name="left" size={20} />{tr('Back')}</button></div>
  </div>
</div>

<style>
  .sy { z-index: 64; }
  .panel { width: 1500px; height: 860px; display: flex; flex-direction: column; overflow: hidden; animation: rise 0.5s var(--ease); }
  @keyframes rise { from { transform: translateY(24px) scale(0.985); opacity: 0.4; } }
  header { position: relative; display: flex; align-items: center; gap: 30px; padding: 40px 52px 28px; border-bottom: 1px solid rgba(255, 255, 255, 0.07); }
  .mark { --s: 96px; border-radius: 30px; box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.4), 0 6px 16px -6px rgba(0, 0, 0, 0.5), 0 0 60px color-mix(in srgb, var(--ac) 30%, transparent); }
  .head { flex: 1; min-width: 0; }
  .title { font-size: 2.5rem; font-weight: 760; letter-spacing: -0.01em; line-height: 1.1; margin-top: 6px; }
  .sub { display: flex; align-items: center; gap: 10px; font-size: 1.1875rem; color: var(--dim); margin-top: 8px; }
  .pulse { width: 14px; height: 14px; border-radius: 50%; background: rgba(255, 255, 255, 0.2); }
  .pulse.on { background: #5be39b; box-shadow: 0 0 0 7px rgba(91, 227, 155, 0.14), 0 0 26px rgba(91, 227, 155, 0.6); }
  .cols { flex: 1; min-height: 0; display: grid; grid-template-columns: 380px 1fr; gap: 36px; padding: 24px 52px 8px; }
  .rail { display: flex; flex-direction: column; gap: 8px; }
  .tab { justify-content: flex-start; gap: 18px; height: 64px; padding: 0 24px; border-radius: 40px; font-size: 1.3125rem; font-weight: 620; }
  .tab.on:not(:focus) { background: linear-gradient(180deg, rgba(255, 255, 255, 0.2), rgba(255, 255, 255, 0.07)); }
  .pane { overflow-y: auto; scrollbar-width: none; display: flex; flex-direction: column; gap: 10px; padding: 4px 14px 24px; margin: 0 -14px; }
  .pane::-webkit-scrollbar { display: none; }
  .pane > :global(*) { flex-shrink: 0; }
  .drive { padding: 18px 26px; border-radius: 28px; display: flex; flex-direction: column; gap: 12px; }
  .dl { display: flex; justify-content: space-between; align-items: baseline; font-size: 1.25rem; }
  .dl span { font-size: 1.0625rem; color: var(--dim); }
  .bar { height: 12px; border-radius: 6px; background: rgba(255, 255, 255, 0.1); overflow: hidden; }
  .bar i { display: block; height: 100%; border-radius: 6px; background: linear-gradient(90deg, var(--ac), var(--ac2)); }
  .bar i.full { background: linear-gradient(90deg, #ffb25b, #ff7a6b); }
  .sub2 { font-size: 0.9375rem; font-weight: 700; letter-spacing: 0.12em; text-transform: uppercase; color: var(--dim); margin: 14px 6px 2px; }
  .g { display: flex; justify-content: space-between; padding: 6px 12px; font-size: 1.1875rem; color: var(--ink); }
  .g b { font-weight: 600; color: var(--dim); font-variant-numeric: tabular-nums; }
  .muted { font-size: 1.125rem; color: var(--dim); padding: 6px 8px; }
  .item { display: flex; align-items: center; gap: 20px; padding: 18px 26px; border-radius: 28px; font-size: 1.25rem; }
  .tx { display: flex; flex-direction: column; gap: 3px; }
  .tx small { font-size: 1rem; color: var(--dim); }
  .batt { width: 46px; height: 22px; border-radius: 7px; border: 2px solid rgba(255, 255, 255, 0.6); padding: 2px; box-sizing: border-box; }
  .batt i { display: block; height: 100%; border-radius: 3px; background: #5be39b; }
  .batt.low i { background: #ff7a6b; }
  .meters { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; padding: 4px 0 8px; }
  .m { display: flex; flex-direction: column; gap: 2px; padding: 16px 20px; border-radius: 30px; }
  .m small { font-size: 1rem; font-weight: 560; color: var(--dim); }
  .m b { font-size: 2.125rem; font-weight: 720; letter-spacing: -0.02em; font-variant-numeric: tabular-nums; }
  .m span { font-size: 0.9375rem; color: var(--dim); }
  .foot { display: flex; gap: 34px; padding: 16px 52px 24px; color: var(--dim); font-size: 1rem; border-top: 1px solid rgba(255, 255, 255, 0.09); }
  .foot .back { display: inline-flex; align-items: center; gap: 10px; height: 44px; padding: 0 18px; color: var(--dim); font-size: 1rem; font-weight: 600; cursor: pointer; }
  .foot .back:hover:not(:focus) { color: var(--ink, #fff); }
  .foot .back:focus { color: #0a0c14; }
</style>
