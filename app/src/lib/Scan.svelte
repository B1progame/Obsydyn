<script lang="ts">
  import PathPick from './PathPick.svelte'
  import TextCaret from './TextCaret.svelte'
  import Icon from './Icon.svelte'
  import Keys from './Keys.svelte'
  import Row from './Row.svelte'
  import { tr } from './lang.svelte'
  import ProgressBar from './ProgressBar.svelte'
  import CountUp from './CountUp.svelte'
  import { app, closeOv, openOv, rescan, gs, setG, toast } from './state.svelte'
  import { backHandlers, focusFirst } from './nav'
  import { api, type Suggestion } from './api'
  import { offerProton, isWindowsProgram } from './protonui.svelte'
  let busy = $state(false)
  let mode = $state<'list' | 'folder' | 'game' | 'path' | 'where'>('list')
  let where = $state<{ title: string; exe: string; dir: string; root: string } | null>(null)
  let moving = $state('')
  let path = $state('')
  let sugg = $state<Suggestion[] | null>(null)
  const icons = ['pad', 'bag', 'monitor', 'cube', 'box', 'wrench', 'library', 'chip']
  let tip = $state('')
  const sources = [['Steam', ['steam'], 'Every Steam library, on every drive'], ['Epic, GOG, Amazon and Ubisoft', ['epic', 'gog', 'ubisoft'], 'Heroic, the Epic Games Launcher, Legendary, GOG Galaxy and Ubisoft Connect'], ['Xbox and Game Pass', ['xbox'], 'Windows only'], ['Launcher apps', ['app', 'minecraft_java', 'minecraft_bedrock'], 'Heroic, Modrinth, CurseForge, Lunar Client, RecompLauncher and more'], ['PC ports and recomps', ['recomp'], 'RecompLauncher ports and ports in your Games folder'], ['Everything else', ['native', 'lutris'], 'Games in the system menu on Linux, and games you added'], ['Emulators', ['emulator'], 'Folders of your own game files']] as [string, string[], string][]
  const count = (k: string[]) => app.games.filter(g => k.includes(g.source)).length
  const total = $derived(sources.reduce((n, s) => n + count(s[1]), 0))
  const live = $derived(sources.filter(s => count(s[1]) > 0).length)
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
  async function add(title: string, exe: string, skipProton = false) {
    // Linux: a Windows program or installer can be set up with Proton first
    if (!skipProton && app.platform === 'linux' && isWindowsProgram(exe)) {
      const inst = await api.protonProbe(exe).catch(() => null)
      return offerProton(title || inst?.title || '', exe, inst, null, () => add(title, exe, true))
    }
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

<div class="sc lg-scrim">
  <div class="panel lg" data-ov>
    {#if mode === 'list'}
      <header class="lg-rise" style:--i="0">
        <span class="lg-orb"><Icon name="library" size={30} sw={1.5} /></span>
        <div class="ttl">
          <div class="lg-title">Find games</div>
          <div class="lg-sub">Obsydyn looks in the places games usually live.</div>
        </div>
      </header>
      <section class="hero lg-rise" class:busy style:--i="1">
        <div class="state">
          {#if busy}
            {@const p = app.progress?.task === 'scan' ? app.progress : null}
            <div class="wait"><ProgressBar value={p && p.total ? p.done / p.total : null} label={p?.label ? 'Looking in ' + p.label : 'Looking for games'} detail={p && p.done < p.total ? `${p.done + 1} of ${p.total}` : ''} /></div>
          {:else}
            <div class="big"><CountUp value={total} /></div>
            <div class="side">
              <div class="cap">games found</div>
              <div class="meta">{total ? `From ${live} of ${sources.length} sources` : 'Nothing found yet'}</div>
            </div>
          {/if}
        </div>
        <button class="lg-pill pri go" data-f data-default onclick={run}><Icon name="refresh" size={26} />{busy ? 'Looking…' : total ? 'Scan again' : 'Scan now'}</button>
      </section>
      <div class="grid">
        {#each sources as s, i}
          {@const n = count(s[1])}
          <button class="tile lg-inset lg-rise" class:quiet={!n} class:zero={!n} style:--i={i + 2} data-f onfocus={() => (tip = s[2])} onblur={() => (tip = '')}>
            <span class="tn"><CountUp value={n} /></span>
            <span class="ti"><Icon name={icons[i]} size={30} sw={1.5} /></span>
            <span class="tl">{tr(s[0])}</span>
            <span class="bar"><i style:width="{total ? Math.round((n / total) * 100) : 0}%"></i></span>
          </button>
        {/each}
      </div>
      <div class="tip">{tip ? tr(tip) : ''}</div>
      <div class="acts">
        <div class="grp">
          <button class="lg-pill sm" data-f onclick={() => { closeOv('scan'); openOv('addgame') }}><Icon name="folder" size={22} />{tr('Add a game step by step')}</button>
          <button class="lg-pill sm" data-f onclick={openGames}><Icon name="plus" size={22} />Add a game</button>
          <button class="lg-pill sm" data-f onclick={() => (mode = 'folder')}><Icon name="folder" size={22} />Add a folder</button>
          <button class="lg-pill sm" data-f onclick={() => { closeOv('scan'); openOv('analyze') }}><Icon name="shield" size={22} />Check this PC</button>
        </div>
        <button class="lg-pill sm quiet" data-f onclick={() => closeOv('scan')}>Close</button>
      </div>
    {:else if mode === 'game'}
      <header><span class="lg-orb"><Icon name="plus" size={28} /></span><div class="ttl"><div class="lg-title">Add a game</div></div></header>
      <div class="lg-sub lead">Any program works: a game from another launcher, a mod loader, a script. These are games Windows has seen running that are not in your library yet.</div>
      <div class="list sug">
        {#if sugg === null}<div class="lg-sub">Looking…</div>
        {:else if !sugg.length}<div class="lg-sub">Nothing new. Type the program's path below.</div>
        {:else}{#each sugg as s (s.exe)}<Row label={s.title} desc={s.exe} kind="button" value="Add" onclick={() => add(s.title, s.exe)} />{/each}{/if}
      </div>
      <div class="acts end">
        <button class="lg-pill sm" data-f onclick={() => (mode = 'list')}>Back</button>
        <button class="lg-pill pri sm" data-f data-default onclick={() => (mode = 'path')}><Icon name="wrench" size={24} />Type a program path</button>
      </div>
    {:else if mode === 'where' && where}
      <header><span class="lg-orb"><Icon name="folder" size={28} /></span><div class="ttl"><div class="lg-title">{moving ? moving + ' ' + (where.title || 'the game') : 'Where should it live?'}</div></div></header>
      {#if moving}{@const p = app.progress?.task === 'relocate' ? app.progress : null}<ProgressBar value={p && p.total ? p.done / p.total : null} label={moving + ' into ' + where.root} detail={p ? `${p.done} of ${p.total} MB` : ''} />
      {:else}
      <div class="lg-sub lead">The game is in {where.dir}. Obsydyn can keep its own copy in {where.root}.</div>
      <div class="list">
        <Row label="Leave it where it is" desc="Nothing is copied. Obsydyn starts it from {where.dir}." kind="button" value="Leave" onclick={() => { const w = where!; where = null; mode = 'game'; addHere(w.title, w.exe) }} />
        <Row label="Copy it" desc="The original stays. Uses the game's size again on the disk." kind="button" value="Copy" onclick={() => bring(where!.title, where!.exe, false)} />
        <Row label="Move it" desc="The folder goes into Obsydyn's games folder. The original place is empty afterwards." kind="button" value="Move" onclick={() => bring(where!.title, where!.exe, true)} />
      </div>
      <div class="acts end"><button class="lg-pill sm" data-f onclick={() => { where = null; mode = 'game' }}>Cancel</button></div>
      {/if}
    {:else}
      <header class="lg-rise">
        <span class="lg-orb"><Icon name={mode === 'folder' ? 'folder' : 'wrench'} size={30} sw={1.5} /></span>
        <div class="ttl">
          <div class="lg-title">{mode === 'folder' ? 'Add a folder' : 'Program to start'}</div>
          <div class="lg-sub">{mode === 'folder' ? 'Obsydyn looks inside it for games every time it scans.' : 'Pick the program that starts the game.'}</div>
        </div>
      </header>
      <div class="lg-field lg-rise" style:--i="1"><TextCaret value={path} placeholder={mode === 'folder' ? 'Type or paste the folder path' : 'For example D:\\Games\\Celeste\\Celeste.exe'} /></div>
      <PathPick zone folder={mode === 'folder'} title={mode === 'folder' ? 'Add a folder' : 'Program to start'} onpick={p => { path = p; mode === 'folder' ? addFolder() : addPath() }} />
      <Keys bind:value={path} onenter={mode === 'folder' ? addFolder : addPath} max={240} />
      <div class="acts end"><button class="lg-pill sm" data-f onclick={() => (mode = mode === 'folder' ? 'list' : 'game')}>Back</button></div>
    {/if}
  </div>
</div>

<style>
  .sc { z-index: 65; animation: in 0.35s var(--ease); }
  @keyframes in { from { opacity: 0; } }
  .panel { width: 1360px; max-height: 1000px; padding: 44px 52px 40px; display: flex; flex-direction: column; gap: 26px; }
  header { display: flex; align-items: center; gap: 22px; }
  header .lg-orb { --s: 64px; }
  .ttl { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
  .lead { max-width: 900px; }
  .list { display: flex; flex-direction: column; gap: 10px; }
  .hero { display: flex; align-items: center; justify-content: space-between; gap: 40px; min-height: 176px; padding: 4px 8px 0; }
  .state { display: flex; align-items: center; gap: 30px; min-width: 0; flex: 1; }
  .wait { width: 100%; max-width: 760px; }
  .big { font-size: 9rem; font-weight: 640; line-height: 0.9; letter-spacing: -0.05em; }
  .side { display: flex; flex-direction: column; gap: 8px; }
  .cap { font-size: 1.75rem; font-weight: 600; letter-spacing: -0.01em; }
  .meta { font-size: 1.1875rem; color: var(--dim); }
  .go { height: 80px; padding: 0 56px; font-size: 1.5rem; }
  .grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 16px; }
  /* seven sources: the first (Steam, usually the biggest) takes two places so the grid stays even */
  .grid > :first-child { grid-column: span 2; }
  .tile { display: grid; grid-template-columns: 1fr auto; grid-template-rows: auto 1fr auto; align-items: start; height: 164px; padding: 22px 26px 22px; }
  .tn { grid-column: 1; grid-row: 1; font-size: 3rem; font-weight: 680; line-height: 1; }
  .ti { grid-column: 2; grid-row: 1; display: grid; color: var(--lg-sub); }
  .tl { grid-column: 1 / 3; grid-row: 3; align-self: end; font-size: 1.1875rem; font-weight: 600; line-height: 1.25; color: var(--lg-sub); }
  .bar { grid-column: 1 / 3; grid-row: 4; margin-top: 12px; height: 4px; border-radius: 2px; background: rgba(255, 255, 255, 0.12); overflow: hidden; }
  .bar i { display: block; height: 100%; border-radius: inherit; background: linear-gradient(90deg, var(--ac), var(--ac2)); transition: width 0.9s var(--ease); }
  .tile:focus .bar { background: rgba(10, 12, 20, 0.14); }
  .tile.zero .tn, .tile.zero .ti, .tile.zero .tl { opacity: 0.5; }
  .tile.zero .bar { visibility: hidden; }
  .tile:focus .tn, .tile:focus .ti, .tile:focus .tl { opacity: 1; }
  .tip { min-height: 1.6em; text-align: center; color: var(--dim); font-size: 1.1875rem; margin-top: -8px; }
  .sug { max-height: 520px; overflow-y: auto; padding: 4px; margin: -4px; }
  .acts { display: flex; gap: 14px; justify-content: space-between; align-items: center; flex: none; padding-top: 24px; border-top: 1px solid rgba(255, 255, 255, 0.1); }
  .acts.end { justify-content: flex-end; }
  .grp { display: flex; gap: 14px; flex-wrap: wrap; }
</style>
