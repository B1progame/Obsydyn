<script lang="ts">
  import Icon from './Icon.svelte'
  import Row from './Row.svelte'
  import { app, closeOv, openOv, gs, setG, pv, setP, toast, profile, pbool, capture, markQuit } from './state.svelte'
  import { api } from './api'
  import { backHandlers } from './nav'
  import { t } from './i18n'
  import { pairs } from './Opt'

  const ALL = [
    { id: 'switcher', icon: 'library', l: 'Switcher' }, { id: 'notes', icon: 'bell', l: 'Notifications' }, { id: 'downloads', icon: 'download', l: 'Downloads' },
    { id: 'music', icon: 'note', l: 'Music' }, { id: 'sound', icon: 'volume', l: 'Sound', fixed: true }, { id: 'network', icon: 'wifi', l: 'Network' },
    { id: 'bluetooth', icon: 'bluetooth', l: 'Bluetooth' }, { id: 'controller', icon: 'pad', l: 'Controller' }, { id: 'perf', icon: 'gauge', l: 'Performance' },
    { id: 'access', icon: 'eye', l: 'Accessibility' }, { id: 'profile', icon: 'user', l: 'Profile', fixed: true }, { id: 'power', icon: 'power', l: 'Power', fixed: true },
  ]
  const hidden = $derived((gs('cc_hidden', 'access,music').split(',').filter(Boolean)))
  const order = $derived((gs('cc_order', '').split(',').filter(Boolean)))
  const tiles = $derived(
    [...ALL].sort((a, b) => { const ia = order.indexOf(a.id), ib = order.indexOf(b.id); return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) })
      .filter(x => app.cc.edit || x.fixed || !hidden.includes(x.id)),
  )
  let open = $state('')
  const running = $derived(app.running[0])
  const rg = $derived(running ? app.games.find(g => g.id === running.game) : undefined)

  function saveOrder(ids: string[]) { setG('cc_order', ids.join(',')) }
  function move(id: string, d: number) {
    const ids = tiles.map(x => x.id); const i = ids.indexOf(id); const j = i + d
    if (j < 0 || j >= ids.length) return
    ;[ids[i], ids[j]] = [ids[j], ids[i]]; saveOrder(ids)
  }
  function toggleHide(id: string) { const h = new Set(hidden); h.has(id) ? h.delete(id) : h.add(id); setG('cc_hidden', [...h].join(',')) }
  function tile(id: string) {
    if (open === id) open = ''; else open = id
  }
  function options() { if (app.cc.edit) return; app.cc.edit = true; open = '' }
  async function closeGame() { if (!running) return; markQuit(running.game); closeOv('control'); await api.quitGame(running.game); toast('Asked the game to close. It is forced after about 10 seconds if it does not.') }
  let armed = $state('')
  let armT: ReturnType<typeof setTimeout> | undefined
  /** Power actions need a second press so a stray click cannot shut the machine down. */
  async function sys(what: string, label: string) {
    if (armed !== what) { armed = what; clearTimeout(armT); armT = setTimeout(() => (armed = ''), 4000); toast('Press ' + label + ' again to confirm.', 2500); return }
    armed = ''
    if (what === 'desktop') { await api.setFullscreen(false); closeOv('control'); return }
    if (!app.native) { toast(label + ' works in the Obsydyn app, not in this browser view'); return }
    await api.power(what)
  }
  const ago = (t: number) => { const m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'Just now' : m < 60 ? m + ' min ago' : Math.round(m / 60) + ' h ago' }
  function vol(k: string, d: number) { return parseFloat(pv(k, String(d))) }
  function back() { if (open) open = ''; else if (app.cc.edit) app.cc.edit = false; else closeOv('control') }
  $effect(() => { backHandlers.control = back; return () => { delete backHandlers.control } })
  $effect(() => { if (!app.ov.includes('control')) { app.cc.edit = false } })
</script>

<div class="cc" data-ov>
  <button class="scrim" tabindex="-1" aria-label="Close" onclick={() => closeOv('control')}></button>
  <div class="dock">
    {#if open && !app.cc.edit}
      <div class="pane glass">
        {#if open === 'switcher'}
          <div class="h3">Open games and apps</div>
          {#if running && rg}
            <div class="item"><span class="mini"><Icon name="play" size={22} /></span><span class="tx">{rg.title}<small>Running · {Math.floor(running.elapsed_secs / 60)} min</small></span><button class="btn sm" data-f onclick={closeGame}>{t('quit')}</button></div>
          {:else}<div class="muted">Nothing is running.</div>{/if}
        {:else if open === 'notes'}
          <div class="h3">Notifications</div>
          {#each app.notes.slice(0, 6) as n}<div class="item"><span class="mini"><Icon name="bell" size={22} /></span><span class="tx">{n.text}<small>{ago(n.at)}</small></span></div>{:else}<div class="muted">Nothing new. Messages from Obsydyn show up here.</div>{/each}
        {:else if open === 'downloads'}
          <div class="h3">Downloads</div><div class="muted">No downloads. Games install and update through their own store, Steam, Epic or GOG.</div>
        {:else if open === 'music'}
          <div class="h3">Music</div><div class="muted">Calm background music is planned. Interface sounds are in Sound.</div>
        {:else if open === 'sound'}
          <div class="h3">Sound</div>
          <Row label="Main volume" kind="slider" pct={vol('vol_main', 0.8)} onchange={v => setP('vol_main', String(v))} />
          <Row label="Interface sounds" kind="slider" pct={vol('vol_ui', 0.6)} onchange={v => setP('vol_ui', String(v))} />
        {:else if open === 'network'}
          <div class="h3">Network</div>
          <Row label="Wi-Fi" desc={app.native ? 'Managed by your system' : 'Preview'} kind="toggle" on={pbool('wifi', true)} onchange={v => setP('wifi', String(v))} />
          <Row label="Offline mode" desc="Hide things that need the internet" kind="toggle" on={app.offline} onchange={v => (app.offline = !!v)} />
        {:else if open === 'bluetooth'}
          <div class="h3">Bluetooth</div>
          <Row label="Bluetooth" kind="toggle" on={pbool('bt', true)} onchange={v => setP('bt', String(v))} />
          <div class="item"><span class="mini"><Icon name="pad" size={22} /></span><span class="tx">Wireless Controller<small>Connected · 82%</small></span></div>
        {:else if open === 'controller'}
          <div class="h3">Controller</div>
          <div class="item"><span class="mini"><Icon name="pad" size={22} /></span><span class="tx">Player 1<small>{profile()?.name} · 82%</small></span></div>
          <button class="btn sm" data-f onclick={() => { closeOv('control'); app.settingsCat = 'controllers'; openOv('settings') }}>Controller settings</button>
        {:else if open === 'perf'}
          <div class="h3">Performance</div>
          <Row label="FPS counter" kind="toggle" on={pbool('fps', false)} onchange={v => setP('fps', String(v))} />
          <Row label="Stats panel" desc="GPU, CPU and memory" kind="toggle" on={pbool('stats', false)} onchange={v => setP('stats', String(v))} />
        {:else if open === 'access'}
          <div class="h3">Accessibility</div>
          <Row label="Large text" kind="toggle" on={pv('text_scale', '1') !== '1'} onchange={v => setP('text_scale', v ? '1.2' : '1')} />
          <Row label="High contrast" kind="toggle" on={pv('contrast', 'normal') === 'high'} onchange={v => setP('contrast', v ? 'high' : 'normal')} />
          <Row label="Reduce motion" kind="toggle" on={pbool('reduce_motion')} onchange={v => setP('reduce_motion', String(v))} />
        {:else if open === 'profile'}
          <div class="h3">{profile()?.name}</div>
          <div class="acts">
            <button class="btn" data-f onclick={() => { closeOv('control'); openOv('who') }}><Icon name="users" size={22} />Switch profile</button>
            <button class="btn" data-f onclick={() => { closeOv('control'); app.settingsCat = 'profiles'; openOv('settings') }}>Profile settings</button>
          </div>
        {:else if open === 'power'}
          <div class="h3">Power</div>
          <div class="acts">
            <button class="btn" class:armed={armed === 'desktop'} data-f onclick={() => sys('desktop', 'Desktop mode')}><Icon name="desktop" size={22} />{t('desktop')}</button>
            <button class="btn" class:armed={armed === 'sleep'} data-f onclick={() => sys('sleep', 'Sleep')}><Icon name="moon" size={22} />{t('sleep')}</button>
            <button class="btn" class:armed={armed === 'restart'} data-f onclick={() => sys('restart', 'Restart')}><Icon name="refresh" size={22} />{t('restart')}</button>
            <button class="btn" class:armed={armed === 'exit'} data-f onclick={() => sys('exit', 'Exit')}><Icon name="left" size={22} />Exit Obsydyn</button>
            <button class="btn danger" class:armed={armed === 'shutdown'} data-f onclick={() => sys('shutdown', 'Shut down')}><Icon name="power" size={22} />{t('shutdown')}</button>
          </div>
        {/if}
      </div>
    {/if}

    <div class="bar-dock glass">
      {#if running && rg && !app.cc.edit}
        <button class="tile close" data-f onclick={closeGame}><Icon name="x" size={34} /><span>{t('quit')}</span></button>
        <button class="tile" data-f onclick={() => capture('shot')}><Icon name="eye" size={34} /><span>Screenshot</span></button>
        <button class="tile" data-f onclick={() => capture('clip')}><Icon name="play" size={34} /><span>Clip 30 s</span></button>
        <i class="sep"></i>
      {/if}
      {#each tiles as x (x.id)}
        <div class="slot">
          <button class="tile" class:on={open === x.id} class:off={app.cc.edit && hidden.includes(x.id)} data-f data-default={x.id === 'sound' ? '' : undefined} onclick={() => (app.cc.edit ? (x.fixed ? 0 : toggleHide(x.id)) : tile(x.id))} onoptions={() => options()}>
            <Icon name={x.icon} size={34} /><span>{x.l}</span>
          </button>
          {#if app.cc.edit}
            <div class="mv"><button data-f class="mb" aria-label={t('cc.left')} onclick={() => move(x.id, -1)}><Icon name="left" size={18} /></button><button data-f class="mb" aria-label={t('cc.right')} onclick={() => move(x.id, 1)}><Icon name="right" size={18} /></button></div>
            {#if !x.fixed}<span class="eye">{hidden.includes(x.id) ? 'Hidden' : 'Shown'}</span>{/if}
          {/if}
        </div>
      {/each}
      <i class="sep"></i>
      <button class="tile" data-f onclick={() => { app.cc.edit = !app.cc.edit; open = '' }}><Icon name="sliders" size={34} /><span>{app.cc.edit ? t('done') : 'Edit'}</span></button>
    </div>
  </div>
</div>

<style>
  .cc { position: absolute; inset: 0; z-index: 60; animation: in 0.3s var(--ease); }
  @keyframes in { from { opacity: 0; } }
  .scrim { position: absolute; inset: 0; background: linear-gradient(to top, rgba(4, 5, 9, 0.95), rgba(4, 5, 9, 0.72) 45%, rgba(4, 5, 9, 0.35)); border: 0; cursor: default; }
  .dock { position: absolute; left: 0; right: 0; bottom: 150px; display: flex; flex-direction: column; align-items: center; gap: 22px; pointer-events: none; }
  .dock > * { pointer-events: auto; }
  .bar-dock { display: flex; gap: 12px; padding: 16px 20px; border-radius: 44px; align-items: flex-start; animation: up 0.45s var(--ease); }
  @keyframes up { from { transform: translateY(40px); opacity: 0; } }
  .slot { display: flex; flex-direction: column; align-items: center; gap: 8px; }
  .tile { width: 118px; height: 112px; border-radius: 30px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 10px; background: rgba(255, 255, 255, 0.07); font-size: 0.9375rem; font-weight: 650; text-align: center; padding: 0 6px; }
  .tile span { line-height: 1.1; }
  .tile:focus { background: rgba(255, 255, 255, 0.95); color: #0a0c14; transform: translateY(-6px) scale(1.06); }
  .tile.on { background: color-mix(in srgb, var(--ac) 40%, transparent); }
  .tile.off { opacity: 0.4; }
  .tile.close { background: rgba(255, 90, 90, 0.2); }
  .sep { width: 2px; height: 80px; background: var(--line); align-self: center; margin: 0 6px; }
  .mv { display: flex; gap: 6px; }
  .mb { width: 52px; height: 36px; border-radius: 14px; background: rgba(255, 255, 255, 0.1); display: grid; place-items: center; }
  .mb:focus { background: #fff; color: #0a0c14; }
  .eye { font-size: 0.8125rem; color: var(--dim); font-weight: 650; }
  .pane { width: 760px; border-radius: 38px; padding: 28px 32px; display: flex; flex-direction: column; gap: 12px; animation: up 0.35s var(--ease); }
  .h3 { font-size: 1.5rem; font-weight: 700; margin-bottom: 4px; }
  .item { display: flex; align-items: center; gap: 18px; font-size: 1.25rem; font-weight: 600; }
  .item .tx { flex: 1; display: flex; flex-direction: column; gap: 2px; }
  .item small { font-size: 1rem; color: var(--dim); font-weight: 500; }
  .mini { width: 46px; height: 46px; border-radius: 14px; background: rgba(255, 255, 255, 0.1); display: grid; place-items: center; }
  .acts { display: flex; gap: 12px; flex-wrap: wrap; }
  .btn.armed { background: #fff; color: #0a0c14; box-shadow: 0 0 0 3px rgba(255, 255, 255, 0.5); }
</style>
