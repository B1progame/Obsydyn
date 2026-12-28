<script lang="ts">
  import HintText from './HintText.svelte'
  // The control center: thin icons standing free along the bottom, the everyday ones, and everything else
  // behind "More". One light moves between them, the name stands right above the lit icon. Behaviour
  // follows what console players know: A opens, B goes back one level, Options rearranges.
  import Icon from './Icon.svelte'
  import { tf, tr, raw } from './lang.svelte'
  import Row from './Row.svelte'
  import NightRows from './NightRows.svelte'
  import Art from './Art.svelte'
  import Avatar from './Avatar.svelte'
  import { app, closeOv, openOv, gs, gbool, setG, pv, setP, toast, profile, pbool, capture, markQuit, toDesktop, topRow, playGame, showHelper, lastPlayedText, installUpdate } from './state.svelte'
  import { api, type AudioInfo, type Reading, type Friend, type ClipStatus } from './api'
  import FriendsStrip from './FriendsStrip.svelte'
  import OnlineStrip from './OnlineStrip.svelte'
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
  import { gamebar } from './gamebar.svelte'
  import { CC_FIXED, CC_ENDS, DOCK_MAX, ccDock, ccLayout, ccOrder, ccReorder } from './ccdock'
  import { rows, detail, openCount, totalSpeed, speedText, STORE_NAME } from './dl.svelte'

  type Item = { id: string; icon: string; l: string }
  const ALL: Item[] = [
    { id: 'home', icon: 'home', l: 'Home' }, { id: 'switcher', icon: 'library', l: 'Switcher' }, { id: 'help', icon: 'book', l: 'Game help' }, { id: 'resume', icon: 'play', l: 'Quick Resume' }, { id: 'notes', icon: 'bell', l: 'Notifications' },
    { id: 'friends', icon: 'users', l: 'Friends' }, { id: 'talk', icon: 'mic', l: 'Voice party' }, { id: 'music', icon: 'note', l: 'Music' }, { id: 'downloads', icon: 'download', l: 'Downloads' },
    { id: 'network', icon: 'wifi', l: 'Network' }, { id: 'sound', icon: 'volume', l: 'Sound' }, { id: 'controller', icon: 'pad', l: 'Controllers' },
    { id: 'perf', icon: 'gauge', l: 'Performance' }, { id: 'presets', icon: 'tv', l: 'Presets' }, { id: 'party', icon: 'sofa', l: 'Party mode' }, { id: 'ablauf', icon: 'bolt', l: 'Routines' }, { id: 'access', icon: 'eye', l: 'Accessibility' },
    { id: 'fix', icon: 'wrench', l: 'Help' },
    { id: 'profile', icon: 'user', l: 'Profile' }, { id: 'power', icon: 'power', l: 'Power' },
  ]
  const MORE: Item = { id: 'more', icon: 'dots', l: 'More' }
  const GROUPS: { title: string; ids: string[] }[] = [
    { title: 'Play', ids: ['switcher', 'resume', 'help', 'party', 'ablauf'] },
    { title: 'Together', ids: ['friends', 'talk', 'notes'] },
    { title: 'Picture and sound', ids: ['music', 'sound', 'presets', 'access'] },
    { title: 'System', ids: ['home', 'downloads', 'network', 'controller', 'perf', 'fix'] },
  ]
  const item = (id: string) => (id === 'more' ? MORE : ALL.find(a => a.id === id))
  const hidden = $derived(gs('cc_hidden', 'access').split(',').filter(Boolean))
  const plan = $derived(ccLayout(gs('cc_order2', ''), gs('cc_hidden', 'access'), gs('cc_dock', ''), !!app.running.length))
  const tiles = $derived(plan.dock.map(id => item(id)!))
  // the dock as drawn: the More button stands among the icons
  const slots = $derived([...tiles.slice(0, plan.moreAt), MORE, ...tiles.slice(plan.moreAt)])
  const extra = $derived(plan.more.map(id => item(id)!))
  const off = $derived(plan.off.map(id => item(id)!))
  const groups = $derived(GROUPS.map(g => ({ title: g.title, items: extra.filter(i => g.ids.includes(i.id)) })).filter(g => g.items.length))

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

  // ---- where you are ----
  let rail: HTMLElement | undefined = $state()
  let x = $state(960)
  let lit = $state(false)
  let inRail = $state(true)
  // the panel was opened from the More grid, so going back leads there
  let viaMore = $state(false)
  const btn = (id: string) => rail?.querySelector<HTMLElement>(`[data-cc="${id}"]`)
  /** The dock button a panel belongs to: its own, or More. */
  const anchor = (id: string) => (slots.some(i => i.id === id) ? id : plan.more.includes(id) ? 'more' : cur)
  // an open panel stands over the icon it belongs to
  let paneX = $state(960)
  const middle = (b: HTMLElement) => 960 - rail!.offsetWidth / 2 + b.offsetLeft + b.offsetWidth / 2
  function shine() { const b = btn(cur); if (b && rail) x = middle(b) }
  $effect(() => { slots; cur; tick().then(shine) })
  onMount(() => {
    cur = running && tiles.some(i => i.id === 'switcher') ? 'switcher' : 'home'
    shine(); requestAnimationFrame(() => (lit = true))
    return watchDevices()
  })
  function lightTo(id: string) {
    cur = id; inRail = true
    // with keys or a controller, walking on puts the open panel away; the mouse only passes by
    if (open && anchor(open) !== id && app.input !== 'mouse') open = ''
  }
  // a window without the system's focus gets no focus events, but a controller still moves there
  function follow(el: HTMLElement) { if (el.dataset?.cc) lightTo(el.dataset.cc); else if (el.closest?.('.cc')) { inRail = false; if (open && el.closest('.pane')) cur = anchor(open) } }
  $effect(() => { const h = (e: Event) => follow((e as CustomEvent).detail); window.addEventListener('obs-focus', h); return () => window.removeEventListener('obs-focus', h) })

  /** How near an icon stands to the light: its neighbours catch a little of it. */
  const at = $derived(slots.findIndex(i => i.id === cur))
  const shimmer = (n: number) => [1, 1, 0.4][Math.abs(n - at)] ?? 0

  const focusFirst = () => { const first = document.querySelector<HTMLElement>('.cc .pane [data-default]') ?? document.querySelector<HTMLElement>('.cc .pane [data-f]'); if (first) focusEl(first) }
  async function press(i: Item, fromMore = false) {
    if (edit) { if (i.id !== 'more') pick(i.id); return }
    if (i.id === 'home') { gamebar.home = true; closeOv('control'); app.detailFor = null; app.tab = 'home'; return }
    // the living-room help is a whole page, not a panel
    if (i.id === 'fix') { closeOv('control'); openOv('help'); return }
    if (i.id === 'ablauf' || i.id === 'talk') { closeOv('control'); openOv(i.id); return }
    if (open === i.id) { open = ''; return }
    viaMore = fromMore
    const id = fromMore ? 'more' : anchor(i.id)
    const b = btn(id); if (b) paneX = middle(b)
    open = i.id; cur = id
    if (i.id === 'notes') app.notesSeen = Date.now()
    if (app.input === 'mouse') return
    await tick(); focusFirst()
  }
  async function shut() {
    const id = open
    if (viaMore && id !== 'more') {
      viaMore = false; open = 'more'; cur = 'more'
      const b = btn('more'); if (b) paneX = middle(b)
      await tick()
      const tile = document.querySelector<HTMLElement>(`.cc .pane [data-more="${id}"]`)
      if (tile) focusEl(tile); else focusFirst()
      return
    }
    open = ''; const a = anchor(id); cur = a
    await tick(); focusEl(btn(a))
  }

  // ---- rearranging: A picks an icon up, left and right carry it, A puts it down ----
  const dockIds = () => ccDock(gs('cc_dock', ''))
  const save = (ids: string[]) => setG('cc_order2', ccReorder(ccOrder(gs('cc_order2', '')), ids).join(','))
  const focusOn = async (id: string) => { await tick(); focusEl(btn(id) ?? document.querySelector<HTMLElement>(`.cc [data-pick="${id}"]`)); shine() }
  async function pick(id: string) {
    if (held && held !== id && plan.dock.includes(held) && plan.dock.includes(id)) {
      const ids = [...plan.dock], to = ids.indexOf(id), put = held
      ids.splice(ids.indexOf(put), 1); ids.splice(to, 0, put)
      held = ''; save(ids); id = put
    } else held = held === id ? '' : id
    await focusOn(id)
  }
  async function carry(d: number) {
    const id = held, ids = [...plan.dock], i = ids.indexOf(id), j = i + d
    if (i < 0 || j < 0 || j >= ids.length) return
    ;[ids[i], ids[j]] = [ids[j], ids[i]]; save(ids)
    await focusOn(id)
  }
  const near = (id: string) => { const i = plan.dock.indexOf(id); return i > 0 ? plan.dock[i - 1] : 'home' }
  async function hide(id: string) {
    const next = near(id)
    held = ''; setG('cc_hidden', [...hidden, id].join(',')); cur = next
    await focusOn(next)
  }
  async function show(id: string) { setG('cc_hidden', hidden.filter(h => h !== id).join(',')); await focusOn(id) }
  async function toMore(id: string) {
    const next = near(id)
    held = ''; setG('cc_dock', dockIds().filter(d => d !== id).join(',')); cur = next
    await focusOn(next)
  }
  async function toDock(id: string) {
    if (dockIds().length >= DOCK_MAX) { toast('The dock is full. Move something to More first.'); return }
    held = ''; setG('cc_dock', [...dockIds(), id].join(','))
    await focusOn(id)
  }
  function setEdit(on: boolean) {
    app.cc.edit = on; open = ''; held = ''
    if (on && cur === 'more') cur = 'home'
    else if (!on) cur = 'more'
    tick().then(() => focusEl(btn(cur)))
  }

  async function closeGame() { if (!running) return; markQuit(running.game); closeOv('control'); await api.quitGame(running.game); toast('Asked the game to close. It is forced after about 10 seconds if it does not.') }
  let armed = $state('')
  let armT: ReturnType<typeof setTimeout> | undefined
  /** Power actions need a second press so a stray click cannot shut the machine down. */
  const tempGuest = $derived.by(() => { const k = profile()?.kind; return k?.kind === 'guest' && k.temporary })
  async function endGuest() {
    if (armed !== 'guest') { armed = 'guest'; clearTimeout(armT); armT = setTimeout(() => (armed = ''), 4000); return }
    armed = ''
    const i = app.prof, id = app.profiles[i]?.id
    if (id == null) return
    try { await api.guestEnd(id) } catch (e) { toast(tr(String(e).replace(/^Error: /, ''))); return }
    app.profiles.splice(i, 1); app.prof = 0
    closeOv('control'); openOv('who')
  }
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
  function output(id: string) { if (!aud) return; aud.outputs = aud.outputs.map(o => [o[0], o[1], o[0] === id]); api.setAudioOutput(id).then(() => remember(id)).catch(e => { toast(String(e)); api.audioInfo().then(a => (aud = a)).catch(() => {}) }) }
  // the output chosen while a game runs is that game's output from then on
  function remember(id: string) {
    if (!rg) return
    let p: Record<string, unknown> = {}
    try { p = JSON.parse(gs('perf:' + rg.id, '{}')) } catch { /* an unreadable profile starts again */ }
    if (p.out === id) return
    setG('perf:' + rg.id, JSON.stringify({ hud: '', cap: 0, hz: 0, power: '', ...p, out: id })).then(() => toast(tf('Remembered for {0}', raw(rg.title))))
  }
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
  // over a running game the bar steps away first, so the picture and the clip are of the game alone
  const ofGame = (f: () => void) => { if (!gamebar.on) return f(); closeOv('control'); setTimeout(f, 350) }
  // Linux keeps recording until stopped: say so with a way to stop it
  $effect(() => { if (app.platform === 'linux') api.clipStatus().then(s => (clipSt = s)).catch(() => {}) })
  async function stopRecording() {
    try { await api.clipStop(); clipSt = await api.clipStatus(); toast('Recording stopped') } catch (e) { toast(String(e), 6000) }
  }
  async function recordThat() {
    try {
      if (app.platform !== 'linux') { await api.recordThat(); toast('Saved the last moments as a clip (Windows Game Bar). Background recording must be on in Windows settings, Gaming, Captures.', 7000); return }
      const st = await api.clipStatus()
      if (!st.installed) { clipSt = st; open = 'clip'; return }
      if (!st.running) { await api.clipStart(); clipSt = { ...st, running: true }; toast('Recording started. From now on the last 30 seconds can be saved. Press again to save.', 6000); return }
      const f = await api.clipSave()
      toast('Saved the last 30 seconds' + (f ? ': ' + f.split('/').pop() : ''), 5000)
    } catch (e) { toast(String(e), 6000) }
  }
  // X on the control center's start screen saves the last 30 seconds while a game runs
  $effect(() => { const h = () => { if (running && !open && !edit && app.input === 'pad') ofGame(recordThat) }; window.addEventListener('obs-pad-x', h); return () => window.removeEventListener('obs-pad-x', h) })
  // Game help: quick searches in the wiki of the running game
  const HELP: [string, string][] = [['Tips and tricks', 'tips'], ['Walkthrough', 'walkthrough'], ['Controls', 'controls'], ['Bosses and enemies', 'boss'], ['Secrets', 'secrets']]
  const helpOpen = (query?: string, start?: string) => { if (!rg) return; closeOv('control'); openWiki(rg, 'fan', { query, start }) }
  const helpNext = $derived(rg ? nextEasiest(3, rg.id) : [])
  $effect(() => { if (open === 'help' || open === 'profile') loadTrophies() })
  const pins = $derived(open === 'profile' ? showcase() : [])
  function vol(k: string, d: number) { return parseFloat(pv(k, String(d))) }
  const pack = $derived(MUSIC_PACKS.find(p => p[0] === pv('music_pack', 'aurora'))?.[1] ?? '')
  /** switched on right now: a small light under the icon */
  const isOn = (id: string) => (id === 'party' ? party() : id === 'network' ? app.offline : id === 'notes' ? pbool('dnd') : false)
  /** something waiting there: a count, or a dot */
  const badge = (id: string): string => (id === 'notes' ? (news ? String(Math.min(news, 99)) : '') : id === 'downloads' ? (openCount() ? String(openCount()) : '') : id === 'more' ? (extra.some(i => badge(i.id)) ? ' ' : '') : '')
  /** The one thing worth knowing about an icon, shown next to its name. */
  const info = (id: string) => id === 'network' ? (app.offline ? 'Offline mode' : net.online ? 'Connected' : 'No connection')
    : id === 'controller' ? (pads.list.length ? tf('{0} connected', pads.list.length) : 'None connected')
    : id === 'music' ? pack
    : id === 'notes' ? (pbool('dnd') ? 'Do not disturb' : news ? tf('{0} new', news) : '')
    : id === 'downloads' ? (totalSpeed() > 0 ? speedText(totalSpeed()) : openCount() ? tf('{0} in the queue', openCount()) : '')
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
      <div class="es">{held && plan.dock.includes(held) ? 'Left and right to move it, select to put it down.' : 'Select an icon below to move or hide it.'}</div>
      {#if held}
        <div class="eacts">
          {#if !plan.dock.includes(held)}<button class="lg-pill lg-float sm pri" data-f onclick={() => toDock(held)}>Add to dock</button>
          {:else if held !== 'home' && !CC_ENDS.includes(held)}<button class="lg-pill lg-float sm" data-f onclick={() => toMore(held)}>Move to More</button>{/if}
          {#if !CC_FIXED.includes(held)}<button class="lg-pill lg-float sm" data-f onclick={() => hide(held)}>Hide {item(held)?.l}</button>{/if}
        </div>
      {/if}
      {#if extra.length}
        <div class="gh">In More</div>
        <div class="eacts">{#each extra as i (i.id)}<button class="lg-pill lg-float sm" class:picked={held === i.id} data-f data-pick={i.id} onclick={() => pick(i.id)}><Icon name={i.icon} size={22} />{i.l}</button>{/each}</div>
      {/if}
      {#if off.length}
        <div class="gh">Hidden</div>
        <div class="eacts">{#each off as i (i.id)}<button class="lg-pill lg-float sm ghost" data-f onclick={() => show(i.id)}><Icon name={i.icon} size={22} />Show {i.l}</button>{/each}</div>
      {/if}
      <div class="eacts"><button class="lg-pill lg-float sm pri" data-f onclick={() => setEdit(false)}>{t('done')}</button></div>
    </div>
  {:else if open}
    {#key open}
      <div class="pane lg" onpointerenter={() => (cur = anchor(open))} class:slim={open === 'power'} class:grid={open === 'more'} style:left="clamp({open === 'power' ? 260 : open === 'more' ? 480 : 390}px, {paneX}px, {open === 'power' ? 1660 : open === 'more' ? 1440 : 1530}px)">
        {#if open === 'more'}
          <div class="h3">More</div>
          <div class="groups">
            {#each groups as g, n (g.title)}
              <div class="grp" style:--n={Math.min(4, g.items.length)}>
                <div class="gh">{tr(g.title)}</div>
                <div class="mg">
                  {#each g.items as i, k (i.id)}
                    <button class="mi lg-inset quiet" data-f data-more={i.id} data-default={n === 0 && k === 0 ? '' : undefined} onclick={() => press(i, true)}>
                      <span class="ic"><Icon name={i.icon} size={30} sw={1.6} />{#if badge(i.id)}<i class="badge">{badge(i.id)}</i>{/if}{#if isOn(i.id)}<i class="on"></i>{/if}</span>
                      <span class="ml">{i.l}</span>
                      {#if info(i.id)}<small>{info(i.id)}</small>{/if}
                    </button>
                  {/each}
                </div>
              </div>
            {/each}
          </div>
          <button class="lg-pill sm cust" data-f data-customize data-default={groups.length ? undefined : ''} onclick={() => setEdit(true)}><Icon name="sliders" size={22} />Customize</button>
        {:else if open === 'switcher'}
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
          <NightRows />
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
          <Row label="Read aloud" desc="Speaks what is selected and reads page descriptions." kind="toggle" on={pbool('read_aloud')} onchange={v => setP('read_aloud', String(!!v))} />
        {:else if open === 'network'}
          <div class="h3">Network</div>
          <Row label="Wi-Fi and cable" desc="Networks, passwords and signal" kind="button" value={net.online ? 'Connected' : 'No connection'} onclick={() => { closeOv('control'); openOv('network') }} />
          <Row label="Offline mode" desc="Hide things that need the internet" kind="toggle" on={app.offline} onchange={v => (app.offline = !!v)} />
        {:else if open === 'controller'}
          <div class="h3">Controllers</div>
          {#each pads.list as p, i (p.index)}<div class="item lg-inset quiet"><Icon name="pad" size={30} /><span class="tx">{p.name}<small><HintText text={seatOf(p.index) ? `Player ${playerNumber(p.index)}: ${seatOf(p.index)?.name}` : playerNumber(p.index) === 1 || pads.list.length < 2 ? `Player ${i + 1}` : gbool('pad_join', true) ? 'Press [a] on Home to join' : 'Not playing'} size={18} /></small></span>{#if seatOf(p.index)}<button class="lg-pill sm" data-f onclick={() => leave(p.index)}>Leave</button>{/if}</div>{:else}<div class="muted">No controller found. Connect one, then press a button on it.</div>{/each}
          {#each fx.batteries as b (b.id)}<div class="item lg-inset quiet"><span class="batt" class:low={(b.pct ?? 100) <= 20 && !b.charging && !b.wired}><i style:width="{b.wired ? 100 : (b.pct ?? 0)}%"></i></span><span class="tx">{b.name}<small>{b.wired ? 'Wired' : `${b.pct ?? '?'}%${b.charging ? ', charging' : ''}`}</small></span></div>{/each}
          <Row label="Buttons in this game" desc={rg ? rg.title : tr('Which button is which in the game you play')} kind="button" value="Show" disabled={!rg} onclick={() => { closeOv('control'); showHelper(rg!.id) }} />
          <Row label="Use a phone" desc="Scan a code and play with your phone" kind="button" value="Connect" onclick={() => openOv('phone')} />
          <Row label="Bluetooth" desc="Pair a controller or headphones" kind="button" value="Open" onclick={() => { closeOv('control'); openOv('bluetooth') }} />
          <Row label="Controller settings" kind="button" value="Open" onclick={() => settings('controllers')} />
        {:else if open === 'perf'}
          <div class="h3">Performance</div>
          <Row label="FPS counter" kind="toggle" on={pbool('fps', false)} onchange={v => setP('fps', String(v))} />
          <Row label="Stats panel" desc="GPU, CPU and memory" kind="toggle" on={pbool('stats', false)} onchange={v => setP('stats', String(v))} />
          {#if rd}
            <div class="meters">
              <div class="m lg-inset"><small>CPU</small><b>{pc(rd.cpu)}</b><span>{rd.cpu_temp === null ? tr('Temperature not given by the system') : deg(rd.cpu_temp)}</span></div>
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
          <OnlineStrip button />
          <Row label="LAN party" desc="Other Obsydyn PCs on this network and the games you share" kind="button" value="Open" onclick={() => { closeOv('control'); openOv('lan') }} />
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
          <Row label="Sofa tournament" desc="2 to 8 players, match plan and table" kind="button" value="Open" onclick={() => { closeOv('control'); openOv('turnier') }} />
          <Row label="Party mode" desc="Home shows only games for playing together on one screen: couch co-op and split screen" kind="toggle" on={party()} onchange={v => { setG('party', String(v)); toast(v ? 'Party mode on' : 'Party mode off') }} />
        {:else if open === 'access'}
          <div class="h3">Accessibility</div>
          <Row label="Text size" kind="cycle" value={pv('text_scale', '1')} options={pairs([['1', 'Normal'], ['1.2', 'Large'], ['1.4', 'Extra large']])} onchange={v => setP('text_scale', String(v))} />
        <Row label="Read aloud" desc="Speaks what is selected and reads page descriptions." kind="toggle" on={pbool('read_aloud')} onchange={v => setP('read_aloud', String(!!v))} />
          <Row label="High contrast" kind="toggle" on={pv('contrast', 'normal') === 'high'} onchange={v => setP('contrast', v ? 'high' : 'normal')} />
          <Row label="Reduce motion" kind="toggle" on={pbool('reduce_motion')} onchange={v => setP('reduce_motion', String(v))} />
        {:else if open === 'profile'}
          <div class="now"><div class="face"><Avatar id={profile()?.id} name={profile()?.name ?? ''} /></div><div class="tx"><b>{profile()?.name}</b></div></div>
          {#if pins.length}<div class="pins">{#each pins as p (p.g.game + p.t.id)}<span class="pin" title={p.t.name}><Cup tier={tierOf(p.g.game, p.t)} size={34} /><small>{p.t.name}</small></span>{/each}</div>{/if}
          <Row label="Switch profile" kind="button" onclick={() => { closeOv('control'); openOv('who') }} />
          <Row label="Manage my profile" kind="button" onclick={() => settings('profiles')} />
          {#if tempGuest}<Row label="End guest session" desc="Removes this guest and what was kept for them, including the save copies Obsydyn made. Keep the guest on Who is playing to stop that." kind="button" value={armed === 'guest' ? 'Press again' : 'End'} onclick={endGuest} />{/if}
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
    {#if clipSt?.running && !running}<button class="lg-pill sm" data-f onclick={stopRecording}><Icon name="x" size={22} />Stop recording</button>{/if}
    <div class="cards">
      {#if running && rg}
        <div class="card wide lg-inset">
          <div class="bg"><Art g={rg} full /></div>
          <div class="ct"><small>{running.starting ? tr('Starting. Waiting for the game to open') : tf('Playing for {0} min', Math.floor(running.elapsed_secs / 60))}</small><b>{rg.title}</b></div>
          <div class="acts">
            <button class="lg-pill lg-float sm" data-f onclick={() => ofGame(capture)}><Icon name="camera" size={22} />Screenshot</button>
            <button class="lg-pill lg-float sm" data-f onclick={() => (app.platform === 'linux' ? recordThat() : ofGame(recordThat))}><Icon name="rec" size={22} />{app.platform === 'linux' ? 'Save last 30 s' : 'Record that'}</button>
            {#if clipSt?.running}<button class="lg-pill lg-float sm" data-f onclick={stopRecording}><Icon name="x" size={22} />Stop recording</button>{/if}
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

  <div class="grain" aria-hidden="true"></div>
  <div class="halo" class:lit class:away={!inRail} style:transform="translateX({x}px)"><i class="wide"></i><i class="near"></i></div>
  <div class="light" class:lit class:away={!inRail} class:held={!!held} style:transform="translateX({x}px)"><i class="bloom"></i><i class="edge"></i></div>
  {#if !open && !edit && item(cur)}
    <div class="name" class:away={!inRail} style:transform="translateX({x}px)"><span><b>{item(cur)!.l}</b>{#if info(cur)}<em>{info(cur)}</em>{/if}</span></div>
  {/if}

  <div class="dock" bind:this={rail}>
    {#each slots as i, n (i.id)}
      <button class="ti plain" class:cur={i.id === cur} class:up={held === i.id} class:dim={(edit && i.id === 'more') || (i.id === 'controller' && !pads.list.length)} style:--r={shimmer(n)} data-cc={i.id} aria-label={i.l} aria-disabled={edit && i.id === 'more' ? 'true' : undefined}
        data-f data-default={i.id === (running ? 'switcher' : 'home') ? '' : undefined} data-adj={held === i.id && i.id !== 'more' ? '' : undefined} data-entry={i.id === cur ? '' : undefined}
        onclick={() => press(i)} onadjust={(e: any) => carry(e.detail)}>
        <span class="gl"><Icon name={i.icon} size={40} sw={1.4} /></span>
        {#if badge(i.id)}<i class="badge">{badge(i.id)}</i>{/if}
        {#if isOn(i.id)}<i class="on"></i>{/if}
      </button>
      {#if i.id === 'more' && plan.moreAt < tiles.length}<span class="gap" aria-hidden="true"></span>{/if}
    {/each}
  </div>
</div>

<style>
  .pins { display: flex; gap: 10px; flex-wrap: wrap; } .pin { display: flex; align-items: center; gap: 6px; max-width: 150px; } .pin small { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; color: var(--dim); }
  .cc { position: absolute; inset: 0; z-index: 60; overflow: hidden; animation: in 0.3s var(--ease); }
  @keyframes in { from { opacity: 0; } }
  .scrim { position: absolute; inset: 0; width: 100%; cursor: default; background: linear-gradient(0deg, rgb(4, 5, 10) 0, rgba(4, 5, 10, 0.997) 15%, rgba(4, 5, 10, 0.985) 21%, rgba(4, 5, 10, 0.955) 30%, rgba(4, 5, 10, 0.91) 42%, rgba(4, 5, 10, 0.86) 58%, rgba(4, 5, 10, 0.82) 78%, rgba(4, 5, 10, 0.78)); -webkit-backdrop-filter: blur(26px); backdrop-filter: blur(26px); }
  .scrim:focus { box-shadow: none; }

  /* the icons: no plates, no box. Soft grey, lit only by the light */
  .dock { position: absolute; left: 50%; bottom: 26px; translate: -50% 0; display: flex; gap: 10px; animation: rise 0.5s var(--ease) both; }
  @keyframes rise { from { opacity: 0; transform: translateY(26px); } }
  .gap { width: 34px; flex: none; }
  .ti { position: relative; width: 82px; height: 92px; display: grid; place-items: center; color: var(--ink); flex: none; }
  /* the light shows where you are, so the usual focus ring is not needed here */
  .ti[data-f]:focus { box-shadow: none; z-index: 1; }
  .gl { display: grid; color: color-mix(in srgb, var(--ac) calc(var(--r) * 40%), #e8ebf5); opacity: calc(0.5 + var(--r) * 0.18); transition: opacity 0.35s var(--ease), color 0.35s, transform 0.42s var(--ease), filter 0.35s; }
  .ti:hover .gl { opacity: 0.95; }
  .ti.cur .gl { opacity: 1; color: color-mix(in srgb, var(--ac) 18%, #fff); transform: translateY(-6px) scale(1.2); filter: drop-shadow(0 6px 16px color-mix(in srgb, var(--ac) 75%, transparent)); }
  .ti.up .gl { transform: translateY(-22px) scale(1.32); }
  .ti.dim:not(.cur) .gl { opacity: 0.28; }

  /* the light, all of it in the accent colour: a thin line on the very edge of the screen, and its
     glow, which follows a moment later so the move feels fluid. Many gentle steps, no visible rim */
  .light, .halo { position: absolute; left: 0; bottom: 0; width: 0; height: 0; opacity: 0; pointer-events: none; }
  .light { transition: transform 0.34s var(--ease), opacity 0.4s; }
  .halo { transition: transform 0.62s var(--ease), opacity 0.4s; mix-blend-mode: screen; }
  .light.lit, .halo.lit { opacity: 1; }
  .light.lit.away, .halo.lit.away { opacity: 0.4; }
  .light i, .halo i { position: absolute; left: 0; bottom: 0; translate: -50% 0; }
  .wide { width: 960px; height: 320px; --c: 30%; }
  .near { width: 300px; height: 200px; --c: 56%; }
  .wide, .near { background: radial-gradient(50% 100% at 50% 100%,
    color-mix(in srgb, var(--ac) var(--c), transparent) 0, color-mix(in srgb, var(--ac) calc(var(--c) * 0.86), transparent) 6%,
    color-mix(in srgb, var(--ac) calc(var(--c) * 0.7), transparent) 13%, color-mix(in srgb, var(--ac) calc(var(--c) * 0.52), transparent) 22%,
    color-mix(in srgb, var(--ac) calc(var(--c) * 0.36), transparent) 32%, color-mix(in srgb, var(--ac) calc(var(--c) * 0.23), transparent) 43%,
    color-mix(in srgb, var(--ac) calc(var(--c) * 0.13), transparent) 55%, color-mix(in srgb, var(--ac) calc(var(--c) * 0.065), transparent) 67%,
    color-mix(in srgb, var(--ac) calc(var(--c) * 0.025), transparent) 79%, color-mix(in srgb, var(--ac) calc(var(--c) * 0.006), transparent) 90%, transparent); }
  .edge { width: 560px; height: 2px; background: linear-gradient(90deg, transparent, color-mix(in srgb, var(--ac) 8%, transparent) 14%, color-mix(in srgb, var(--ac) 34%, transparent) 28%, var(--ac) 42%, color-mix(in srgb, var(--ac) 30%, #fff) 50%, var(--ac) 58%, color-mix(in srgb, var(--ac) 34%, transparent) 72%, color-mix(in srgb, var(--ac) 8%, transparent) 86%, transparent); transition: width 0.3s var(--ease); }
  .bloom { width: 220px; height: 8px; bottom: -4px !important; border-radius: 50%; background: var(--ac); filter: blur(14px); opacity: 0.9; }
  .light.held .edge { width: 820px; }
  /* a very fine grain keeps the dark gradients free of steps */
  .grain { position: absolute; left: 0; right: 0; bottom: 0; height: 420px; pointer-events: none; opacity: 0.05; mix-blend-mode: screen; -webkit-mask-image: linear-gradient(0deg, #000 40%, transparent); mask-image: linear-gradient(0deg, #000 40%, transparent);
    background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='180' height='180'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='2' stitchTiles='stitch'/%3E%3CfeColorMatrix type='saturate' values='0'/%3E%3C/filter%3E%3Crect width='180' height='180' filter='url(%23n)'/%3E%3C/svg%3E"); }

  .badge { position: absolute; top: 10px; right: 12px; min-width: 22px; height: 22px; padding: 0 6px; box-sizing: border-box; border-radius: 11px; background: var(--ac); color: #0b0d15; font-style: normal; font-size: 0.8125rem; font-weight: 800; line-height: 22px; text-align: center; box-shadow: 0 0 0 3px #07080d; }
  /* a dot without a number */
  .ti[data-cc="more"] .badge { min-width: 10px; width: 10px; height: 10px; padding: 0; top: 24px; right: 18px; }
  .on { position: absolute; left: 50%; bottom: 12px; translate: -50% 0; width: 18px; height: 4px; border-radius: 2px; background: var(--ac); }

  .name { position: absolute; left: 0; bottom: 134px; width: 0; transition: transform 0.42s var(--ease), opacity 0.3s; pointer-events: none; }
  .name.away { opacity: 0.5; }
  .name span { position: absolute; left: 0; bottom: 0; translate: -50% 0; display: flex; align-items: baseline; gap: 12px; white-space: nowrap; text-shadow: 0 2px 12px rgba(0, 0, 0, 0.8); }
  .name b { font-size: 1.375rem; font-weight: 680; letter-spacing: -0.01em; }
  .name em { font-style: normal; font-weight: 520; font-size: 1.125rem; color: var(--dim); max-width: 460px; overflow: hidden; text-overflow: ellipsis; }

  /* cards: what is going on */
  .cards { position: absolute; z-index: 1; left: 0; right: 0; bottom: 214px; display: flex; justify-content: center; gap: 22px; animation: rise 0.5s 0.05s var(--ease) both; }
  .card { position: relative; width: 420px; height: 236px; border-radius: 38px; overflow: hidden; display: flex; flex-direction: column; justify-content: flex-end; gap: 16px; padding: 24px 28px; text-align: left; color: var(--ink); background: #11131c; --lg-shadow: 0 24px 60px -10px rgba(0, 0, 0, 0.6); }
  .card:not(.text) { box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.28), 0 24px 60px -10px rgba(0, 0, 0, 0.6); }
  .card::before { z-index: 3; }
  .card.wide { width: 940px; height: auto; min-height: 236px; }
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

  /* a panel rises from its icon */
  .pane { position: absolute; z-index: 2; bottom: 142px; --lg-fill: #1a1c25; translate: -50% 0; width: 700px; max-height: 800px; overflow: hidden auto; scrollbar-width: none; padding: 30px 20px 20px; border-radius: 44px; display: flex; flex-direction: column; gap: 4px; animation: pop 0.36s var(--ease) both; transform-origin: 50% 100%; }
  .pane.slim { width: 440px; padding-top: 20px; }
  .pane.grid { width: 880px; padding: 26px 24px 20px; }
  .pane.grid .h3 { padding: 0 8px 6px; }
  .gh { font-size: 0.9375rem; font-weight: 700; color: var(--dim); padding: 10px 8px 6px; }
  .groups { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); grid-auto-flow: row dense; gap: 6px 10px; }
  .grp { grid-column: span var(--n); display: flex; flex-direction: column; min-width: 0; }
  .mg { flex: 1; display: grid; grid-template-columns: repeat(var(--n), minmax(0, 1fr)); gap: 10px; }
  .mi { display: flex; flex-direction: column; align-items: center; justify-content: flex-start; gap: 8px; min-height: 142px; padding: 18px 10px 14px; border-radius: 28px; text-align: center; color: var(--ink); min-width: 0; }
  .mi:focus { transform: scale(1.04); }
  .mi small { max-width: 100%; margin-top: -6px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font-size: 0.9375rem; font-weight: 500; color: var(--lg-sub); }
  .ic { position: relative; width: 60px; height: 60px; display: grid; place-items: center; flex: none; border-radius: 22px; background: rgba(255, 255, 255, 0.09); }
  .mi:focus .ic { background: rgba(10, 12, 20, 0.08); }
  .ic .badge { top: -5px; right: -6px; }
  .ic .on { bottom: 5px; }
  .ml { max-width: 100%; font-size: 1.0625rem; font-weight: 640; line-height: 1.22; overflow-wrap: anywhere; hyphens: auto; display: -webkit-box; -webkit-line-clamp: 2; line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
  .pane > .lg-pill.cust { align-self: flex-end; margin: 14px 0 0; }
  @keyframes pop { from { opacity: 0; transform: translateY(34px) scale(0.97); } }
  .h3 { font-size: 1.75rem; font-weight: 720; letter-spacing: -0.02em; padding: 4px 18px 20px; }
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

  .edit { position: absolute; z-index: 2; left: 50%; bottom: 154px; translate: -50% 0; width: 1100px; max-height: 850px; overflow: hidden auto; scrollbar-width: none; box-sizing: border-box; padding: 28px 30px 22px; border-radius: 44px; display: flex; flex-direction: column; align-items: center; gap: 6px; text-align: center; animation: rise 0.4s var(--ease) both; background: #1a1c25; border: 1px solid rgba(255, 255, 255, 0.13); box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.2), 0 30px 70px -16px rgba(0, 0, 0, 0.8); }
  .et { font-size: 1.875rem; font-weight: 740; letter-spacing: -0.025em; }
  .es { font-size: 1.125rem; color: var(--dim); }
  .eacts { display: flex; flex-wrap: wrap; justify-content: center; gap: 12px; margin-top: 10px; flex: none; }
  .edit .gh { padding: 12px 0 0; }
  .eacts .picked { background: color-mix(in srgb, var(--ac) 45%, transparent); }
  .eacts .ghost:not(:focus) { opacity: 0.72; }
</style>
