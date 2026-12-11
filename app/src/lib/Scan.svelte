<script lang="ts">
  import PathPick from './PathPick.svelte'
  import TextCaret from './TextCaret.svelte'
  import Icon from './Icon.svelte'
  import Keys from './Keys.svelte'
  import Row from './Row.svelte'
  import ProgressBar from './ProgressBar.svelte'
  import { app, closeOv, openOv, rescan, gs, setG, toast } from './state.svelte'
  import { backHandlers, focusFirst } from './nav'
  import { api, type Suggestion } from './api'
  let busy = $state(false)
  let mode = $state<'list' | 'folder' | 'game' | 'path' | 'where'>('list')
  let where = $state<{ title: string; exe: string; dir: string; root: string } | null>(null)
  let moving = $state('')
  let path = $state('')
  let sugg = $state<Suggestion[] | null>(null)
  const sources = [['Steam', ['steam'], 'Every Steam library, on every drive'], ['Epic, GOG, Amazon and Ubisoft', ['epic', 'gog', 'ubisoft'], 'Heroic, the Epic Games Launcher, Legendary, GOG Galaxy and Ubisoft Connect'], ['Xbox and Game Pass', ['xbox'], 'Windows only'], ['Minecraft', ['minecraft_java', 'minecraft_bedrock'], 'Java through Prism, Bedrock through its launcher'], ['Launcher apps', ['app'], 'Heroic, Modrinth, CurseForge, Lunar Client, RecompLauncher and more'], ['PC ports and recomps', ['recomp'], 'RecompLauncher ports and ports in your Games folder'], ['Everything else', ['native', 'lutris'], 'Games in the system menu on Linux, and games you added'], ['Emulators', ['emulator'], 'Folders of your own game files']] as [string, string[], string][]
  const count = (k: string[]) => app.games.filter(g => k.includes(g.source)).length
  async function run() {
    if (busy) return
    busy = true; app.progress = null
    const n = await rescan()
    busy = false
    toast(app.native ? (n ? `Found ${n} games` : 'No games found. Add the folder where your games are.') : 'Scanning needs the Obsydyn app. This browser view has no access to your disk.')
  }
  async function addFolder() { const l = gs('scan_roots', ''); await setG('scan_roots', (l ? l + '\n' : '') + path.trim()); path = ''; mode = 'list'; toast('Folder added'); run() }
  async function openGames() { mode = 'game'; sugg = null; sugg = await api.suggestions().catch(() => []); setTimeout(() => focusFirst(), 60) }
  /** Before adding: leave the game where it is, or copy or move its folder into Obsydyn's games folder. */
  async function add(title: string, exe: string) {
    const pref = gs('add_where', 'ask')
    if (pref === 'stay') return addHere(title, exe)
    let check: [string, string]
    try { check = await api.relocateCheck(exe) } catch (e) { toast(String(e)); return addHere(title, exe) }
    if (pref === 'copy' || pref === 'move') return bring(title, exe, pref === 'move')
    where = { title, exe, dir: check[0], root: check[1] }
    mode = 'where'
    setTimeout(() => focusFirst(), 60)
  }
  async function bring(title: string, exe: string, mv: boolean) {
    moving = mv ? 'Moving' : 'Copying'; app.progress = null
    try { const to = await api.relocateGame(exe, mv); moving = ''; await addHere(title, to) }
    catch (e) { moving = ''; toast(String(e)) }
    where = null; mode = 'game'
  }
  async function addHere(title: string, exe: string) {
    try {
      await api.addGame(title, exe, '')
      await rescan()
      sugg = sugg?.filter(s => s.exe !== exe && s.exe !== where?.exe) ?? null
      toast(`${title || 'The game'} was added`)
    } catch (e) { toast(String(e)) }
  }
  async function addPath() { const p = path.trim(); if (!p) return; path = ''; mode = 'game'; await add('', p) }
  $effect(() => { backHandlers.scan = () => (moving ? undefined : mode === 'where' ? ((where = null), (mode = 'game')) : mode === 'path' ? (mode = 'game') : mode !== 'list' ? (mode = 'list') : closeOv('scan')); return () => { delete backHandlers.scan } })
</script>

<div class="sc" data-ov>
  <div class="panel glass">
    {#if mode === 'list'}
      <div class="h2">Find games</div>
      {#if busy}{@const p = app.progress?.task === 'scan' ? app.progress : null}<ProgressBar value={p && p.total ? p.done / p.total : null} label={p?.label ? 'Looking in ' + p.label : 'Looking for games'} detail={p && p.done < p.total ? `${p.done + 1} of ${p.total}` : ''} />{/if}
      <div class="list src">
        {#each sources as s}<Row label={s[0]} desc={s[2]} value="{count(s[1])} found" />{/each}
      </div>
      <div class="acts">
        <button class="btn primary" data-f data-default onclick={run}><Icon name="refresh" size={24} />{busy ? 'Looking…' : 'Scan now'}</button>
        <button class="btn" data-f onclick={openGames}><Icon name="plus" size={24} />Add a game</button>
        <button class="btn" data-f onclick={() => (mode = 'folder')}><Icon name="folder" size={24} />Add a folder</button>
        <button class="btn" data-f onclick={() => { closeOv('scan'); openOv('analyze') }}><Icon name="shield" size={24} />Check this PC</button>
        <button class="btn" data-f onclick={() => closeOv('scan')}>{'Close'}</button>
      </div>
    {:else if mode === 'game'}
      <div class="h2">Add a game</div>
      <div class="lead">Any program works: a game from another launcher, a mod loader, a script. These are games Windows has seen running that are not in your library yet.</div>
      <div class="list sug">
        {#if sugg === null}<div class="lead">Looking…</div>
        {:else if !sugg.length}<div class="lead">Nothing new. Type the program's path below.</div>
        {:else}{#each sugg as s (s.exe)}<Row label={s.title} desc={s.exe} kind="button" value="Add" onclick={() => add(s.title, s.exe)} />{/each}{/if}
      </div>
      <div class="acts">
        <button class="btn primary" data-f data-default onclick={() => (mode = 'path')}><Icon name="wrench" size={24} />Type a program path</button>
        <button class="btn" data-f onclick={() => (mode = 'list')}>Back</button>
      </div>
    {:else if mode === 'where' && where}
      <div class="h2">{moving ? moving + ' ' + (where.title || 'the game') : 'Where should it live?'}</div>
      {#if moving}{@const p = app.progress?.task === 'relocate' ? app.progress : null}<ProgressBar value={p && p.total ? p.done / p.total : null} label={moving + ' into ' + where.root} detail={p ? `${p.done} of ${p.total} MB` : ''} />
      {:else}
      <div class="lead">The game is in {where.dir}. Obsydyn can keep its own copy in {where.root}.</div>
      <div class="list">
        <Row label="Leave it where it is" desc="Nothing is copied. Obsydyn starts it from {where.dir}." kind="button" value="Leave" onclick={() => { const w = where!; where = null; mode = 'game'; addHere(w.title, w.exe) }} />
        <Row label="Copy it" desc="The original stays. Uses the game's size again on the disk." kind="button" value="Copy" onclick={() => bring(where!.title, where!.exe, false)} />
        <Row label="Move it" desc="The folder goes into Obsydyn's games folder. The original place is empty afterwards." kind="button" value="Move" onclick={() => bring(where!.title, where!.exe, true)} />
      </div>
      <div class="acts"><button class="btn" data-f onclick={() => { where = null; mode = 'game' }}>Cancel</button></div>
      {/if}
    {:else}
      <div class="h2">{mode === 'folder' ? 'Add a folder' : 'Program to start'}</div>
      <div class="field"><TextCaret value={path} placeholder={mode === 'folder' ? 'Type or paste the folder path' : 'For example D:\\Games\\Celeste\\Celeste.exe'} /></div>
      <PathPick folder={mode === 'folder'} title={mode === 'folder' ? 'Add a folder' : 'Program to start'} onpick={p => { path = p; mode === 'folder' ? addFolder() : addPath() }} />
      <Keys bind:value={path} onenter={mode === 'folder' ? addFolder : addPath} max={240} />
    {/if}
  </div>
</div>

<style>
  .sc { position: absolute; inset: 0; z-index: 65; background: rgba(4, 5, 9, 0.7); backdrop-filter: blur(24px); display: grid; place-items: center; animation: in 0.35s var(--ease); }
  @keyframes in { from { opacity: 0; } }
  .panel { width: 1400px; max-height: 980px; border-radius: 44px; padding: 40px 44px; display: flex; flex-direction: column; gap: 22px; }
  .list { display: flex; flex-direction: column; gap: 10px; }
  .src { max-height: 690px; overflow-y: auto; padding: 4px; margin: -4px; }
  .sug { max-height: 520px; overflow-y: auto; padding: 4px; margin: -4px; }
  .acts { display: flex; gap: 14px; margin-top: 8px; flex-wrap: wrap; flex: none; }
  .field { min-height: 76px; border-radius: 38px; background: rgba(255, 255, 255, 0.08); display: flex; align-items: center; padding: 0 30px; font-size: 1.375rem; word-break: break-all; }
</style>
