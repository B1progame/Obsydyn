<script lang="ts">
  import Art from './Art.svelte'
  import Icon from './Icon.svelte'
  import Row from './Row.svelte'
  import Entry from './Entry.svelte'
  import ConfigEditor from './ConfigEditor.svelte'
  import { app, playSecs, lastPlayedText, playGame, pv, setP, gs, setG, toast, profile, rescan, lookOf, openOv } from './state.svelte'
  import { t, duration } from './i18n'
  import { opts } from './Opt'
  import { api, type ConfigFile } from './api'
  import { focusFirst, backHandlers } from './nav'

  const g = $derived(app.detailFor!)
  const run = $derived(app.running.find(r => r.game === g.id))
  const k = (key: string, d: string) => pv(`${g.id}:${key}`, d)
  const set = (key: string, v: string | boolean | number) => setP(`${g.id}:${key}`, String(v))

  // how this game starts: what the scan found, and what the person changed (applied by the app on Play)
  type Over = { exe: string; args: string; cwd: string; env: string }
  const over = $derived<Over>({ exe: '', args: '', cwd: '', env: '', ...(() => { try { return JSON.parse(gs('launch:' + g.id, '{}')) } catch { return {} } })() })
  const changed = $derived(!!(over.exe || over.args || over.cwd || over.env))
  let found = $state('')
  let files = $state<ConfigFile[] | null>(null)
  let open = $state<ConfigFile | null>(null)
  let edit = $state<{ key: keyof Over; title: string; hint: string } | null>(null)

  $effect(() => {
    const id = g.id
    found = ''; files = null
    api.launchInfo(id).then(v => (found = v)).catch(() => {})
    api.gameConfigs(id).then(v => (files = v)).catch(() => (files = []))
    setTimeout(() => focusFirst('[data-default]'), 80)
  })
  async function saveOver(key: keyof Over, v: string) {
    const next = { ...over, [key]: key === 'env' ? v.split(';').map(x => x.trim()).filter(Boolean).join('\n') : v.trim() }
    const empty = !next.exe && !next.args && !next.cwd && !next.env
    await setG('launch:' + g.id, empty ? '' : JSON.stringify(next))
    edit = null
    toast(empty ? 'Starts as found again' : 'Saved. Used the next time you press Play.')
  }
  async function resetOver() { await setG('launch:' + g.id, ''); toast('Starts as found again') }
  async function removeAdded() { await api.removeGame(g.id); app.detailFor = null; await rescan(); toast(g.title + ' was removed') }
  $effect(() => {
    if (!edit) return
    backHandlers._page = () => (edit = null)
    return () => { delete backHandlers._page }
  })
  function leave() { app.detailFor = null }
  function close() { api.quitGame(g.id).then(() => toast('Asked the game to close…')) }
</script>

{#if g}
<section class="page">
  <div class="back"><Art {g} pos="62% 40%" full /></div>
  <div class="shade"></div>

  <div class="head">
    <button class="btn round plain-ring" data-f onclick={leave} aria-label={t('back')}><Icon name="left" size={28} /></button>
    <div class="eyebrow">{g.sub}</div>
    <h1 class="h1">{g.title}</h1>
    <div class="acts">
      <button class="btn primary" data-f data-default onclick={() => playGame(g)}><Icon name="play" size={26} />{run || playSecs(g) > 0 ? t('resume') : t('play')}</button>
      {#if run}
        <button class="btn" data-f onclick={close}><Icon name="x" size={24} />{t('quit')}</button>
        {#if run.force_offered}<button class="btn danger" data-f onclick={() => api.forceQuit(g.id)}>{t('force')}</button>{/if}
      {/if}
      <div class="facts">
        <span><b>{duration(playSecs(g))}</b>{t('played')} · {profile()?.name}</span>
        <span><b>{lastPlayedText(g) || t('never')}</b>{t('lastplayed')}</span>
        {#if !g.installed}<span><b>{t('missing')}</b></span>{/if}
      </div>
    </div>
  </div>

  <div class="grid scroll">
    <div class="col">
      <div class="sub">Start</div>
      <Row label="Program" desc={over.exe ? 'Your choice' : found ? 'As found: ' + found : 'As found'} kind="button" value={over.exe ? over.exe.split(/[\\/]/).pop() : 'Change'} onclick={() => (edit = { key: 'exe', title: 'Program to start', hint: 'The full path of the game\'s program, a script or another launcher. Empty: as found.' })} />
      <Row label="Launch options" desc="Added after the program, for example -dx11 or --fullscreen" kind="button" value={over.args || 'None'} onclick={() => (edit = { key: 'args', title: 'Launch options', hint: 'Separated by spaces. Quotes keep spaces inside one option.' })} />
      <Row label="Environment" desc="For example DXVK_HUD=fps; PROTON_ENABLE_NVAPI=1" kind="button" value={over.env ? over.env.split('\n').length + ' set' : 'None'} onclick={() => (edit = { key: 'env', title: 'Environment', hint: 'NAME=value, separated by semicolons.' })} />
      {#if changed}<Row label="Start as found" desc="Forget your changes to how it starts" kind="button" value="Reset" onclick={resetOver} />{/if}
      <Row label="Game folder" kind="button" value="Open" onclick={() => api.openGameFolder(g.id).catch(e => toast(String(e)))} />

      <div class="sub">Settings files</div>
      {#if files === null}<div class="lead">Looking for settings files…</div>
      {:else if !files.length}<div class="lead">No settings files found. Many games keep settings inside the game, in the registry or in the cloud.</div>
      {:else}
        {#each files as f (f.path)}
          <Row label={f.name} desc="{f.place} · {f.path}" kind="button" value={f.backed_up ? 'Changed' : 'Edit'} onclick={() => (open = f)} />
        {/each}
      {/if}

      <div class="sub">Look</div>
      <Row label="Cover" desc="The picture on Home and in the Library" kind="button" value={lookOf(g.id).tile ? 'Your choice' : 'Change'} onclick={() => { app.pic = { g, kind: 'tile' }; openOv('look') }} />
      <Row label="Background" desc="Behind the game on Home" kind="button" value={lookOf(g.id).hero ? 'Your choice' : 'Change'} onclick={() => { app.pic = { g, kind: 'hero' }; openOv('look') }} />
      <Row label="Logo" desc="The title on Home" kind="button" value={lookOf(g.id).logo ? 'Your choice' : 'Change'} onclick={() => { app.pic = { g, kind: 'logo' }; openOv('look') }} />
      <Row label="Background motion" desc="For this game. Trailers come from Steam and start after a moment, muted." kind="cycle" value={gs('motion:' + g.id, 'default')} options={[{ v: 'default', l: 'Like all games' }, { v: 'still', l: 'Still' }, { v: 'drift', l: 'Slow motion' }, { v: 'trailer', l: 'Trailer' }, { v: 'scene', l: 'Living scene' }]} onchange={v => setG('motion:' + g.id, v === 'default' ? '' : String(v))} />

      <div class="sub">Profiles</div>
      <Row label="Sharing" kind="cycle" value={k('share', 'Always allow')} options={opts('Always allow', 'Ask the owner', 'Block')} onchange={v => set('share', v)} desc="Whether other profiles may start this game." />
      {#if g.id.startsWith('native:custom:')}<Row label="Remove from the library" desc="You added this game by hand" kind="button" danger value="Remove" onclick={removeAdded} />{/if}
    </div>
  </div>
</section>
{/if}

{#if edit}
  <Entry title={edit.title} hint={edit.hint} value={edit.key === 'env' ? over.env.split('\n').join('; ') : over[edit.key]} onsave={v => edit && saveOver(edit.key, v)} />
{/if}
{#if open}
  <ConfigEditor file={open} onclose={() => { open = null; api.gameConfigs(g.id).then(v => (files = v)).catch(() => {}) }} />
{/if}

<style>
  .page { position: absolute; inset: 0; z-index: 20; animation: in 0.5s var(--ease); }
  @keyframes in { from { opacity: 0; transform: scale(1.015); } }
  .back { position: absolute; inset: 0; }
  .shade { position: absolute; inset: 0; background: linear-gradient(90deg, rgba(5, 6, 10, 0.78) 0%, rgba(5, 6, 10, 0.3) 46%, rgba(5, 6, 10, 0) 72%), linear-gradient(0deg, rgba(5, 6, 10, 0.95) 0%, rgba(5, 6, 10, 0.4) 40%, rgba(5, 6, 10, 0) 62%), linear-gradient(180deg, rgba(5, 6, 10, 0.5) 0%, rgba(5, 6, 10, 0) 22%); }
  .head { position: absolute; left: 150px; top: 150px; width: 1200px; display: flex; flex-direction: column; gap: 18px; }
  .head .h1 { font-size: 6rem; font-weight: 800; letter-spacing: -0.04em; line-height: 0.98; text-shadow: 0 8px 50px rgba(0, 0, 0, 0.5); }
  .btn.round.plain-ring { position: absolute; left: -62px; top: 0; width: 56px; height: 56px; padding: 0; }
  .head .eyebrow { margin-left: 0; }
  .head h1 { margin-left: 0; }
  .acts { display: flex; align-items: center; gap: 16px; margin-top: 8px; }
  .facts { display: flex; gap: 40px; margin-left: 24px; }
  .facts span { display: flex; flex-direction: column; gap: 4px; font-size: 0.9375rem; color: var(--faint); font-weight: 550; }
  .facts b { font-size: 1.25rem; color: var(--ink); font-weight: 650; }
  .grid { position: absolute; left: 96px; right: 96px; top: 520px; bottom: 0; padding: 14px 20px 60px; margin: 0 -20px; overflow-y: auto; }
  .sub { font-size: 0.9375rem; font-weight: 700; letter-spacing: 0.12em; text-transform: uppercase; color: var(--faint); margin: 18px 4px 2px; }
  .sub:first-child { margin-top: 0; }
  .col { display: flex; flex-direction: column; gap: 12px; max-width: 1100px; }
</style>
