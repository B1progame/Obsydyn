<script lang="ts">
  import PathPick from './PathPick.svelte'
  import TextCaret from './TextCaret.svelte'
  import Icon from './Icon.svelte'
  import Keys from './Keys.svelte'
  import Row from './Row.svelte'
  import { tr, tf } from './lang.svelte'
  import ProgressBar from './ProgressBar.svelte'
  import CountUp from './CountUp.svelte'
  import StoreLogo from './StoreLogo.svelte'
  import Art from './Art.svelte'
  import { app, closeOv, openOv, rescan, gs, setG, toast } from './state.svelte'
  import { backHandlers, focusFirst } from './nav'
  import { api, type Suggestion, type FolderReport, type FolderUnit } from './api'
  import { offerProton, isWindowsProgram } from './protonui.svelte'
  import type { HeroicState } from './api'
  let busy = $state(false)
  let mode = $state<'list' | 'folder' | 'game' | 'path' | 'where' | 'review' | 'heroic'>('list')
  // Heroic on its own line: found or not, how many games, its folder and a fresh look
  let hero = $state<HeroicState | null>(null)
  const loadHeroic = () => api.heroicState().then(h => (hero = h)).catch(() => {})
  loadHeroic()
  const heroText = (h: HeroicState) => !h.found ? tr('Not found on this PC. If Heroic keeps its settings elsewhere, choose its folder.')
    : h.installed + h.owned === 0 ? tr('Heroic is here, but lists no games yet. Sign in to your stores in Heroic.')
    : tf('{0} installed, {1} more to install', h.installed, h.owned)
  async function heroicFolder() { await setG('heroic_dir', path.trim()); path = ''; mode = 'list'; await heroicRefresh() }
  async function heroicRefresh() { try { await rescan(); await loadHeroic(); (await import('./state.svelte')).enrichArt().catch(() => {}) } catch (e) { toast(String(e)) } }
  let where = $state<{ title: string; exe: string; dir: string; root: string } | null>(null)
  let moving = $state('')
  let path = $state('')
  let sugg = $state<Suggestion[] | null>(null)
  let tip = $state('')
  // programs in the added folders the scan was not sure about: the person says which one is the game
  let report = $state<FolderReport[]>([])
  const unsure = $derived(report.flatMap(r => r.units.filter(u => !u.sure)))
  const leftOut = $derived(report.reduce((n, r) => n + r.left_out, 0))
  const cut = $derived(report.some(r => r.truncated))
  const deep = $derived(report.some(r => r.deep))
  const shy = $derived(report.some(r => r.shared))
  const notes = $derived([leftOut ? tf('{0} setup, uninstall and helper programs were left out.', leftOut) : '', cut ? tr('Some folders are very large, so only the first part was searched.') : '', !cut && deep ? tr('Folders more than 5 levels down were not searched. If a game is missing, add its folder itself.') : '', shy ? tr('One folder is a general place like Downloads, so only clear matches were taken.') : ''].filter(Boolean).join(' '))
  const base = (p: string) => p.split(/[\\/]/).pop() ?? p
  async function loadReport() { report = await api.folderReport().catch(() => []) }
  loadReport()
  async function decide(u: FolderUnit, exe: string) {
    try {
      await api.folderDecide(u.key, u.title, exe)
      report = report.map(r => ({ ...r, units: r.units.filter(x => x.key !== u.key) }))
      await rescan()
      toast(exe ? tf('{0} was added', u.title) : 'It will not be offered again')
    } catch (e) { toast(String(e)) }
    if (!unsure.length) mode = 'list'
    setTimeout(() => focusFirst(), 60)
  }
  type Src = { name: string; ids: string[]; desc: string; c: string; icon: string; logos: string[]; match: RegExp }
  // seven groups; each has a tint for the share bar, a store mark (or a drawn icon) and the scan names that belong to it
  const sources: Src[] = [
    { name: 'Steam', ids: ['steam'], desc: 'Every Steam library, on every drive', c: '#5aa9ff', icon: 'library', logos: ['steam'], match: /steam/i },
    { name: 'Epic, GOG, Amazon and Ubisoft', ids: ['epic', 'gog', 'ubisoft'], desc: 'Heroic, the Epic Games Launcher, Legendary, GOG Galaxy and Ubisoft Connect', c: '#b79bff', icon: 'bag', logos: ['epic', 'gog', 'amazon', 'ubisoft store'], match: /epic|gog|amazon|heroic|legendary|ubisoft/i },
    { name: 'Xbox and Game Pass', ids: ['xbox'], desc: 'Windows only', c: '#5fd4b0', icon: 'monitor', logos: ['xbox'], match: /xbox|game pass/i },
    { name: 'Launcher apps', ids: ['app', 'minecraft_java', 'minecraft_bedrock'], desc: 'Heroic, Modrinth, CurseForge, Lunar Client, RecompLauncher and more', c: '#ffb86b', icon: 'bag', logos: [], match: /launcher apps|prism|minecraft|curse|modrinth|lunar|battle|ea app|rockstar|riot|humble|legacy|indiegala/i },
    { name: 'PC ports and recomps', ids: ['recomp'], desc: 'RecompLauncher ports and ports in your Games folder', c: '#ff8fb1', icon: 'cube', logos: [], match: /recomp|port/i },
    { name: 'Everything else', ids: ['native', 'lutris'], desc: 'Games in the system menu on Linux, and games you added', c: '#9fb4ff', icon: 'box', logos: [], match: /lutris|system menu|desktop/i },
    { name: 'Emulators', ids: ['emulator'], desc: 'Folders of your own game files', c: '#d6b3ff', icon: 'pad', logos: [], match: /emulat/i },
  ]
  // per source: how many games, and a few of them to show as covers (the ones with real artwork first)
  const rows = $derived(sources.map((s, i) => {
    const list = app.games.filter(g => s.ids.includes(g.source))
    const art = list.filter(g => g.img?.tile || g.img?.icon)
    return { ...s, i, n: list.length, thumbs: [...art, ...list.filter(g => !art.includes(g))].slice(0, 4) }
  }))
  const total = $derived(rows.reduce((n, r) => n + r.n, 0))
  // while scanning: which sources the scan has reached (the scan names its sources one after another)
  let reached = $state<boolean[]>([])
  let cur = $state(-1)
  const prog = $derived(app.progress?.task === 'scan' ? app.progress : null)
  $effect(() => {
    if (!busy) { reached = []; cur = -1; return }
    const l = prog?.label
    const k = l ? sources.findIndex(s => s.match.test(l)) : -1
    if (k >= 0) { cur = k; if (!reached[k]) reached = Object.assign([], reached, { [k]: true }) }
    else if (cur < 0) { cur = 0; reached = [true] }
  })
  const state_ = (i: number): 'wait' | 'now' | 'done' => (!busy ? 'done' : i === cur ? 'now' : reached[i] ? 'done' : 'wait')
  const shown = (r: { i: number; n: number }) => (busy && state_(r.i) === 'wait' ? 0 : r.n)
  const shownTotal = $derived(rows.reduce((n, r) => n + shown(r), 0))
  const cards = $derived(busy ? rows : rows.filter(r => r.n > 0))
  const empty = $derived(busy ? [] : rows.filter(r => r.n === 0))
  const live = $derived(rows.filter(r => r.n > 0).length)
  const cols = $derived(cards.length > 6 ? 4 : cards.length === 4 || cards.length < 3 ? 2 : 3)
  const wide = $derived(cards.length === 5 || cards.length === 7)
  const pct = (n: number) => (total ? Math.round((n / total) * 100) : 0)
  const bits = $derived(rows.filter(r => shown(r) > 0))
  const status = $derived(prog ? [prog.label ? tf('Looking in {0}', tr(prog.label)) : tr('Looking for games'), prog.total ? tf('{0} of {1}', Math.min(prog.done + 1, prog.total), prog.total) : ''].filter(Boolean).join('  ·  ') : tr('Looking for games'))
  if (import.meta.env.DEV) (window as any).__scanDemo = (b: boolean) => (busy = b)
  async function run() {
    if (busy) return
    busy = true; app.progress = null
    const n = await rescan()
    busy = false
    await loadReport()
    toast(app.native ? (n ? `Found ${n} games` : 'No games found. Add the folder where your games are.') : 'Scanning needs the Obsydyn app. This browser view has no access to your disk.')
  }
  async function addFolder() {
    const l = gs('scan_roots', ''); await setG('scan_roots', (l ? l + '\n' : '') + path.trim()); path = ''; mode = 'list'; toast('Folder added')
    await run()
    // the programs the scan could not decide on are shown right away
    if (unsure.length) { mode = 'review'; setTimeout(() => focusFirst(), 60) }
  }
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
      <section class="hero lg-rise" class:busy class:none={!busy && !total} style:--i="1">
        <div class="state">
          <div class="big"><CountUp value={shownTotal} /></div>
          <div class="side">
            <div class="cap">{busy ? 'Looking for games' : 'games found'}</div>
            <div class="meta" aria-live="polite">{busy ? status : total ? tf('From {0} of {1} sources', live, sources.length) : 'Nothing found yet'}</div>
          </div>
        </div>
        <button class="lg-pill pri go" data-f data-default onclick={run}><span class="ri" class:spin={busy}><Icon name="refresh" size={26} /></span>{busy ? 'Looking…' : total ? 'Scan again' : 'Scan now'}</button>
      </section>
      <div class="prop lg-rise" class:busy style:--i="2" role="img" aria-label={tr('Share of each source')}>
        {#each bits as r (r.i)}<i style:flex-grow={shown(r)} style:--c={r.c}></i>{/each}
      </div>
      {#if cards.length}
        <div class="cards" class:dense={cols === 4} class:wide style:--cols={cols}>
          {#each cards as r (r.i)}
            {@const st = state_(r.i)}
            <button class="card lg-inset lg-rise" class:wait={st === 'wait'} class:now={st === 'now'} style:--i={r.i + 3} style:--c={r.c} data-f onfocus={() => (tip = r.desc)} onblur={() => (tip = '')}>
              <span class="mark" class:multi={r.logos.length > 1}>
                {#if r.logos.length}{#each r.logos as l}<StoreLogo store={l} size={r.logos.length > 1 ? 22 : 46} />{/each}
                {:else}<span class="ic"><Icon name={r.icon} size={26} sw={1.5} /></span>{/if}
              </span>
              <span class="nm">{tr(r.name)}</span>
              <span class="cn">{#if busy && st === 'wait'}<span class="dash">–</span>{:else}<CountUp value={shown(r)} />{/if}</span>
              <span class="cv">
                {#if !busy || st !== 'wait'}{#each r.thumbs.slice(0, cols === 4 ? 3 : 4) as g (g.id)}<span class="th"><Art {g} /></span>{/each}{/if}
              </span>
              <span class="sh">{busy ? (st === 'now' ? 'Looking…' : st === 'wait' ? 'Waiting' : 'Checked') : pct(r.n) + '%'}</span>
              <span class="bar"><i style:width="{busy ? (st === 'done' ? 100 : st === 'now' ? 55 : 0) : pct(r.n)}%"></i></span>
            </button>
          {/each}
        </div>
      {/if}
      {#if empty.length}
        <button class="rest lg-inset quiet" data-f onclick={() => (mode = 'folder')} onfocus={() => (tip = 'Nothing found in these places yet. Add a folder to look somewhere else.')} onblur={() => (tip = '')}>
          <span class="rl">{total ? 'Nothing found yet in' : 'Looked in'}</span>
          <span class="chips">{#each empty as r (r.i)}<span class="chip"><Icon name={r.icon} size={18} sw={1.5} />{tr(r.name)}</span>{/each}</span>
        </button>
      {/if}
      {#if hero}
        <div class="heroic lg-inset quiet">
          <Icon name="bag" size={28} />
          <div class="ht"><b>Heroic Games Launcher</b><small>{heroText(hero)}</small></div>
          <button class="lg-pill sm" data-f onclick={() => { path = ''; mode = 'heroic' }}><Icon name="folder" size={20} />{tr("Choose Heroic's folder")}</button>
          <button class="lg-pill sm" data-f onclick={heroicRefresh}><Icon name="search" size={20} />{tr('Look again')}</button>
        </div>
      {/if}
      <div class="tip">{tip ? tr(tip) : ''}</div>
      <div class="acts">
        <div class="grp">
          <button class="lg-pill sm" data-f onclick={openGames}><Icon name="plus" size={22} />Add a game</button>
          <button class="lg-pill sm" data-f onclick={() => { closeOv('scan'); openOv('addgame') }}><Icon name="wand" size={22} />{tr('Add a game step by step')}</button>
          <button class="lg-pill sm" data-f onclick={() => (mode = 'folder')}><Icon name="folder" size={22} />Add a folder</button>
          {#if unsure.length}<button class="lg-pill sm" data-f onclick={() => { mode = 'review'; setTimeout(() => focusFirst(), 60) }}><Icon name="search" size={22} />{tf('Check {0} programs', unsure.length)}</button>{/if}
          <button class="lg-pill sm" data-f onclick={() => { closeOv('scan'); openOv('analyze') }}><Icon name="shield" size={22} />Check this PC</button>
        </div>
        <button class="lg-pill sm quiet" data-f onclick={() => closeOv('scan')}>Close</button>
      </div>
    {:else if mode === 'heroic'}
      <header class="lg-rise">
        <span class="lg-orb"><Icon name="folder" size={30} sw={1.5} /></span>
        <div class="ttl">
          <div class="lg-title">{tr("Heroic's folder")}</div>
          <div class="lg-sub">{tr("The folder where Heroic keeps its settings. Leave it empty to look in the usual places.")}{hero?.dir ? ' ' + hero.dir : ''}</div>
        </div>
      </header>
      <div class="lg-field lg-rise" style:--i="1"><TextCaret value={path} placeholder={tr('Type or paste the folder path')} /></div>
      <PathPick zone folder title={tr("Heroic's folder")} onpick={p => { path = p; heroicFolder() }} />
      <Keys bind:value={path} onenter={heroicFolder} max={240} />
      <div class="acts end"><button class="lg-pill sm" data-f onclick={() => (mode = 'list')}>Back</button></div>
    {:else if mode === 'review'}
      <header><span class="lg-orb"><Icon name="search" size={28} /></span><div class="ttl"><div class="lg-title">Which of these are games?</div></div></header>
      <div class="lg-sub lead">{tr('Obsydyn was not sure about these. Pick the program that starts the game, or say it is not a game.')} {notes}</div>
      <div class="list sug scroll">
        {#each unsure as u (u.key)}
          <div class="sub">{u.title}</div>
          {#each [{ exe: u.exe, why: u.why }, ...u.others.map(o => ({ exe: o.exe, why: o.why }))] as p (p.exe)}
            <Row label={base(p.exe)} desc={p.exe} kind="button" value="Add" onclick={() => decide(u, p.exe)} />
          {/each}
          <Row label="This is not a game" desc={u.dir} kind="button" value="Hide" onclick={() => decide(u, '')} />
        {/each}
      </div>
      <div class="acts end"><button class="lg-pill pri sm" data-f data-default onclick={() => (mode = 'list')}>Done</button></div>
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
      <header><span class="lg-orb"><Icon name="folder" size={28} /></span><div class="ttl"><div class="lg-title">{moving ? moving + ' ' + (where.title || tr('the game')) : tr('Where should it live?')}</div></div></header>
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
  .panel { width: 1360px; max-width: calc(1920px - 64px); box-sizing: border-box; max-height: 1000px; max-height: calc(1080px - 64px); padding: 40px 52px 36px; display: flex; flex-direction: column; gap: 24px; }
  header { display: flex; align-items: center; gap: 22px; }
  header .lg-orb { --s: 64px; }
  .ttl { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
  .lead { max-width: 900px; }
  .heroic { display: flex; align-items: center; gap: 18px; padding: 14px 22px; }
  .heroic .ht { display: flex; flex-direction: column; gap: 2px; flex: 1; min-width: 0; }
  .heroic small { color: var(--dim); font-size: 1rem; }
  .list { display: flex; flex-direction: column; gap: 10px; }
  .hero { position: relative; display: flex; align-items: center; justify-content: space-between; gap: 40px; padding: 0 8px; }
  .hero::before { content: ''; position: absolute; left: -40px; top: -50%; width: 760px; height: 200%; pointer-events: none; background: radial-gradient(closest-side, color-mix(in srgb, var(--ac) 20%, transparent), transparent); opacity: 0.8; }
  .state { position: relative; display: flex; align-items: center; gap: 30px; min-width: 0; flex: 1; }
  .big { flex: none; min-width: 2.1ch; font-size: 8.25rem; font-weight: 640; line-height: 0.95; letter-spacing: -0.05em; background: linear-gradient(180deg, #fff 30%, color-mix(in srgb, var(--ac2) 55%, #fff)); -webkit-background-clip: text; background-clip: text; color: transparent; }
  .none .big { opacity: 0.4; }
  .side { display: flex; flex-direction: column; gap: 8px; min-width: 0; }
  .cap { font-size: 1.75rem; font-weight: 600; letter-spacing: -0.01em; }
  .meta { font-size: 1.1875rem; color: var(--dim); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .go { position: relative; height: 80px; padding: 0 52px; font-size: 1.5rem; max-width: 420px; }
  .ri { display: grid; }
  .spin { animation: spin 1.8s linear infinite; }
  @keyframes spin { to { transform: rotate(360deg); } }
  /* the share bar: one segment per source, as wide as its share; while scanning the rest is still open */
  .prop { position: relative; display: flex; gap: 4px; height: 14px; padding: 0; border-radius: 7px; overflow: hidden; background: rgba(255, 255, 255, 0.07); box-shadow: inset 0 1px 2px rgba(0, 0, 0, 0.3); flex: none; }
  .prop i { flex: 1 1 0; min-width: 8px; border-radius: 5px; background: linear-gradient(180deg, color-mix(in srgb, var(--c) 92%, #fff), var(--c)); transition: flex-grow 0.9s var(--ease); }
  .prop.busy::after { content: ''; position: absolute; inset: 0; background: linear-gradient(90deg, transparent, rgba(255, 255, 255, 0.22), transparent); width: 30%; animation: sweep 2.4s ease-in-out infinite; }
  @keyframes sweep { from { transform: translateX(-100%); } to { transform: translateX(340%); } }
  .cards { display: grid; grid-template-columns: repeat(var(--cols), 1fr); gap: 16px; flex: none; }
  .cards.dense { gap: 14px; }
  .cards.wide > :first-child { grid-column: span 2; }
  .card { display: grid; grid-template-columns: auto minmax(0, 1fr) auto; grid-template-rows: auto 1fr auto; column-gap: 14px; row-gap: 12px; align-items: center; height: 188px; padding: 20px 24px 18px; overflow: hidden; }
  .dense .card { height: 172px; padding: 18px 20px 16px; column-gap: 12px; }
  .card.lg-rise { animation-fill-mode: backwards; }
  .mark { grid-column: 1; grid-row: 1; display: grid; place-items: center; width: 46px; height: 46px; }
  .mark.multi { grid-template-columns: 22px 22px; gap: 2px; align-content: center; justify-content: center; }
  .ic { display: grid; place-items: center; width: 46px; height: 46px; border-radius: 13px; background: rgba(255, 255, 255, 0.12); color: var(--lg-sub); }
  .nm { grid-column: 2; grid-row: 1; font-size: 1.1875rem; font-weight: 620; line-height: 1.22; display: -webkit-box; -webkit-line-clamp: 2; line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; overflow-wrap: anywhere; }
  .cn { grid-column: 3; grid-row: 1; font-size: 2.75rem; font-weight: 680; line-height: 1; }
  .cv { grid-column: 1 / 3; grid-row: 2; display: flex; gap: 8px; align-items: center; min-width: 0; }
  .th { position: relative; width: 48px; height: 64px; flex: none; border-radius: 9px; overflow: hidden; background: rgba(255, 255, 255, 0.08); box-shadow: 0 6px 14px -6px rgba(0, 0, 0, 0.55), 0 0 0 1px rgba(255, 255, 255, 0.12); }
  .dense .nm { font-size: 1.0625rem; -webkit-line-clamp: 3; line-clamp: 3; }
  .dash { opacity: 0.5; }
  .dense .th { width: 42px; height: 56px; border-radius: 8px; }
  .sh { grid-column: 3; grid-row: 2; align-self: end; font-size: 1.0625rem; font-weight: 600; color: var(--lg-sub); font-variant-numeric: tabular-nums; white-space: nowrap; text-align: right; }
  .bar { grid-column: 1 / 4; grid-row: 3; height: 4px; border-radius: 2px; background: rgba(255, 255, 255, 0.12); overflow: hidden; }
  .bar i { display: block; height: 100%; border-radius: inherit; background: var(--c); transition: width 0.9s var(--ease); }
  .card:focus .bar { background: rgba(10, 12, 20, 0.14); }
  .card.wait { opacity: 0.5; }
  .card.now { box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.2), inset 0 0 0 1.5px color-mix(in srgb, var(--c) 70%, transparent), 0 0 30px -6px color-mix(in srgb, var(--c) 55%, transparent); }
  .card.now .sh { color: var(--ink); }
  .card.now .bar i { animation: pulse 1.6s ease-in-out infinite; }
  @keyframes pulse { 50% { opacity: 0.45; } }
  .card:focus { opacity: 1; }
  .rest { display: flex; align-items: center; gap: 20px; width: 100%; padding: 14px 24px; min-height: 68px; flex: none; }
  .rl { flex: none; font-size: 1.0625rem; font-weight: 620; color: var(--lg-sub); }
  .chips { display: flex; flex-wrap: wrap; gap: 8px 10px; min-width: 0; }
  .chip { display: inline-flex; align-items: center; gap: 8px; max-width: 100%; padding: 6px 14px; border-radius: 999px; background: rgba(255, 255, 255, 0.06); font-size: 1.0625rem; color: var(--lg-sub); }
  .tip { min-height: 1.6em; text-align: center; color: var(--dim); font-size: 1.125rem; margin: -10px 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  :global([data-motion='reduced']) .spin, :global([data-motion='reduced']) .prop.busy::after, :global([data-motion='reduced']) .card.now .bar i, :global([data-fx='low']) .prop.busy::after { animation: none; }
  :global([data-motion='reduced']) .prop.busy::after, :global([data-fx='low']) .prop.busy::after { display: none; }
  @media (prefers-reduced-motion: reduce) { .spin, .prop.busy::after, .card.now .bar i { animation: none; } .prop.busy::after { display: none; } }
  .sug .sub { margin: 14px 4px 2px; font-size: 1.125rem; font-weight: 680; letter-spacing: -0.01em; }
  .sug { max-height: 520px; overflow-y: auto; padding: 4px; margin: -4px; }
  .acts { display: flex; gap: 14px; justify-content: space-between; align-items: flex-start; flex: none; padding-top: 22px; border-top: 1px solid rgba(255, 255, 255, 0.1); }
  .acts.end { justify-content: flex-end; }
  .acts .lg-pill.sm { padding: 0 20px; font-size: 1.0625rem; }
  .grp { display: flex; gap: 10px; flex-wrap: wrap; min-width: 0; flex: 1; }
  .acts > .lg-pill { flex: none; }
</style>
