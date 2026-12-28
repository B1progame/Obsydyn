<script lang="ts">
  import { locale } from './lang.svelte'
  import Icon from './Icon.svelte'
  import { app, profile, openOv, toDesktop } from './state.svelte'
  import { TABS } from './tabs'
  import { t } from './i18n'
  import { setTab, openFind } from './nav'
  import Avatar from './Avatar.svelte'
  import { st, handheld } from './start.svelte'
  import { dndActive, startDndClock } from './dnd.svelte'
  import { tr } from './lang.svelte'
  $effect(() => { startDndClock() })

  let clock = $state('')
  $effect(() => {
    const f = () => (clock = new Date().toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' }))
    f(); const i = setInterval(f, 15000); return () => clearInterval(i)
  })

  let wrap: HTMLElement
  let els: HTMLElement[] = $state([])
  let lens = $state({ x: 0, w: 0, on: false })
  function measure() {
    const el = els[TABS.findIndex(x => x.id === app.tab)]
    if (el) lens = { x: el.offsetLeft, w: el.offsetWidth, on: true }
  }
  $effect(() => { app.tab; app.lang; measure() })
  $effect(() => { const ro = new ResizeObserver(measure); ro.observe(wrap); const t = setTimeout(measure, 250); return () => { ro.disconnect(); clearTimeout(t) } })
</script>

<div data-top role="navigation" aria-label="Top bar">
  <div role="group" class="tabs tab-capsule" aria-label="Tabs" bind:this={wrap}>
    <i class="lens" style:left="{lens.x}px" style:width="{lens.w}px" style:opacity={lens.on ? 1 : 0}></i>
    {#each TABS as tb, i (tb.id)}
      <button class="tab plain" data-tour={"tab-" + tb.id} data-entry={app.tab === tb.id ? "" : undefined} class:act={app.tab === tb.id} data-f bind:this={els[i]} onclick={() => setTab(tb.id)}>{tb.id === 'apps' ? tr('All apps') : t('tab.' + tb.id)}</button>
    {/each}
  </div>
  <div class="right tab-capsule">
    <button class="rb plain" data-tour="search" data-f aria-label={t('search')} onclick={openFind}><Icon name="search" size={26} /></button>
    <button class="rb plain" data-tour="settings" data-f aria-label={t('settings')} onclick={() => openOv('settings')}><Icon name="gear" size={26} /></button>
    <button class="rb plain" data-f aria-label="Captures" onclick={() => setTab('captures')}><Icon name="camera" size={26} /></button>
    <button class="rb plain" data-f aria-label={t('scan')} onclick={() => openOv('scan')}><Icon name="plus" size={26} /></button>
    <button class="rb plain" data-f aria-label={t('desktop')} title={t('desktop')} onclick={toDesktop}><Icon name="desktop" size={26} /></button>
    {#if dndActive()}<span class="moon" role="img" aria-label={tr('Do not disturb is on')} title={tr('Do not disturb is on')}><Icon name="moon" size={24} /></span>{/if}
    {#if app.offline}<span class="off">{t('offline')}</span>{/if}
    {#if handheld() && st.battery}<span class="bat" class:low={st.battery.pct <= 20 && !st.battery.charging} title={t('System battery')}><i class="cell"><b style:width="{st.battery.pct}%"></b></i>{st.battery.pct}%{#if st.battery.charging}<em aria-label={t('Charging')}>+</em>{/if}</span>{/if}
    <span class="clock">{clock}</span>
    <button class="av plain" data-tour="avatar" data-f aria-label={t('who')} onclick={() => openOv('who')}><Avatar id={profile()?.id} name={profile()?.name ?? ''} /></button>
  </div>
</div>

<style>
  [data-top] { position: absolute; top: 28px; left: 0; right: 0; height: 80px; padding: 0 96px; display: flex; justify-content: space-between; align-items: center; z-index: 30; animation: drop 0.7s var(--ease) both; }
  .tabs { display: flex; gap: 4px; padding: 6px; border-radius: 44px; height: 76px; align-items: center; position: relative; }
  .lens { position: absolute; top: 6px; bottom: 6px; border-radius: 34px; background: linear-gradient(180deg, rgba(255, 255, 255, 0.28), rgba(255, 255, 255, 0.12)); box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.45), 0 6px 20px rgba(0, 0, 0, 0.25); transition: left 0.5s var(--ease), width 0.5s var(--ease), opacity 0.3s; }
  .tab { position: relative; height: 64px; padding: 0 30px; border-radius: 32px; font-size: 1.5rem; font-weight: 520; color: var(--dim); transition: color 0.25s, background 0.25s, box-shadow 0.25s, transform 0.28s var(--ease); }
  .tab.act { color: var(--ink); font-weight: 680; }
  .tab { position: relative; z-index: 1; }
  .tab:focus { background: #fff; color: #0a0c14; box-shadow: 0 8px 30px rgba(0, 0, 0, 0.3); transform: scale(1.04); }
  .right { display: flex; align-items: center; gap: 4px; padding: 6px 10px 6px 12px; border-radius: 44px; height: 76px; }
  .rb { width: 64px; height: 64px; border-radius: 50%; display: grid; place-items: center; color: var(--ink); }
  .rb:focus { background: #fff; color: #0a0c14; transform: scale(1.06); }
  .clock { font-size: 1.5rem; font-weight: 560; letter-spacing: 0.02em; padding: 0 20px 0 12px; font-variant-numeric: tabular-nums; }
  .bat { display: flex; align-items: center; gap: 8px; font-size: 1.15rem; font-weight: 600; font-variant-numeric: tabular-nums; padding: 0 8px; color: var(--ink); }
  .bat .cell { position: relative; width: 30px; height: 15px; border-radius: 4px; border: 2px solid currentColor; opacity: 0.9; }
  .bat .cell::after { content: ''; position: absolute; right: -5px; top: 3px; width: 3px; height: 5px; border-radius: 0 2px 2px 0; background: currentColor; }
  .bat .cell b { position: absolute; left: 1px; top: 1px; bottom: 1px; border-radius: 2px; background: currentColor; }
  .bat.low { color: var(--lg-warn, #ffc27a); }
  .bat em { font-style: normal; opacity: 0.8; }
  .moon { display: grid; place-items: center; width: 40px; height: 40px; color: var(--dim); }
  .off { font-size: 0.9rem; font-weight: 650; padding: 5px 12px; border-radius: 14px; background: rgba(255, 180, 80, 0.2); color: #ffd08a; margin-right: 6px; }
  .av { position: relative; overflow: hidden; width: 56px; height: 56px; border-radius: 50%; display: grid; place-items: center; font-weight: 750; font-size: 1.3rem; color: #0a0c14; border: 2px solid rgba(255, 255, 255, 0.3); }
  .av:focus { box-shadow: 0 0 0 3px #fff, 0 0 30px color-mix(in srgb, var(--ac) 50%, transparent); transform: scale(1.08); }
</style>
