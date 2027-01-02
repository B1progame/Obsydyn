<script lang="ts">
  import { isHeroic } from './types'
  import Art from './Art.svelte'
  import Icon from './Icon.svelte'
  import Row from './Row.svelte'
  import GameNews from './GameNews.svelte'
  import GameStream from './GameStream.svelte'
  import Entry from './Entry.svelte'
  import ConfigEditor from './ConfigEditor.svelte'
  import ButtonStyle from './ButtonStyle.svelte'
  import GameExtras from './GameExtras.svelte'
  import PadGameNote from './PadGameNote.svelte'
  import AddSteam from './AddSteam.svelte'
  import PerfCard from './PerfCard.svelte'
  import ModManager from './ModManager.svelte'
  import PerfHistory from './PerfHistory.svelte'
  import HandheldCard from './HandheldCard.svelte'
  import SavesCard from './SavesCard.svelte'
  import Gallery from './Gallery.svelte'
  import GameTrophyCard from './GameTrophyCard.svelte'
  import GamePlayers from './GamePlayers.svelte'
  import CloudChip from './CloudChip.svelte'
  import GameLanguage from './GameLanguage.svelte'
  import GamePlayerName from './GamePlayerName.svelte'
  import GameWithPrograms from './GameWithPrograms.svelte'
  import GameLook from './GameLook.svelte'
  import ProtonSettings from './ProtonSettings.svelte'
  import { app, playSecs, lastPlayedText, playGame, pv, setP, gs, setG, toast, profile, rescan, lookOf, openOv, isFav, toggleFav, identOf } from './state.svelte'
  import { desk } from './desk.svelte'
  import { t } from './i18n'
  import { tr, tf } from './lang.svelte'
  import PlayTime from './PlayTime.svelte'
  import { openStats } from './stats.svelte'
  import { splitEnv, joinEnv } from './launchenv'
  import { opts } from './Opt'
  import { api, type ConfigFile } from './api'
  import { focusFirst, backHandlers } from './nav'
  import AskText from './AskText.svelte'
  import { collections, toggleIn, addCollection, isCouch } from './playing.svelte'
  import ProgressBar from './ProgressBar.svelte'
  import SteamExtras from './SteamExtras.svelte'
  import SteamStart from './SteamStart.svelte'
  import XboxNote from './XboxNote.svelte'
  import { setBootGame } from './start.svelte'
  import { install, jobFor, pause as dlPause, resume as dlResume, cancel as dlCancel, detail as dlDetail, rows as dlRows } from './dl.svelte'

  const g = $derived(app.detailFor!)
  const run = $derived(app.running.find(r => r.game === g.id))
  const steamId = $derived(g.source === 'steam' ? g.native_id ?? '' : '')
  // the settings below the game, in a few tabs; Compatibility only where it can apply (Linux)
  const tabList = $derived([
    { id: 'start', label: 'Start' }, ...(app.platform === 'linux' ? [{ id: 'compat', label: 'Compatibility' }] : []),
    { id: 'media', label: 'Gallery' }, { id: 'trophies', label: 'Achievements' }, { id: 'controls', label: 'Controls' }, { id: 'display', label: 'Display' }, ...(g.installed ? [{ id: 'mods', label: 'Mods' }] : []), { id: 'files', label: 'Files' }, { id: 'advanced', label: 'Advanced' },
  ])
  let tab = $state('start')
  let tabsEl = $state<HTMLDivElement | null>(null)
  $effect(() => { g.id; tab = 'start' })
  let newCol = $state(false)
  const cols = $derived(collections())
  const steamUrl = (u: string) => api.openUrl(u).catch(e => toast(String(e)))
  // the install queue: this game's download, when there is one
  // a Heroic game is installed in Heroic, not through Obsydyn's own queue
  const heroic = $derived(isHeroic(g))
  const store = $derived(heroic ? '' : g.source === 'steam' ? 'steam' : g.source === 'epic' || g.source === 'gog' ? g.source : '')
  const inHeroic = () => api.heroicInstall(g.id).then(() => toast('Opening in Heroic')).catch(e => toast(String(e)))
  const job = $derived(store && g.native_id ? jobFor(store, g.native_id) : undefined)
  const jobRow = $derived(job ? dlRows().find(r => r.id === job.id) : undefined)
  const k = (key: string, d: string) => pv(`${g.id}:${key}`, d)
  const set = (key: string, v: string | boolean | number) => setP(`${g.id}:${key}`, String(v))

  // how this game starts: what the scan found, and what the person changed (applied by the app on Play)
  type Over = { exe: string; args: string; cwd: string; env: string; keep_launcher: boolean }
  const over = $derived<Over>({ exe: '', args: '', cwd: '', env: '', keep_launcher: false, ...(() => { try { return JSON.parse(gs('launch:' + g.id, '{}')) } catch { return {} } })() })
  const changed = $derived(!!(over.exe || over.args || over.cwd || over.env || over.keep_launcher))
  let pager = $state<HTMLDivElement | null>(null)
  let scrolled = $state(0)
  let found = $state('')
  let files = $state<ConfigFile[] | null>(null)
  let open = $state<ConfigFile | null>(null)
  let edit = $state<{ key: Exclude<keyof Over, 'keep_launcher'>; title: string; hint: string } | null>(null)

  $effect(() => {
    const id = g.id
    found = ''; files = null
    api.launchInfo(id).then(v => { if (id === g.id) found = v }).catch(() => {})
    api.gameConfigs(id).then(v => { if (id === g.id) files = v }).catch(() => { if (id === g.id) files = [] })
    setTimeout(() => focusFirst('[data-default]'), 80)
  })
  async function saveOver(key: Exclude<keyof Over, 'keep_launcher'>, v: string) {
    const next = { ...over, [key]: key === 'env' ? splitEnv(v) : v.trim() }
    const empty = !next.exe && !next.args && !next.cwd && !next.env && !next.keep_launcher
    await setG('launch:' + g.id, empty ? '' : JSON.stringify(next))
    edit = null
    toast(empty ? 'Starts as found again' : 'Saved. Used the next time you press Play.')
  }
  async function resetOver() { await setG('launch:' + g.id, ''); toast('Starts as found again'); refreshFound() }
  // whether Play opens the game's own launcher window or the real game behind it
  async function setSkip(skip: boolean) {
    const next = { ...over, keep_launcher: !skip }
    const empty = !next.exe && !next.args && !next.cwd && !next.env && !next.keep_launcher
    await setG('launch:' + g.id, empty ? '' : JSON.stringify(next))
    refreshFound()
  }
  const learned = $derived(found.startsWith('learned|'))
  const shown = $derived(found.replace(/^learned\|/, ''))
  async function forgetLearned() { await setG('learned:' + g.id, ''); toast('Starts as found again'); refreshFound() }
  function refreshFound() { const id = g.id; api.launchInfo(id).then(v => { if (id === g.id) found = v }).catch(() => {}) }
  async function removeAdded() {
    const { id, title } = g
    try { await api.removeGame(id) } catch (e) { toast(String(e)); return }
    app.detailFor = null; await rescan(); toast(title + ' was removed')
  }
  $effect(() => {
    if (!edit) return
    backHandlers._page = () => (edit = null)
    return () => { delete backHandlers._page }
  })
  function leave() { app.detailFor = null }
  function close() { api.quitGame(g.id).then(() => toast('Asked the game to close…')).catch(e => toast(String(e))) }
</script>

{#if g}
<section class="page">
  <div class="back"><Art {g} pos={g.img?.logo ? '85% 40%' : '62% 40%'} full /></div>
  <div class="shade"></div>

  <div class="dim" style:opacity={Math.min(1, scrolled / 520)}></div>
  <div class="pager scroll" bind:this={pager} onscroll={() => (scrolled = pager?.scrollTop ?? 0)}>
  <div class="head" onfocusin={() => pager?.scrollTo({ top: 0, behavior: 'smooth' })}>
    <button class="btn round plain-ring" data-f onclick={leave} aria-label={t('back')}><Icon name="left" size={28} /></button>
    <div class="eyebrow">{g.sub}</div>
    <h1 class="h1">{g.title}</h1>
    <div class="acts">
      {#if !g.installed && job}<button class="btn primary" data-f data-default onclick={() => openOv('downloads')}><Icon name="download" size={26} />Downloading</button>
      {:else if !g.installed && heroic}<button class="btn primary" data-f data-default onclick={inHeroic}><Icon name="download" size={26} />{tr('Install with Heroic')}</button>
      {:else if !g.installed && store && g.native_id}<button class="btn primary" data-f data-default onclick={() => install({ store, app: g.native_id!, title: g.title, game: g.id })}><Icon name="download" size={26} />Install</button>
      {:else}<button class="btn primary" data-f data-default onclick={() => playGame(g)}><Icon name="play" size={26} />{run || playSecs(g) > 0 ? t('resume') : t('play')}</button>{/if}
      {#if jobRow && job}
        <div class="dlbox"><ProgressBar value={job.state === 'queued' ? 0 : jobRow.pct} label={job.state === 'paused' ? 'Install paused' : 'Installing'} detail={dlDetail(jobRow)} />
          {#if !job.external}{#if job.state === 'paused'}<button class="btn sm" data-f onclick={() => dlResume(job.id)}><Icon name="play" size={20} />Resume</button>{:else}<button class="btn sm" data-f onclick={() => dlPause(job.id)}><Icon name="pause" size={20} />Pause</button>{/if}<button class="btn sm" data-f onclick={() => dlCancel(job.id)}>Cancel</button>{/if}</div>
      {/if}
      {#if run}
        <button class="btn" data-f onclick={close}><Icon name="x" size={24} />{t('quit')}</button>
        {#if run.force_offered}<button class="btn danger" data-f onclick={() => api.forceQuit(g.id).catch(e => toast(String(e)))}>{t('force')}</button>{/if}
      {/if}
      <button class="btn" data-f onclick={() => openStats(g.id)}><Icon name="chart" size={24} />Play details</button>
      {#if run}<p class="muted">{tr('Obsydyn does not pause games. Save or pause inside the game before you switch away.')}</p>{/if}
      <div class="facts">
        <PlayTime {g} />
        <span><b>{lastPlayedText(g) || t('never')}</b>{t('lastplayed')}</span>
        {#if !g.installed}<span><b>{heroic ? tr('Not installed') : t('missing')}</b></span>{/if}
        {#if steamId}<span class="chipbox"><CloudChip id={g.id} /></span>{/if}
      </div>
      <PadGameNote {g} />
      <GameNews {g} />
    </div>
    <div class="more" class:gone={scrolled > 40}><Icon name="down" size={22} />Game settings</div>
  </div>

<div class="grid">
    <div class="col">
      <div class="tabs" bind:this={tabsEl} role="tablist" aria-label={tr('Game settings')}>
        {#each tabList as tb (tb.id)}<button class="tab lg-pill sm" class:on={tab === tb.id} role="tab" aria-selected={tab === tb.id} data-f onclick={() => { tab = tb.id; if (pager && tabsEl) pager.scrollTo({ top: pager.scrollTop + tabsEl.getBoundingClientRect().top - 130, behavior: 'smooth' }) }}>{tr(tb.label)}</button>{/each}
      </div>

      {#if tab === 'start'}
      <GamePlayers {g} compact onopen={() => { tab = 'files' }} />
      {#if steamId && g.installed}<SteamStart {g} />{/if}
      <Row label="Program" desc={over.exe ? 'Your choice' : learned ? 'Learned from your last play: ' + shown : found ? 'As found: ' + shown : 'As found'} kind="button" value={over.exe ? over.exe.split(/[\\/]/).pop() : 'Change'} onclick={() => (edit = { key: 'exe', title: 'Program to start', hint: 'The full path of the game\'s program, a script or another launcher. Empty: as found.' })} />
      <Row label="Launch options" desc="Added after the program, for example -dx11 or --fullscreen" kind="button" value={over.args || 'None'} onclick={() => (edit = { key: 'args', title: 'Launch options', hint: 'Separated by spaces. Quotes keep spaces inside one option.' })} />
      <Row label="Environment" desc={tf('For example {0}', 'DXVK_HUD=fps; PROTON_ENABLE_NVAPI=1')} kind="button" value={over.env ? over.env.split('\n').length + ' set' : 'None'} onclick={() => (edit = { key: 'env', title: 'Environment', hint: 'NAME=value, separated by semicolons.' })} />
      {#if learned && !over.exe}<Row label="Forget the learned start" desc="Obsydyn saw how this game really runs and starts it that way. Forget it to start as found again." kind="button" value="Forget" onclick={forgetLearned} />{/if}
      <Row label="Skip the game's launcher" desc="Play opens the game itself, not its own launcher window, where Obsydyn can tell the two apart" kind="toggle" on={!over.keep_launcher} onchange={v => setSkip(!!v)} />
      {#if g.installed}<Row label="Start this on boot" desc="When Obsydyn opens with the PC, this game starts after 5 seconds, with the settings saved here. B stays on Home." kind="toggle" on={gs('boot_game') === g.id} onchange={v => setBootGame(g, !!v)} />{/if}
      {#if changed}<Row label="Start as found" desc="Forget your changes to how it starts" kind="button" value="Reset" onclick={resetOver} />{/if}
      {/if}

      {#if tab === 'start' && g.installed}<HandheldCard {g} />{/if}

      {#if tab === 'compat'}
      <ProtonSettings {g} />
      {/if}

      {#if tab === 'controls'}
      {#if steamId}<Row label="Controller layout" desc="Steam Input: buttons, sticks and gyro for this game" kind="button" value="Open" onclick={() => steamUrl('steam://controllerconfig/' + steamId)} />{/if}
      {#if steamId}<XboxNote {steamId} />{/if}
      <ButtonStyle id={g.id} />
      <Row label="Couch co-op" desc={'Shows in Party mode. ' + (gs('coopsteam:' + g.id) === 'true' ? 'Steam says it has local co-op or split screen.' : 'Turn on for games you play together on one screen.')} kind="toggle" on={isCouch(g)} onchange={v => setP('couch:' + g.id, v ? 'true' : 'false')} />
      {/if}

      {#if tab === 'display'}
      <GameStream {g} />
      {#if desk.borderless}<Row label="Fullscreen windowed" desc="Opens without a frame, covering the screen" kind="cycle" value={gs('borderless:' + g.id, 'auto')} options={[{ v: 'auto', l: 'Automatic' }, { v: 'on', l: 'Borderless' }, { v: 'off', l: 'Leave as the game does' }]} onchange={v => setG('borderless:' + g.id, String(v))} />{/if}
      <div class="sub">Pictures</div>
      <Row label="Cover" desc="The picture on Home and in the Library" kind="button" value={lookOf(g.id).tile ? 'Your choice' : 'Change'} onclick={() => { app.pic = { g, kind: 'tile' }; openOv('look') }} />
      <Row label="Background" desc="Behind the game on Home" kind="button" value={lookOf(g.id).hero ? 'Your choice' : 'Change'} onclick={() => { app.pic = { g, kind: 'hero' }; openOv('look') }} />
      <Row label="Logo" desc="The title on Home" kind="button" value={lookOf(g.id).logo ? 'Your choice' : 'Change'} onclick={() => { app.pic = { g, kind: 'logo' }; openOv('look') }} />
      <Row label="Background motion" desc="For this game. Trailers come from Steam and start after a moment, muted." kind="cycle" value={gs('motion:' + g.id, 'default')} options={[{ v: 'default', l: 'Like all games' }, { v: 'still', l: 'Still' }, { v: 'drift', l: 'Slow motion' }, { v: 'trailer', l: 'Trailer' }, { v: 'scene', l: 'Living scene' }]} onchange={v => setG('motion:' + g.id, v === 'default' ? '' : String(v))} />
      <GameLook {g} />
      {#if g.installed}<PerfCard {g} /><PerfHistory {g} />{/if}
      {/if}

      {#if tab === 'mods'}
      <ModManager {g} />
      {/if}

      {#if tab === 'media'}<Gallery {g} />{/if}
      {#if tab === 'trophies'}<GameTrophyCard {g} />{/if}

      {#if tab === 'files'}
      <Row label="Game folder" kind="button" value="Open" onclick={() => api.openGameFolder(g.id).catch(e => toast(String(e)))} />
      <AddSteam {g} />
      <div class="sub">Settings files</div>
      {#if files === null}<div class="lead">Looking for settings files…</div>
      {:else if !files.length}<div class="lead">No settings files found. Many games keep settings inside the game, in the registry or in the cloud.</div>
      {:else}
      {#each files as f (f.path)}
      <Row label={f.name} desc="{f.place} · {f.path}" kind="button" value={f.backed_up ? 'Changed' : 'Edit'} onclick={() => (open = f)} />
      {/each}
      {/if}
      <SavesCard {g} />
      <GamePlayers {g} />
      {#if steamId}<SteamExtras {g} {steamId} />{/if}
      {/if}

      {#if tab === 'advanced'}
      <GameLanguage {g} />
      <GamePlayerName {g} />
      <GameWithPrograms {g} />
      <div class="sub">Collections</div>
      {#each Object.keys(cols) as c}<Row label={c} kind="toggle" on={cols[c].includes(g.id)} onchange={() => toggleIn(c, g.id)} />{/each}
      <Row label="New collection" desc="For example Co-op, Racing, With the kids" kind="button" value="Add" onclick={() => (newCol = true)} />
      <Row label="Favorite" desc="Favorites get a shelf of their own at the top of the library, and a filter." kind="toggle" on={isFav(g.id)} onchange={() => toggleFav(g.id)} />
      <Row label="Completed" desc="You finished it. It counts toward your completed games under Home, Your play." kind="toggle" on={pv('done:' + g.id) === 'true'} onchange={v => setP('done:' + g.id, v ? 'true' : 'false')} />
      <div class="sub">Profiles</div>
      <Row label="Sharing" kind="cycle" value={k('share', 'Always allow')} options={opts('Always allow', 'Ask the owner', 'Block')} onchange={v => set('share', v)} desc="Whether other profiles may start this game." />
      {#if g.source === 'native'}
      <Row label="Which game is this?" desc="Pick the game to get its name, pictures and store data. Play time and start settings stay." kind="button" value={identOf(g.id)?.by === 'auto' ? 'Recognised' : identOf(g.id)?.by === 'user' ? 'Your choice' : 'Change'} onclick={() => { app.which = g; openOv('which') }} />{/if}
      {#if g.id.startsWith('native:custom:')}<Row label="Remove from the library" desc="You added this game by hand" kind="button" danger value="Remove" onclick={removeAdded} />{:else if g.id.startsWith('native:folder:')}<Row label="Remove from the library" desc="Found in one of your game folders. It is not offered again." kind="button" danger value="Remove" onclick={removeAdded} />{/if}
      <GameExtras {g} />
      {/if}
    </div>
  </div>
  </div>
</section>
{/if}

{#if newCol}<AskText title="Name of the collection" placeholder="For example Co-op" onsave={v => addCollection(v, g.id)} onclose={() => (newCol = false)} />{/if}
{#if edit}
  <Entry title={edit.title} hint={edit.hint} path={edit.key === 'exe'} value={edit.key === 'env' ? joinEnv(over.env) : over[edit.key]} onsave={v => edit && saveOver(edit.key, v)} />
{/if}
{#if open}
  <ConfigEditor file={open} onclose={() => { open = null; api.gameConfigs(g.id).then(v => (files = v)).catch(() => {}) }} />
{/if}

<style>
  .page { position: absolute; inset: 0; z-index: 20; animation: in 0.5s var(--ease); }
  @keyframes in { from { opacity: 0; transform: scale(1.015); } }
  .back { position: absolute; inset: 0; }
  .shade { position: absolute; inset: 0; background: linear-gradient(90deg, rgba(5, 6, 10, 0.78) 0%, rgba(5, 6, 10, 0.3) 46%, rgba(5, 6, 10, 0) 72%), linear-gradient(0deg, rgba(5, 6, 10, 0.95) 0%, rgba(5, 6, 10, 0.4) 40%, rgba(5, 6, 10, 0) 62%), linear-gradient(180deg, rgba(5, 6, 10, 0.5) 0%, rgba(5, 6, 10, 0) 22%); }
  .pager { position: absolute; inset: 0; overflow-y: auto; scrollbar-width: none; }
  .pager::-webkit-scrollbar { display: none; }
  /* the pager fills the screen, so the generic fade at its own edge would sit under the top bar: fade out just below the bar instead */
  .pager:global(.scroll[data-fade]:not(.nofade)) { -webkit-mask-image: linear-gradient(180deg, transparent 0, transparent 120px, #000 calc(120px + var(--ft, 0px)), #000 calc(100% - var(--fb, 0px)), transparent 100%); mask-image: linear-gradient(180deg, transparent 0, transparent 120px, #000 calc(120px + var(--ft, 0px)), #000 calc(100% - var(--fb, 0px)), transparent 100%); }
  .dim { position: absolute; inset: 0; background: rgba(5, 6, 10, 0.82); pointer-events: none; }
  /* the first screen: only the game, Play and the facts; settings start below it */
  .head { position: relative; height: 1080px; box-sizing: border-box; padding: 0 0 120px 150px; width: 1770px; display: flex; flex-direction: column; justify-content: flex-end; gap: 18px; }
  .more { position: absolute; left: 150px; bottom: 40px; display: flex; align-items: center; gap: 10px; font-size: 1.0625rem; font-weight: 650; color: var(--faint); transition: opacity 0.3s; animation: nudge 2.4s ease-in-out infinite; }
  .more.gone { opacity: 0; }
  @keyframes nudge { 50% { transform: translateY(5px); } }
  .head .h1 { font-size: 6rem; font-weight: 800; letter-spacing: -0.04em; line-height: 0.98; text-shadow: 0 8px 50px rgba(0, 0, 0, 0.5); }
  .btn.round.plain-ring { position: absolute; left: 82px; top: 150px; width: 56px; height: 56px; padding: 0; }
  .head .eyebrow { margin-left: 0; }
  .head h1 { margin-left: 0; }
  .acts { display: flex; flex-wrap: wrap; align-items: center; gap: 16px; row-gap: 22px; margin-top: 8px; }
  .dlbox { display: flex; align-items: center; gap: 14px; min-width: 460px; }
  /* the facts keep each value on one line; with many buttons they move to their own line as one block */
  /* a row of its own under the buttons, so that down from Play lands on the time */
  .facts { display: flex; flex: none; flex-basis: 100%; max-width: 100%; flex-wrap: wrap; align-items: flex-start; gap: 10px 40px; margin-left: 8px; }
  .facts span { display: flex; flex-direction: column; white-space: nowrap; gap: 4px; font-size: 1.0625rem; color: var(--faint); font-weight: 550; }
  .chipbox { justify-content: flex-end; }
  .facts b { font-size: 1.375rem; color: var(--ink); font-weight: 650; }
  .grid { position: relative; padding: 0 96px 120px; }
  /* the same heading in every tab, also in the parts that are their own components */
  .col :global(.sub) { font-size: 0.9375rem; font-weight: 700; letter-spacing: 0.12em; text-transform: uppercase; color: var(--faint); margin: 18px 4px 2px; }
  .col :global(.sub:first-child) { margin-top: 0; }
  .tabs { scroll-margin-top: 130px; display: flex; flex-wrap: wrap; gap: 10px; margin-bottom: 10px; }
  .tab { height: 52px; padding: 0 20px; font-size: 1.0625rem; color: var(--dim); }
  .tab.on { color: var(--ink); background: linear-gradient(180deg, color-mix(in srgb, var(--ac) 46%, rgba(255, 255, 255, 0.2)), color-mix(in srgb, var(--ac) 24%, rgba(20, 24, 50, 0.6))); }
  .tab.on:focus { color: #0a0c14; }
  .col { display: flex; flex-direction: column; gap: 12px; max-width: 1100px; }
</style>
