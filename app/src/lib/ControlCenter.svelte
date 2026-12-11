<script lang="ts">
  import Icon from './Icon.svelte'
  import Row from './Row.svelte'
  import { app, closeOv, openOv, gs, setG, pv, setP, toast, profile, pbool, capture, markQuit, toDesktop } from './state.svelte'
  import { api } from './api'
  import { backHandlers } from './nav'
  import { t } from './i18n'
  import { MUSIC_PACKS } from './music'
  import { pairs } from './Opt'
  import { onDestroy } from 'svelte'
  import type { Reading, Friend } from './api'
  import { party } from './playing.svelte'

  const ALL = [
    { id: 'switcher', icon: 'library', l: 'Switcher' }, { id: 'notes', icon: 'bell', l: 'Notifications' }, { id: 'downloads', icon: 'download', l: 'Downloads' },
    { id: 'music', icon: 'note', l: 'Music' }, { id: 'sound', icon: 'volume', l: 'Sound', fixed: true }, { id: 'network', icon: 'wifi', l: 'Network' },
    { id: 'bluetooth', icon: 'bluetooth', l: 'Bluetooth' }, { id: 'controller', icon: 'pad', l: 'Controller' }, { id: 'perf', icon: 'gauge', l: 'Performance' },
    { id: 'access', icon: 'eye', l: 'Accessibility' }, { id: 'friends', icon: 'users', l: 'Friends' }, { id: 'party', icon: 'sofa', l: 'Party' }, { id: 'profile', icon: 'user', l: 'Profile', fixed: true }, { id: 'power', icon: 'power', l: 'Power', fixed: true },
  ]
  const hidden = $derived((gs('cc_hidden', 'access').split(',').filter(Boolean)))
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
  let dockEl: HTMLElement | undefined = $state()
  let anchor = $state(0)
  function tile(id: string, e?: Event) {
    if (open === id) { open = ''; return }
    open = id
    const b = (e?.currentTarget as HTMLElement | null)?.getBoundingClientRect(), d = dockEl?.getBoundingClientRect()
    if (b && d) anchor = (b.left + b.width / 2 - d.left) / (d.width / dockEl!.offsetWidth)
  }
  function options() { if (app.cc.edit) return; app.cc.edit = true; open = '' }
  async function closeGame() { if (!running) return; markQuit(running.game); closeOv('control'); await api.quitGame(running.game); toast('Asked the game to close. It is forced after about 10 seconds if it does not.') }
  let armed = $state('')
  let armT: ReturnType<typeof setTimeout> | undefined
  /** Power actions need a second press so a stray click cannot shut the machine down. */
  async function sys(what: string, label: string) {
    if (armed !== what) { armed = what; clearTimeout(armT); armT = setTimeout(() => (armed = ''), 4000); toast('Press ' + label + ' again to confirm.', 2500); return }
    armed = ''
    if (what === 'desktop') { toDesktop(); return }
    if (!app.native) { toast(label + ' works in the Obsydyn app, not in this browser view'); return }
    await api.power(what)
  }
  const ago = (t: number) => { const m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'Just now' : m < 60 ? m + ' min ago' : Math.round(m / 60) + ' h ago' }
  // live readings while the Performance panel is open
  let rd = $state<Reading | null>(null)
  let rdT: ReturnType<typeof setInterval> | undefined
  $effect(() => { clearInterval(rdT); if (open === 'perf') { const f = () => api.sensors().then(r => (rd = r)).catch(() => {}); f(); rdT = setInterval(f, 1500) } return () => clearInterval(rdT) })
  onDestroy(() => clearInterval(rdT))
  const pc = (v: number | null) => (v === null ? '–' : Math.round(v) + '%')
  const deg = (v: number | null) => (v === null ? '–' : Math.round(v) + '°C')
  // Steam friends, when a Steam Web API key is set
  let fr = $state<Friend[] | null>(null)
  let frErr = $state('')
  $effect(() => {
    if (open !== 'friends') return
    const key = gs('steam_key')
    if (!key && app.native) { frErr = 'Add your Steam Web API key in Settings, Accounts to see your friends.'; return }
    frErr = ''
    api.steamMe().then(me => (me || !app.native ? api.steamFriends(key, me ?? '') : Promise.reject('No Steam account found on this PC'))).then(f => (fr = f)).catch(e => (frErr = String(e)))
  })
  async function recordThat() { try { await api.recordThat(); toast('Saved the last moments as a clip (Windows Game Bar). Background recording must be on in Windows settings, Gaming, Captures.', 7000) } catch (e) { toast(String(e)) } }
  function vol(k: string, d: number) { return parseFloat(pv(k, String(d))) }
  function back() { if (open) open = ''; else if (app.cc.edit) app.cc.edit = false; else closeOv('control') }
  $effect(() => { backHandlers.control = back; return () => { delete backHandlers.control } })
  $effect(() => { if (!app.ov.includes('control')) { app.cc.edit = false } })
</script>

<div class="cc" data-ov>
  <button class="scrim" tabindex="-1" aria-label="Close" onclick={() => closeOv('control')}></button>
  <div class="dock" bind:this={dockEl}>
    {#if open && !app.cc.edit}
      <div class="pane glass" class:slim={open === 'power'} style:--ax="{anchor}px" style:--hw="{open === 'power' ? 220 : 380}px">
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
          <div class="h3">Music</div>
          <Row label="Background music" kind="cycle" value={pv('music_pack', 'theme')} options={pairs(MUSIC_PACKS.map(p => [p[0], p[1]]))} onchange={v => setP('music_pack', String(v))} />
          <Row label="Music volume" kind="slider" pct={vol('vol_music', 0.35)} onchange={v => setP('vol_music', String(v))} />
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
          {#if rd}
            <div class="meters">
              <div class="m"><small>CPU</small><b>{pc(rd.cpu)}</b><span>{rd.cpu_temp === null ? 'Temperature not given by the system' : deg(rd.cpu_temp)}</span></div>
              <div class="m"><small>GPU</small><b>{pc(rd.gpu)}</b><span>{rd.gpu === null ? 'No reading' : deg(rd.gpu_temp)}</span></div>
              <div class="m"><small>Memory</small><b>{(rd.mem_used / 1e9).toFixed(1)} GB</b><span>of {(rd.mem_total / 1e9).toFixed(0)} GB</span></div>
            </div>
            {#if rd.gpu_name}<div class="note">{rd.gpu_name}. A game's own frame rate shows with Steam's overlay or MangoHud; Obsydyn shows its own.</div>{/if}
          {/if}
        {:else if open === 'friends'}
          <div class="h3">Friends</div>
          {#if frErr}<div class="note">{frErr}</div>
          {:else if !fr}<div class="note">Asking Steam…</div>
          {:else if !fr.length}<div class="note">No friends on this Steam account yet.</div>
          {:else}
            <div class="fl">
              {#each fr.slice(0, 30) as f (f.id)}
                <button class="fr plain" data-f onclick={() => api.openUrl('steam://friends/message/' + f.id).catch(e => toast(String(e)))}>
                  <span class="av">{#if f.avatar}<img src={f.avatar} alt="" />{:else}{f.name[0]}{/if}<i class="dot {f.state}"></i></span>
                  <span class="fn"><b>{f.name}</b><small>{f.state === 'playing' ? 'Playing ' + f.game : f.state[0].toUpperCase() + f.state.slice(1)}</small></span>
                </button>
              {/each}
            </div>
          {/if}
        {:else if open === 'party'}
          <div class="h3">Party mode</div>
          <Row label="Party mode" desc="Home shows only games for playing together on one screen: couch co-op and split screen" kind="toggle" on={party()} onchange={v => { setG('party', String(v)); toast(v ? 'Party mode on' : 'Party mode off') }} />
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
          <div class="plist">
            {#each [['desktop', 'desktop', 'Switch to desktop'], ['sleep', 'moon', 'Sleep'], ['restart', 'refresh', 'Restart'], ['exit', 'left', 'Exit Obsydyn'], ['shutdown', 'power', 'Turn off']] as p, i}
              <button class="lrow" class:armed={armed === p[0]} class:danger={p[0] === 'shutdown'} data-f data-default={i === 1 ? '' : undefined} onclick={() => sys(p[0], p[2])}>
                <span class="li"><Icon name={p[1]} size={26} /></span>
                <span class="lt">{p[2]}{#if armed === p[0]}<small>Press again to confirm</small>{/if}</span>
              </button>
            {/each}
          </div>
        {/if}
      </div>
    {/if}

    <div class="bar-dock">
      {#if running && rg && !app.cc.edit}
        <button class="tile close" data-f onclick={closeGame}><Icon name="x" size={34} /><span>{t('quit')}</span></button>
        <button class="tile" data-f onclick={() => capture()}><Icon name="camera" size={34} /><span>Screenshot</span></button>
        {#if app.platform !== 'linux'}<button class="tile" data-f onclick={recordThat}><Icon name="rec" size={34} /><span>Record that</span></button>{/if}
        <i class="sep"></i>
      {/if}
      {#each tiles as x (x.id)}
        <div class="slot">
          <button class="tile" class:on={open === x.id} class:off={app.cc.edit && hidden.includes(x.id)} data-f data-default={x.id === 'sound' ? '' : undefined} onclick={e => (app.cc.edit ? (x.fixed ? 0 : toggleHide(x.id)) : tile(x.id, e))} onoptions={() => options()}>
            <Icon name={x.icon} size={34} /><span>{x.l}</span>
          </button>
          {#if app.cc.edit}
            <div class="mv"><button data-f class="mb" aria-label={t('cc.left')} onclick={() => move(x.id, -1)}><Icon name="left" size={18} /></button><button data-f class="mb" aria-label={t('cc.right')} onclick={() => move(x.id, 1)}><Icon name="right" size={18} /></button></div>
            {#if !x.fixed}<span class="eye">{hidden.includes(x.id) ? 'Hidden' : 'Shown'}</span>{/if}
          {/if}
        </div>
      {/each}
      <i class="sep"></i>
      {#if !app.cc.edit}<button class="tile" data-f onclick={toDesktop}><Icon name="desktop" size={34} /><span>{t('desktop')}</span></button>{/if}
      <button class="tile" data-f onclick={() => { app.cc.edit = !app.cc.edit; open = '' }}><Icon name="sliders" size={34} /><span>{app.cc.edit ? t('done') : 'Edit'}</span></button>
    </div>
  </div>
</div>

<style>
  .cc { position: absolute; inset: 0; z-index: 60; animation: in 0.3s var(--ease); }
  @keyframes in { from { opacity: 0; } }
  .scrim { position: absolute; inset: 0; background: radial-gradient(120% 80% at 50% 100%, rgba(6, 8, 16, 0.96), rgba(6, 8, 16, 0.7) 50%, rgba(6, 8, 16, 0.35)); backdrop-filter: blur(14px) saturate(1.3); border: 0; cursor: default; }
  .dock { position: absolute; left: 50%; bottom: 24px; transform: translateX(-50%); display: flex; flex-direction: column; align-items: center; pointer-events: none; }
  .dock > * { pointer-events: auto; }
  .bar-dock { display: flex; gap: 22px; align-items: flex-start; animation: up 0.5s var(--ease); padding-bottom: 38px; }
  @keyframes up { from { transform: translateY(40px); opacity: 0; } }
  .slot { display: flex; flex-direction: column; align-items: center; gap: 8px; position: relative; }
  .tile { position: relative; width: 92px; height: 92px; border-radius: 50%; display: grid; place-items: center; background: rgba(255, 255, 255, 0.1); backdrop-filter: blur(24px) saturate(1.5); border: 1px solid rgba(255, 255, 255, 0.14); box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.2); transition: transform 0.3s var(--ease), background 0.25s, box-shadow 0.3s; color: var(--ink); }
  .tile span { position: absolute; top: calc(100% + 12px); left: 50%; transform: translateX(-50%) translateY(-4px); white-space: nowrap; font-size: 1.05rem; font-weight: 650; opacity: 0; transition: opacity 0.2s, transform 0.3s var(--ease); pointer-events: none; text-shadow: 0 2px 12px rgba(0, 0, 0, 0.6); }
  .tile:focus { background: rgba(255, 255, 255, 0.24); transform: scale(1.22); box-shadow: 0 0 0 4px #fff, 0 18px 44px rgba(0, 0, 0, 0.5); z-index: 3; }
  .tile:focus span { opacity: 1; transform: translateX(-50%) translateY(0) scale(0.82); }
  @media (hover: hover) {
    .tile:hover:not(:focus) { background: rgba(255, 255, 255, 0.18); transform: translateY(-6px) scale(1.1); box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.3), 0 14px 34px rgba(0, 0, 0, 0.45); z-index: 2; }
    .tile:hover span { opacity: 1; transform: translateX(-50%) translateY(0) scale(0.9); }
  }
  .tile.on { background: rgba(255, 255, 255, 0.22); }
  .tile.on::after { content: ''; position: absolute; bottom: -20px; width: 7px; height: 7px; border-radius: 50%; background: #fff; }
  .tile.off { opacity: 0.4; }
  .tile.close { background: rgba(255, 80, 80, 0.3); }
  .sep { width: 2px; height: 64px; background: rgba(255, 255, 255, 0.18); align-self: center; margin: 0 6px; border-radius: 2px; }
  .mv { display: flex; gap: 6px; margin-top: 14px; }
  .mb { width: 52px; height: 36px; border-radius: 14px; background: rgba(255, 255, 255, 0.1); display: grid; place-items: center; }
  .mb:focus { background: #fff; color: #0a0c14; }
  .eye { font-size: 0.8125rem; color: var(--dim); font-weight: 650; }
  .pane { position: absolute; bottom: 118px; left: clamp(var(--hw), var(--ax), calc(100% - var(--hw))); transform: translateX(-50%); width: 760px; border-radius: 34px; padding: 28px 32px; display: flex; flex-direction: column; gap: 12px; animation: pop 0.4s var(--ease); background: rgba(24, 28, 46, 0.62); backdrop-filter: blur(48px) saturate(1.7); box-shadow: 0 30px 80px rgba(0, 0, 0, 0.55), inset 0 1px 0 rgba(255, 255, 255, 0.22); }
  .pane.slim { width: 440px; padding: 14px; }
  @keyframes pop { from { opacity: 0; transform: translateX(-50%) translateY(26px) scale(0.96); } }
  .h3 { font-size: 1.5rem; font-weight: 700; margin-bottom: 4px; }
  .note { font-size: 1rem; color: var(--dim); line-height: 1.45; margin: 6px 4px; max-width: 560px; }
  .item { display: flex; align-items: center; gap: 18px; font-size: 1.25rem; font-weight: 600; }
  .item .tx { flex: 1; display: flex; flex-direction: column; gap: 2px; }
  .item small { font-size: 1rem; color: var(--dim); font-weight: 500; }
  .mini { width: 46px; height: 46px; border-radius: 50%; background: rgba(255, 255, 255, 0.12); display: grid; place-items: center; }
  .acts { display: flex; gap: 12px; flex-wrap: wrap; }
  .plist { display: flex; flex-direction: column; gap: 4px; }
  .lrow { display: flex; align-items: center; gap: 18px; height: 72px; padding: 0 22px 0 14px; border-radius: 22px; font-size: 1.4rem; font-weight: 600; text-align: left; color: var(--ink); transition: background 0.2s, transform 0.25s var(--ease); }
  .li { width: 46px; height: 46px; border-radius: 50%; background: rgba(255, 255, 255, 0.12); display: grid; place-items: center; flex: none; }
  .lt { display: flex; flex-direction: column; }
  .lt small { font-size: 0.95rem; font-weight: 500; opacity: 0.7; }
  .lrow:focus { background: #fff; color: #0a0c14; transform: scale(1.03); box-shadow: 0 14px 36px rgba(0, 0, 0, 0.4); }
  .lrow:focus .li { background: rgba(10, 12, 20, 0.1); }
  .lrow.danger:not(:focus) { color: #ff9a9a; }
  .lrow.armed { background: color-mix(in srgb, var(--ac) 55%, transparent); }
  .lrow.armed:focus { background: #fff; }
  .meters { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; margin-top: 8px; }
  .m { display: flex; flex-direction: column; gap: 2px; padding: 14px 16px; border-radius: 22px; background: rgba(255, 255, 255, 0.06); }
  .m small { font-size: 0.85rem; font-weight: 700; letter-spacing: 0.1em; text-transform: uppercase; color: var(--dim); }
  .m b { font-size: 1.75rem; font-variant-numeric: tabular-nums; }
  .m span { font-size: 0.85rem; color: var(--dim); }
  .fl { display: flex; flex-direction: column; gap: 4px; max-height: 420px; overflow-y: auto; }
  .fr { display: flex; align-items: center; gap: 14px; padding: 8px 12px; border-radius: 20px; text-align: left; }
  .fr:focus { background: #fff; color: #0a0c14; } .fr:focus small { color: rgba(10, 12, 20, 0.6); }
  .av { position: relative; width: 48px; height: 48px; border-radius: 50%; background: rgba(255, 255, 255, 0.12); display: grid; place-items: center; font-weight: 750; flex: none; }
  .av img { width: 100%; height: 100%; border-radius: 50%; object-fit: cover; }
  .dot { position: absolute; right: -1px; bottom: -1px; width: 14px; height: 14px; border-radius: 50%; border: 2px solid #12131a; background: #6b7280; }
  .dot.online { background: #4ade80; } .dot.playing { background: #60a5fa; } .dot.away, .dot.snooze, .dot.busy { background: #fbbf24; }
  .fn { display: flex; flex-direction: column; gap: 1px; } .fn small { color: var(--dim); font-size: 0.9rem; }
</style>
