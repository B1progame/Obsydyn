<script lang="ts">
  // The control center: plain grey icons lying along the bottom edge, and one light that moves
  // between them. Where the light stands, the icon is lit and its name shows above. Order and
  // behaviour follow what console players know: A opens, B goes back, Options rearranges.
  import Icon from './Icon.svelte'
  import { tf, tr } from './lang.svelte'
  import Row from './Row.svelte'
  import Art from './Art.svelte'
  import Avatar from './Avatar.svelte'
  import { app, closeOv, openOv, gs, gbool, setG, pv, setP, toast, profile, pbool, capture, markQuit, toDesktop, topRow, playGame, showHelper, lastPlayedText, installUpdate } from './state.svelte'
  import { api, type AudioInfo, type Reading, type Friend, type ClipStatus } from './api'
  import FriendsStrip from './FriendsStrip.svelte'
  import { openWiki, recentPages } from './wikidata.svelte'
  import { showcase, nextEasiest, loadTrophies, tierOf } from './trophies.svelte'
  import Cup from './Cup.svelte'
  import { backHandlers, focusEl } from './nav'
  import { t } from './i18n'
  import { MUSIC_PACKS } from './music'
  import { pairs } from './Opt'
  import { onDestroy, onMount, tick } from 'svelte'
  import { party } from './playing.svelte'
  import { pads, net, watchDevices } from './devices.svelte'
  import { fx } from './padfx.svelte'
  import { seatOf, playerNumber, leave } from './players.svelte'
  import ProgressBar from './ProgressBar.svelte'
  import PerfPane from './PerfPane.svelte'
  import Presets from './Presets.svelte'
  import { resumeGame } from './start.svelte'
  import { rows, detail, openCount, totalSpeed, speedText, STORE_NAME } from './dl.svelte'

  type Item = { id: string; icon: string; l: string; fixed?: boolean }
  const ALL: Item[] = [
    { id: 'home', icon: 'home', l: 'Home', fixed: true }, { id: 'switcher', icon: 'library', l: 'Switcher' }, { id: 'help', icon: 'book', l: 'Game help' }, { id: 'resume', icon: 'play', l: 'Quick Resume' }, { id: 'notes', icon: 'bell', l: 'Notifications' },
    { id: 'friends', icon: 'users', l: 'Friends' }, { id: 'music', icon: 'note', l: 'Music' }, { id: 'downloads', icon: 'download', l: 'Downloads' },
    { id: 'network', icon: 'wifi', l: 'Network' }, { id: 'sound', icon: 'volume', l: 'Sound', fixed: true }, { id: 'controller', icon: 'pad', l: 'Controllers' },
    { id: 'perf', icon: 'gauge', l: 'Performance' }, { id: 'presets', icon: 'tv', l: 'Presets' }, { id: 'party', icon: 'sofa', l: 'Party mode' }, { id: 'access', icon: 'eye', l: 'Accessibility' },
    { id: 'profile', icon: 'user', l: 'Profile', fixed: true }, { id: 'power', icon: 'power', l: 'Power', fixed: true },
  ]
  const hidden = $derived(gs('cc_hidden', 'access').split(',').filter(Boolean))
  const order = $derived(gs('cc_order2', '').split(',').filter(Boolean))
  // an icon the saved order does not know yet keeps its usual place
  const place = (id: string) => { const i = order.indexOf(id); return i < 0 ? ALL.findIndex(a => a.id === id) : i }
  const sorted = $derived([...ALL].sort((a, b) => place(a.id) - place(b.id)))
  // Game help only shows while a game runs
  const tiles = $derived(sorted.filter(i => (i.fixed || !hidden.includes(i.id)) && (i.id !== 'help' || !!app.running.length)))
  const off = $derived(sorted.filter(i => !i.fixed && hidden.includes(i.id)))
  const item = (id: string) => ALL.find(a => a.id === id)

  let open = $state('')
  let cur = $state('home')
  let held = $state('')
  const edit = $derived(app.cc.edit)
  const running = $derived(app.running[0])
  const rg = $derived(running ? app.games.find(g => g.id === running.game) : undefined)
  const last = $derived(running ? undefined : topRow().find(g => lastPlayedText(g)))
  // Quick Resume: what runs now, then the games played last; three at most
  const quick = $derived([...(rg ? [rg] : []), ...topRow().filter(g => g.id !== rg?.id && lastPlayedText(g))].slice(0, 3))
  const news = $derived(app.notes.filter(n => n.at > app.notesSeen).length)

  // ---- the light ----
  let rail: HTMLElement | undefined = $state()
  let x = $state(960)
  let lit = $state(false)
  let inRail = $state(true)
  const at = $derived(tiles.findIndex(i => i.id === cur))
  const btn = (id: string) => rail?.querySelector<HTMLElement>(`[data-cc="${id}"]`)
  // an open panel stands over the icon it belongs to, wherever the light goes
  let paneX = $state(960)
  const middle = (b: HTMLElement) => 960 - rail!.offsetWidth / 2 + b.offsetLeft + b.offsetWidth / 2
  function shine() { const b = btn(cur); if (b && rail) x = middle(b) }
  $effect(() => { tiles; cur; tick().then(shine) })
  onMount(() => {
    cur = running && tiles.some(i => i.id === 'switcher') ? 'switcher' : 'home'
    shine(); requestAnimationFrame(() => (lit = true))
    return watchDevices()
  })
  function lightTo(id: string) {
    cur = id; inRail = true
    // with keys or a controller, walking on puts the open panel away; the mouse only passes by
    if (open && open !== id && app.input !== 'mouse') open = ''
  }
  // a window without the system's focus gets no focus events, but a controller still moves there
  function follow(el: HTMLElement) { if (el.dataset?.cc) lightTo(el.dataset.cc); else if (el.closest?.('.cc')) { inRail = false; if (open && el.closest('.pane')) cur = open } }
  $effect(() => { const h = (e: Event) => follow((e as CustomEvent).detail); window.addEventListener('obs-focus', h); return () => window.removeEventListener('obs-focus', h) })
  /** How much of the light reaches an icon: full where it stands, fading with distance. */
  const glow = (i: number) => [1, 0.66, 0.52, 0.46][Math.min(3, Math.abs(i - at))]

  async function press(i: Item) {
    if (edit) { pick(i.id); return }
    if (i.id === 'home') { closeOv('control'); app.detailFor = null; app.tab = 'home'; return }
    if (open === i.id) { open = ''; return }
    const b = btn(i.id); if (b) paneX = middle(b)
    open = i.id; cur = i.id
    if (i.id === 'notes') app.notesSeen = Date.now()
    if (app.input === 'mouse') return
    await tick()
    const first = document.querySelector<HTMLElement>('.cc .pane [data-default]') ?? document.querySelector<HTMLElement>('.cc .pane [data-f]')
    if (first) focusEl(first)
  }
  function shut() { const id = open; open = ''; tick().then(() => focusEl(btn(id))) }

  // ---- rearranging: A picks an icon up, left and right carry it, A puts it down ----
  const save = (ids: string[]) => setG('cc_order2', [...ids, ...sorted.map(a => a.id).filter(id => !ids.includes(id))].join(','))
  async function pick(id: string) {
    if (held && held !== id) {
      const ids = tiles.map(i => i.id), to = ids.indexOf(id), put = held
      ids.splice(ids.indexOf(put), 1); ids.splice(to, 0, put)
      held = ''; save(ids); id = put
    } else held = held === id ? '' : id
    await tick(); focusEl(btn(id)); shine()
  }
  async function carry(d: number) {
    const id = held, ids = tiles.map(i => i.id), i = ids.indexOf(id), j = i + d
    if (i < 0 || j < 0 || j >= ids.length) return
    ;[ids[i], ids[j]] = [ids[j], ids[i]]; save(ids)
    await tick(); focusEl(btn(id)); shine()
  }
  async function hide(id: string) {
    const n = tiles[Math.max(0, tiles.findIndex(i => i.id === id) - 1)]
    const next = n.id === id ? tiles[1].id : n.id
    held = ''; setG('cc_hidden', [...hidden, id].join(',')); cur = next
    await tick(); focusEl(btn(next))
  }
  async function show(id: string) { setG('cc_hidden', hidden.filter(h => h !== id).join(',')); await tick(); focusEl(btn(id)) }
  function setEdit(on: boolean) { app.cc.edit = on; open = ''; held = ''; tick().then(() => focusEl(btn(cur))) }

  async function closeGame() { if (!running) return; markQuit(running.game); closeOv('control'); await api.quitGame(running.game); toast('Asked the game to close. It is forced after about 10 seconds if it does not.') }
  let armed = $state('')
  let armT: ReturnType<typeof setTimeout> | undefined
  /** Power actions need a second press so a stray click cannot shut the machine down. */
  async function sys(what: string, label: string) {
    if (armed !== what) { armed = what; clearTimeout(armT); armT = setTimeout(() => (armed = ''), 4000); toast(tf('Press {0} again to confirm.', label), 2500); return }
    armed = ''
    if (what === 'desktop') { toDesktop(); return }
    if (!app.native) { toast(label + ' works in the Obsydyn app, not in this browser view'); return }
    if (what === 'update') { closeOv('control'); installUpdate(); return }
    await api.power(what)
  }
  const ago = (t: number) => { const m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'Just now' : m < 60 ? m + ' min ago' : Math.round(m / 60) + ' h ago' }
  // the system's own volume, the same one as in the taskbar
  let aud = $state<AudioInfo | null>(null)
  let volT: ReturnType<typeof setTimeout> | undefined
  $effect(() => { if (open === 'sound') api.audioInfo().then(a => (aud = a)).catch(() => {}) })
  function sysVol(v: number) { if (!aud) return; aud.volume = v; clearTimeout(volT); volT = setTimeout(() => api.setVolume(v).catch(() => {}), 60) }
  function output(id: string) { if (!aud) return; aud.outputs = aud.outputs.map(o => [o[0], o[1], o[0] === id]); api.setAudioOutput(id).catch(e => toast(String(e))) }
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
  // the last 30 seconds: Game Bar on Windows, gpu-screen-recorder on Linux
  let clipSt = $state<ClipStatus | null>(null)
  async function recordThat() {
    try {
      if (app.platform !== 'linux') { await api.recordThat(); toast('Saved the last moments as a clip (Windows Game Bar). Background recording must be on in Windows settings, Gaming, Captures.', 7000); return }
      const st = await api.clipStatus()
      if (!st.installed) { clipSt = st; open = 'clip'; return }
      if (!st.running) { await api.clipStart(); toast('Recording started. From now on the last 30 seconds can be saved. Press again to save.', 6000); return }
      const f = await api.clipSave()
      toast('Saved the last 30 seconds' + (f ? ': ' + f.split('/').pop() : ''), 5000)
    } catch (e) { toast(String(e), 6000) }
  }
  // X on the control center's start screen saves the last 30 seconds while a game runs
  $effect(() => { const h = () => { if (running && !open && !edit && app.input === 'pad') recordThat() }; window.addEventListener('obs-pad-x', h); return () => window.removeEventListener('obs-pad-x', h) })
  // Game help: quick searches in the wiki of the running game
  const HELP: [string, string][] = [['Tips and tricks', 'tips'], ['Walkthrough', 'walkthrough'], ['Controls', 'controls'], ['Bosses and enemies', 'boss'], ['Secrets', 'secrets']]
  const helpOpen = (query?: string, start?: string) => { if (!rg) return; closeOv('control'); openWiki(rg, 'fan', { query, start }) }
  const helpNext = $derived(rg ? nextEasiest(3, rg.id) : [])
  $effect(() => { if (open === 'help' || open === 'profile') loadTrophies() })
  const pins = $derived(open === 'profile' ? showcase() : [])
  function vol(k: string, d: number) { return parseFloat(pv(k, String(d))) }
  const pack = $derived(MUSIC_PACKS.find(p => p[0] === pv('music_pack', 'aurora'))?.[1] ?? '')
  /** The one thing worth knowing about an icon, shown next to its name. */
  const info = (id: string) => id === 'network' ? (app.offline ? 'Offline mode' : net.online ? 'Connected' : 'No connection')
    : id === 'controller' ? (pads.list.length ? `${pads.list.length} connected` : 'None connected')
    : id === 'music' ? pack
    : id === 'notes' ? (pbool('dnd') ? 'Do not disturb' : news ? `${news} new` : '')
    : id === 'downloads' ? (totalSpeed() > 0 ? speedText(totalSpeed()) : openCount() ? openCount() + ' in the queue' : '')
    : id === 'switcher' ? (rg?.title ?? '')
    : id === 'party' ? (party() ? 'On' : 'Off')
    : id === 'profile' ? (profile()?.name ?? '') : ''
  function settings(cat: string) { closeOv('control'); app.settingsCat = cat; openOv('settings') }
  function back() { if (held) held = ''; else if (open) shut(); else if (app.cc.edit) setEdit(false); else closeOv('control') }
  $effect(() => { backHandlers.control = back; return () => { delete backHandlers.control } })
  onDestroy(() => { app.cc.edit = false })
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="cc" data-ov onoptions={() => { if (!held) setEdit(!edit) }} onfocusin={e => follow(e.target as HTMLElement)}>
  <button class="scrim" tabindex="-1" aria-label="Close" onclick={() => closeOv('control')}></button>

  {#if edit}
    <div class="edit">
      <div class="et">{held ? `Moving ${item(held)?.l}` : 'Arrange your control center'}</div>
      <div class="es">{held ? 'Left and right to move it, select to put it down.' : 'Select an icon below to move or hide it.'}</div>
      <div class="eacts">
        {#if held}
          {#if !item(held)?.fixed}<button class="lg-pill lg-float sm" data-f onclick={() => hide(held)}>Hide {item(held)?.l}</button>{/if}
        {:else}
          {#each off as i (i.id)}<button class="lg-pill lg-float sm" data-f onclick={() => show(i.id)}><Icon name={i.icon} size={22} />Show {i.l}</button>{/each}
          <button class="lg-pill lg-float sm pri" data-f onclick={() => setEdit(false)}>{t('done')}</button>
        {/if}
      </div>
    </div>
  {:else if open}
    {#key open}
      <div class="pane lg" onpointerenter={() => (cur = open)} class:slim={open === 'power'} style:left="clamp({open === 'power' ? 260 : 390}px, {paneX}px, {open === 'power' ? 1660 : 1530}px)">
        {#if open === 'switcher'}
          <div class="h3">Switcher</div>
          {#if running && rg}
            <div class="now"><div class="cover"><Art g={rg} /></div><div class="tx"><b>{rg.title}</b><small>{running.starting ? tr('Starting. Waiting for the game to open') : tf('Playing for {0} min', Math.floor(running.elapsed_secs / 60))}</small></div></div>
            <button class="lg-pill sm" data-f onclick={closeGame}>{t('quit')}</button>
          {:else}
            <div class="muted">Nothing is running. Start one of your games:</div>
            {#each topRow().slice(0, 4) as g (g.id)}
              <button class="lrow lg-inset quiet" data-f onclick={() => { closeOv('control'); playGame(g) }}><span class="cover s"><Art {g} /></span><span class="lt">{g.title}{#if lastPlayedText(g)}<small>{lastPlayedText(g)}</small>{/if}</span></button>
            {/each}
          {/if}
        {:else if open === 'resume'}
          <div class="h3">Quick Resume</div>
          {#each quick as g, i (g.id)}
            <button class="lrow lg-inset quiet" data-f data-default={i === 0 ? '' : undefined} onclick={() => { closeOv('control'); resumeGame(g) }}><span class="cover s"><Art {g} /></span><span class="lt">{g.title}<small>{g.id === running?.game ? tf('Running for {0} min. Back to the game', Math.floor(running.elapsed_secs / 60)) : lastPlayedText(g)}</small></span></button>
          {:else}<div class="muted">Play a game and it shows up here, one press from where you left off.</div>{/each}
        {:else if open === 'notes'}
          <div class="h3">Notifications</div>
          <Row label="Do not disturb" desc="No trophy cards over your games. They still show up here." kind="toggle" on={pbool('dnd')} onchange={v => setP('dnd', String(v))} />
          {#each app.notes.slice(0, 6) as n}<div class="item lg-inset quiet"><span class="tx">{n.text}<small>{ago(n.at)}</small></span></div>{:else}<div class="muted">Nothing new. Messages from Obsydyn show up here.</div>{/each}
        {:else if open === 'downloads'}
          <div class="h3">Downloads</div>
          {#each rows().filter(r => r.state === 'active' || r.state === 'queued' || r.state === 'paused').slice(0, 4) as r (r.id)}<div class="item lg-inset quiet"><span class="tx">{r.title}<small>{STORE_NAME[r.store] ?? r.store}  ·  {detail(r)}</small><ProgressBar value={r.state === 'queued' ? 0 : r.pct} /></span></div>
          {:else}<div class="muted">Nothing is downloading. Install a game from its page or the Store and it shows up here.</div>{/each}
          {#if openCount() > 4}<div class="muted">{openCount() - 4} more in the queue</div>{/if}
          <Row label="Downloads page" desc="Queue, install location and settings" kind="button" value="Open" onclick={() => { closeOv('control'); openOv('downloads') }} />
          <Row label="Updates" desc="Obsydyn and your other apps" kind="button" onclick={() => settings('updates')} />
        {:else if open === 'music'}
          <div class="h3">Music</div>
          <Row label="Background music" kind="cycle" value={pv('music_pack', 'aurora')} options={pairs(MUSIC_PACKS.map(p => [p[0], p[1]]))} onchange={v => setP('music_pack', String(v))} />
          <Row label="Music volume" kind="slider" pct={vol('vol_music', 0.35)} onchange={v => setP('vol_music', String(v))} />
        {:else if open === 'sound'}
          <div class="h3">Sound</div>
          {#if aud && aud.volume !== null}<Row label="Volume" kind="slider" pct={aud.volume} onchange={v => sysVol(Number(v))} />{/if}
          {#if aud && aud.outputs.length > 1}<Row label="Output" kind="cycle" value={aud.outputs.find(o => o[2])?.[0] ?? ''} options={pairs(aud.outputs.map(o => [o[0], o[1]]))} onchange={v => output(String(v))} />{/if}
          <Row label="Obsydyn" desc="Music and interface sounds" kind="slider" pct={vol('vol_main', 0.8)} onchange={v => setP('vol_main', String(v))} />
          <Row label="Interface sounds" kind="slider" pct={vol('vol_ui', 0.6)} onchange={v => setP('vol_ui', String(v))} />
        {:else if open === 'network'}
          <div class="h3">Network</div>
          <Row label="Wi-Fi and cable" desc="Networks, passwords and signal" kind="button" value={net.online ? 'Connected' : 'No connection'} onclick={() => { closeOv('control'); openOv('network') }} />
          <Row label="Offline mode" desc="Hide things that need the internet" kind="toggle" on={app.offline} onchange={v => (app.offline = !!v)} />
        {:else if open === 'controller'}
          <div class="h3">Controllers</div>
          {#each pads.list as p, i (p.index)}<div class="item lg-inset quiet"><Icon name="pad" size={30} /><span class="tx">{p.name}<small>{seatOf(p.index) ? `Player ${playerNumber(p.index)}: ${seatOf(p.index)?.name}` : playerNumber(p.index) === 1 || pads.list.length < 2 ? `Player ${i + 1}` : gbool('pad_join', true) ? 'Press A on Home to join' : 'Not playing'}</small></span>{#if seatOf(p.index)}<button class="lg-pill sm" data-f onclick={() => leave(p.index)}>Leave</button>{/if}</div>{:else}<div class="muted">No controller found. Connect one, then press a button on it.</div>{/each}
          {#each fx.batteries as b (b.id)}<div class="item lg-inset quiet"><span class="batt" class:low={(b.pct ?? 100) <= 20 && !b.charging && !b.wired}><i style:width="{b.wired ? 100 : (b.pct ?? 0)}%"></i></span><span class="tx">{b.name}<small>{b.wired ? 'Wired' : `${b.pct ?? '?'}%${b.charging ? ', charging' : ''}`}</small></span></div>{/each}
          <Row label="Buttons in this game" desc={rg ? rg.title : 'Which button is which in the game you play'} kind="button" value="Show" disabled={!rg} onclick={() => { closeOv('control'); showHelper(rg!.id) }} />
          <Row label="Use a phone" desc="Scan a code and play with your phone" kind="button" value="Connect" onclick={() => openOv('phone')} />
          <Row label="Bluetooth" desc="Pair a controller or headphones" kind="button" value="Open" onclick={() => { closeOv('control'); openOv('bluetooth') }} />
          <Row label="Controller settings" kind="button" value="Open" onclick={() => settings('controllers')} />
        {:else if open === 'perf'}
          <div class="h3">Performance</div>
          <Row label="FPS counter" kind="toggle" on={pbool('fps', false)} onchange={v => setP('fps', String(v))} />
          <Row label="Stats panel" desc="GPU, CPU and memory" kind="toggle" on={pbool('stats', false)} onchange={v => setP('stats', String(v))} />
          {#if rd}
            <div class="meters">
              <div class="m lg-inset"><small>CPU</small><b>{pc(rd.cpu)}</b><span>{rd.cpu_temp === null ? 'Temperature not given by the system' : deg(rd.cpu_temp)}</span></div>
              <div class="m lg-inset"><small>GPU</small><b>{pc(rd.gpu)}</b><span>{rd.gpu === null ? 'No reading' : deg(rd.gpu_temp)}</span></div>
              <div class="m lg-inset"><small>Memory</small><b>{(rd.mem_used / 1e9).toFixed(1)} GB</b><span>of {(rd.mem_total / 1e9).toFixed(0)} GB</span></div>
            </div>
            {#if rd.gpu_name}<div class="note">{rd.gpu_name}. A game's own frame rate shows with Steam's overlay or MangoHud; Obsydyn shows its own.</div>{/if}
          {/if}
          <PerfPane />
        {:else if open === 'presets'}
          <div class="h3">Display and sound</div>
          <Presets />
        {:else if open === 'help' && rg}
          <div class="h3">Game help</div>
          <div class="note">{rg.title}. Opens its wiki with the search ready.</div>
          {#each HELP as h, i}<button class="lrow lg-inset quiet" data-f data-default={i === 0 ? '' : undefined} onclick={() => helpOpen(rg.title + ' ' + h[1])}><Icon name="search" size={26} /><span class="lt">{h[0]}</span></button>{/each}
          {#each recentPages(rg).slice(0, 4) as pg}<button class="lrow lg-inset quiet" data-f onclick={() => helpOpen(undefined, pg)}><Icon name="book" size={26} /><span class="lt">{pg}<small>Read before</small></span></button>{/each}
          <Row label="Open the wiki" desc="Fan wiki, or PC fixes and settings inside it" kind="button" value="Open" onclick={() => helpOpen()} />
          {#if helpNext.length}<div class="note">Easiest trophies left here: {helpNext.map(n => n.t.name).join(', ')}</div>{/if}
        {:else if open === 'clip' && clipSt}
          <div class="h3">Save the last 30 seconds</div>
          <div class="note">This needs gpu-screen-recorder, a free recorder that keeps the last 30 seconds in memory. It is not installed yet. Install it from Discover (search GPU Screen Recorder), or in a terminal:</div>
          <div class="item lg-inset quiet"><span class="tx"><code>{clipSt.hint}</code></span></div>
          <Row label="Open its page" desc="Flathub" kind="button" value="Open" onclick={() => api.openUrl(clipSt!.page).catch(e => toast(String(e)))} />
          <Row label="Check again" kind="button" value="Check" onclick={async () => { clipSt = await api.clipStatus(); if (clipSt.installed) { open = ''; toast('Found it. Press the button again to start.') } }} />
        {:else if open === 'friends'}
          <div class="h3">Friends</div>
          <FriendsStrip localOnly />
          {#if frErr}<div class="note">{frErr}</div>
          {:else if !fr}<div class="note">Asking Steam…</div>
          {:else if !fr.length}<div class="note">No friends on this Steam account yet.</div>
          {:else}
            <div class="fl fade">
              {#each fr.slice(0, 30) as f (f.id)}
                <button class="fr lg-inset quiet" data-f onclick={() => api.openUrl('steam://friends/message/' + f.id).catch(e => toast(String(e)))}>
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
          <div class="now"><div class="face"><Avatar id={profile()?.id} name={profile()?.name ?? ''} /></div><div class="tx"><b>{profile()?.name}</b></div></div>
          {#if pins.length}<div class="pins">{#each pins as p (p.g.game + p.t.id)}<span class="pin" title={p.t.name}><Cup tier={tierOf(p.g.game, p.t)} size={34} /><small>{p.t.name}</small></span>{/each}</div>{/if}
          <Row label="Switch profile" kind="button" onclick={() => { closeOv('control'); openOv('who') }} />
          <Row label="Manage my profile" kind="button" onclick={() => settings('profiles')} />
        {:else if open === 'power'}
          {#each [['sleep', 'moon', 'Sleep'], ['restart', 'refresh', 'Restart'], ...(app.updRel && app.native ? [['update', 'updaterestart', 'Update and restart']] : []), ['shutdown', 'power', 'Turn off'], ['desktop', 'desktop', 'Switch to desktop'], ['exit', 'left', 'Exit Obsydyn']] as p, i}
            <button class="lrow lg-inset quiet" class:armed={armed === p[0]} data-f data-default={i === 0 ? '' : undefined} onclick={() => sys(p[0], p[2])}>
              <Icon name={p[1]} size={28} /><span class="lt">{p[2]}{#if armed === p[0]}<small>Press again to confirm</small>{/if}</span>
            </button>
          {/each}
        {/if}
      </div>
    {/key}
  {:else}
    <div class="cards">
      {#if running && rg}
        <div class="card wide lg-inset">
          <div class="bg"><Art g={rg} full /></div>
          <div class="ct"><small>{running.starting ? tr('Starting. Waiting for the game to open') : tf('Playing for {0} min', Math.floor(running.elapsed_secs / 60))}</small><b>{rg.title}</b></div>
          <div class="acts">
            <button class="lg-pill lg-float sm" data-f onclick={() => capture()}><Icon name="camera" size={22} />Screenshot</button>
            <button class="lg-pill lg-float sm" data-f onclick={recordThat}><Icon name="rec" size={22} />{app.platform === 'linux' ? 'Save last 30 s' : 'Record that'}</button>
            <button class="lg-pill lg-float sm" data-f onclick={() => press(item('help')!)}><Icon name="book" size={22} />Game help</button>
            <button class="lg-pill lg-float sm" data-f onclick={closeGame}>{t('quit')}</button>
          </div>
        </div>
      {:else if last}
        <button class="card hit lg-inset" data-f onclick={() => { closeOv('control'); playGame(last) }}><div class="bg"><Art g={last} full /></div><div class="ct"><small>Continue playing</small><b>{last.title}</b></div></button>
      {/if}
      {#if app.notes[0]}
        <button class="card hit text lg" data-f onclick={() => press(item('notes')!)}><Icon name="bell" size={34} sw={1.5} /><div class="ct"><small>{ago(app.notes[0].at)}</small><b>{app.notes[0].text}</b></div></button>
      {/if}
    </div>
  {/if}

  <div class="halo" class:lit class:away={!inRail} style:transform="translateX({x}px)"><i class="wide"></i><i class="near"></i></div>
  <div class="light" class:lit class:away={!inRail} class:held={!!held} style:transform="translateX({x}px)"><i class="bloom"></i><i class="edge"></i></div>
  {#if !open && at >= 0}
    <div class="name" class:away={!inRail} style:transform="translateX({x}px)"><span>{tiles[at].l}{#if !edit && info(cur)}<em>{info(cur)}</em>{/if}</span></div>
  {/if}

  <div class="rail" bind:this={rail}>
    {#each tiles as i, n (i.id)}
      <button class="ti plain" class:cur={i.id === cur} class:up={held === i.id} style:--g={glow(n)} data-cc={i.id} aria-label={i.l}
        data-f data-default={i.id === (running ? 'switcher' : 'home') ? '' : undefined} data-adj={held === i.id ? '' : undefined} data-entry={i.id === cur ? '' : undefined}
        onclick={() => press(i)} onadjust={(e: any) => carry(e.detail)}>
        <span class="gl"><Icon name={i.icon} size={40} sw={1.5} /></span>
        {#if i.id === 'notes' && news}<i class="new"></i>{/if}
      </button>
    {/each}
  </div>
  {#if !edit && !open}<button class="cust" tabindex="-1" onclick={() => setEdit(true)}><Icon name="sliders" size={20} />Customize</button>{/if}
</div>

<style>
  .pins { display: flex; gap: 10px; flex-wrap: wrap; } .pin { display: flex; align-items: center; gap: 6px; max-width: 150px; } .pin small { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; color: var(--dim); }
  .cc { position: absolute; inset: 0; z-index: 60; overflow: hidden; animation: in 0.3s var(--ease); }
  @keyframes in { from { opacity: 0; } }
  .scrim { position: absolute; inset: 0; width: 100%; cursor: default; background: linear-gradient(0deg, rgba(4, 5, 10, 0.88) 0, rgba(4, 5, 10, 0.74) 22%, rgba(4, 5, 10, 0.5) 46%, rgba(4, 5, 10, 0.34)); }

  /* the icons: no circles, no plates. Grey, lit only by the light */
  .rail { position: absolute; left: 50%; bottom: 26px; translate: -50% 0; display: flex; animation: rise 0.5s var(--ease) both; }
  @keyframes rise { from { opacity: 0; transform: translateY(26px); } }
  .ti { position: relative; width: 108px; height: 104px; display: grid; place-items: center; color: var(--ink); }
  .gl { display: grid; opacity: calc(var(--g) * 0.72); transition: opacity 0.35s var(--ease), transform 0.42s var(--ease), filter 0.35s; }
  .ti.cur .gl { opacity: 1; color: color-mix(in srgb, var(--ac) 22%, #fff); transform: translateY(-5px) scale(1.2); filter: drop-shadow(0 6px 16px color-mix(in srgb, var(--ac) 75%, transparent)); }
  .ti.up .gl { transform: translateY(-22px) scale(1.32); }
  .new { position: absolute; top: 27px; right: 35px; width: 9px; height: 9px; border-radius: 50%; background: var(--ac); }

  /* the light, all of it in the accent colour: a thin line on the very edge of the screen, and its
     glow, which follows a moment later so the move feels fluid. Many gentle steps, no visible rim */
  .light, .halo { position: absolute; left: 0; bottom: 0; width: 0; height: 0; opacity: 0; pointer-events: none; }
  .light { transition: transform 0.34s var(--ease), opacity 0.4s; }
  .halo { transition: transform 0.62s var(--ease), opacity 0.4s; mix-blend-mode: screen; }
  .light.lit, .halo.lit { opacity: 1; }
  .light.lit.away, .halo.lit.away { opacity: 0.4; }
  .light i, .halo i { position: absolute; left: 0; bottom: 0; translate: -50% 0; }
  .wide { width: 900px; height: 300px; --c: 34%; }
  .near { width: 300px; height: 190px; --c: 62%; }
  .wide, .near { background: radial-gradient(50% 100% at 50% 100%,
    color-mix(in srgb, var(--ac) var(--c), transparent) 0, color-mix(in srgb, var(--ac) calc(var(--c) * 0.74), transparent) 10%,
    color-mix(in srgb, var(--ac) calc(var(--c) * 0.5), transparent) 22%, color-mix(in srgb, var(--ac) calc(var(--c) * 0.29), transparent) 36%,
    color-mix(in srgb, var(--ac) calc(var(--c) * 0.14), transparent) 52%, color-mix(in srgb, var(--ac) calc(var(--c) * 0.05), transparent) 70%,
    color-mix(in srgb, var(--ac) calc(var(--c) * 0.012), transparent) 86%, transparent); }
  .edge { width: 560px; height: 3px; background: linear-gradient(90deg, transparent, color-mix(in srgb, var(--ac) 26%, transparent) 24%, var(--ac) 41%, color-mix(in srgb, var(--ac) 30%, #fff) 50%, var(--ac) 59%, color-mix(in srgb, var(--ac) 26%, transparent) 76%, transparent); transition: width 0.3s var(--ease); }
  .bloom { width: 220px; height: 8px; bottom: -4px !important; border-radius: 50%; background: var(--ac); filter: blur(14px); opacity: 0.9; }
  .light.held .edge { width: 820px; }

  .name { position: absolute; left: 0; bottom: 140px; width: 0; transition: transform 0.42s var(--ease), opacity 0.3s; pointer-events: none; }
  .name.away { opacity: 0.5; }
  .name span { position: absolute; left: 0; bottom: 0; translate: -50% 0; white-space: nowrap; font-size: 1.375rem; font-weight: 680; letter-spacing: -0.01em; }
  .name em { position: absolute; left: 100%; font-style: normal; font-weight: 520; color: var(--dim); margin-left: 12px; }

  /* cards: what is going on */
  .cards { position: absolute; left: 0; right: 0; bottom: 224px; display: flex; justify-content: center; gap: 22px; animation: rise 0.5s 0.05s var(--ease) both; }
  .card { position: relative; width: 420px; height: 236px; border-radius: 38px; overflow: hidden; display: flex; flex-direction: column; justify-content: flex-end; gap: 16px; padding: 24px 28px; text-align: left; color: var(--ink); background: #11131c; --lg-shadow: 0 24px 60px -10px rgba(0, 0, 0, 0.6); }
  .card:not(.text) { box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.28), 0 24px 60px -10px rgba(0, 0, 0, 0.6); }
  .card::before { z-index: 3; }
  .card.wide { width: 720px; height: auto; min-height: 236px; }
  .card.hit:focus { transform: scale(1.03); color: var(--ink); box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.5), 0 0 0 3px rgba(255, 255, 255, 0.4), 0 0 46px color-mix(in srgb, var(--ac) 58%, transparent), 0 24px 60px -10px rgba(0, 0, 0, 0.6); }
  .card.text { justify-content: space-between; background: none; }
  .card.text:focus { background: linear-gradient(180deg, rgba(255, 255, 255, 0.16), rgba(255, 255, 255, 0.06)); }
  .bg { position: absolute; inset: 0; }
  .bg::after { content: ''; position: absolute; inset: 0; background: linear-gradient(0deg, rgba(5, 6, 12, 0.92), rgba(5, 6, 12, 0.35) 62%, transparent); }
  .ct { position: relative; display: flex; flex-direction: column; gap: 4px; }
  .ct small { font-size: 1.0625rem; font-weight: 560; color: rgba(244, 246, 251, 0.78); }
  .ct b { font-size: 1.5rem; font-weight: 700; line-height: 1.25; display: -webkit-box; -webkit-line-clamp: 4; line-clamp: 4; -webkit-box-orient: vertical; overflow: hidden; }
  .text .ct b { font-size: 1.25rem; font-weight: 600; }
  .card .acts { position: relative; display: flex; flex-wrap: wrap; gap: 12px; }
  .card .acts :global(.lg-pill) { white-space: nowrap; flex: 0 0 auto; }

  /* a panel rises from the light */
  .pane { position: absolute; bottom: 164px; translate: -50% 0; width: 700px; max-height: 800px; overflow: hidden auto; scrollbar-width: none; padding: 30px 20px 20px; border-radius: 44px; display: flex; flex-direction: column; gap: 4px; animation: pop 0.36s var(--ease) both; transform-origin: 50% 100%; }
  .pane.slim { width: 440px; padding-top: 20px; }
  @keyframes pop { from { opacity: 0; transform: translateY(34px) scale(0.97); } }
  .h3 { font-size: 1.75rem; font-weight: 720; letter-spacing: -0.02em; padding: 0 18px 14px; }
  .pane :global(.srow:not(:focus)) { background: rgba(255, 255, 255, 0.04); }
  .pane :global(.srow) { border-radius: 30px; min-height: 80px; padding: 14px 20px; flex: none; }
  .pane :global(.srow::before) { opacity: 0.45; }
  .pane :global(.srow:focus) { transform: scale(1.02); }
  .muted, .note { font-size: 1.125rem; color: var(--dim); line-height: 1.45; padding: 0 18px 14px; }
  /* a small drawn battery: the fill is the charge, amber when it is low */
  .batt { position: relative; width: 38px; height: 20px; flex: none; margin: 0 6px 0 -2px; border-radius: 6px; border: 2px solid rgba(255, 255, 255, 0.55); padding: 2px; box-sizing: border-box; }
  .batt::after { content: ''; position: absolute; right: -6px; top: 4px; width: 3px; height: 8px; border-radius: 0 2px 2px 0; background: rgba(255, 255, 255, 0.55); }
  .batt i { display: block; height: 100%; border-radius: 2px; background: #9fe3b3; }
  .batt.low { border-color: #ffb454; } .batt.low i { background: #ffb454; }
  .item { display: flex; align-items: center; gap: 20px; padding: 12px 20px; border-radius: 30px; font-size: 1.25rem; font-weight: 600; }
  .tx { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 3px; }
  .tx small, .lt small { font-size: 1.0625rem; color: var(--lg-sub); font-weight: 500; }
  .pane > .lg-pill { align-self: flex-start; margin: 6px 18px 10px; }
  .now { display: flex; align-items: center; gap: 22px; padding: 0 18px 16px; }
  .now b { font-size: 1.5rem; font-weight: 700; }
  .cover { position: relative; width: 96px; height: 96px; border-radius: 22px; overflow: hidden; flex: none; }
  .cover.s { width: 56px; height: 56px; border-radius: 14px; }
  .face { position: relative; width: 84px; height: 84px; flex: none; font-size: 2rem; font-weight: 750; }
  .lrow { display: flex; align-items: center; gap: 20px; min-height: 76px; padding: 8px 22px; border-radius: 30px; font-size: 1.3125rem; font-weight: 600; flex: none; }
  .lt { display: flex; flex-direction: column; min-width: 0; }
  .lrow.armed:not(:focus) { background: color-mix(in srgb, var(--ac) 30%, transparent); }
  .meters { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; padding: 8px 0 12px; }
  .m { display: flex; flex-direction: column; gap: 2px; padding: 16px 20px; border-radius: 30px; }
  .m small { font-size: 1rem; font-weight: 560; color: var(--dim); }
  .m b { font-size: 2.125rem; font-weight: 720; letter-spacing: -0.02em; font-variant-numeric: tabular-nums; }
  .m span { font-size: 0.9375rem; color: var(--dim); padding-right: 12px; }
  .fl { display: flex; flex-direction: column; max-height: 460px; overflow-y: auto; scrollbar-width: none; }
  .fr { display: flex; align-items: center; gap: 18px; padding: 10px 20px; border-radius: 30px; flex: none; }
  .av { position: relative; width: 52px; height: 52px; border-radius: 50%; background: rgba(255, 255, 255, 0.12); display: grid; place-items: center; font-weight: 750; flex: none; }
  .av img { width: 100%; height: 100%; border-radius: 50%; object-fit: cover; }
  .dot { position: absolute; right: -1px; bottom: -1px; width: 15px; height: 15px; border-radius: 50%; border: 3px solid #1a1e30; background: #6b7280; }
  .dot.online { background: var(--lg-ok, #4ade80); } .dot.playing { background: #60a5fa; } .dot.away, .dot.snooze, .dot.busy { background: #fbbf24; }
  .fn { display: flex; flex-direction: column; gap: 1px; font-size: 1.1875rem; } .fn small { color: var(--lg-sub); font-size: 1rem; }

  .edit { position: absolute; left: 0; right: 0; bottom: 240px; display: flex; flex-direction: column; align-items: center; gap: 10px; text-align: center; animation: rise 0.4s var(--ease) both; }
  .et { font-size: 2.25rem; font-weight: 740; letter-spacing: -0.025em; }
  .es { font-size: 1.25rem; color: var(--dim); }
  .eacts { display: flex; flex-wrap: wrap; justify-content: center; gap: 14px; margin-top: 18px; min-height: 52px; max-width: 1300px; }
  .cust { position: absolute; right: 44px; bottom: 140px; display: flex; align-items: center; gap: 10px; font-size: 1.0625rem; font-weight: 600; color: var(--dim); cursor: pointer; }
  .cust:hover { color: var(--ink); }
</style>
