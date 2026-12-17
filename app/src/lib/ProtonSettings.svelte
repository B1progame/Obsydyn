<script lang="ts">
  // The game page's Proton settings (Linux): version, DXVK/VKD3D, FSR, MangoHud, GameMode, variables, launch options,
  // Windows components, the Windows folder and its reset. Rare things sit behind "More options". Saved as `proton:<id>`.
  // Steam games (which Steam runs through Proton) get the components sheet and the Windows tools through protontricks.
  import Row from './Row.svelte'
  import Entry from './Entry.svelte'
  import { app, toast } from './state.svelte'
  import { api, type ProtonStatus, type TricksStatus } from './api'
  import { tr, tf } from './lang.svelte'
  import { isWindowsProgram } from './protonui.svelte'
  import { protonOf, saveProton, openComponents, openDlls, dllNames, launcherText, launcherName } from './tricksui.svelte'
  import type { Game } from './types'
  let { g }: { g: Game } = $props()

  const cfg = $derived(protonOf(g.id))
  const steamGame = $derived(app.platform === 'linux' && g.source === 'steam')
  const kept = $derived(/^(heroic|lutris|bottles|steamsc):/.test(g.native_id ?? ''))
  const show = $derived(app.platform === 'linux' && g.source !== 'steam' && !kept && !!g.exe && (isWindowsProgram(g.exe) || !!cfg.installer))
  // Epic, GOG, Amazon through Heroic; Lutris; Bottles; games added to Steam by hand: their launcher keeps the Windows folder
  const other = $derived(app.platform === 'linux' && g.source !== 'steam' && !show && !['emulator', 'minecraft_java', 'minecraft_bedrock', 'recomp', 'xbox', 'app'].includes(g.source))
  const save = (c: Partial<typeof cfg>) => saveProton(g.id, c)
  let st = $state<ProtonStatus | null>(null)
  let tk = $state<TricksStatus | null>(null)
  let prefix = $state<{ path: string; exists: boolean } | null>(null)
  let ask = $state<null | { title: string; hint: string; value: string; save: (v: string) => void }>(null)
  let confirm = $state(false)
  let more = $state(false)
  $effect(() => { if (show) { api.protonStatus().then(v => (st = v)).catch(() => {}); loadPrefix() } })
  $effect(() => { if (show || steamGame || other) api.tricksStatus(g.id).then(v => (tk = v)).catch(() => {}) })
  const loadPrefix = () => api.protonPrefix(g.id).then(v => (prefix = v)).catch(() => {})

  const versions = $derived([{ v: '', l: tr('Best one found') }, { v: 'GE-Proton', l: tr('GE-Proton, newest (umu downloads it)') }, ...(st?.protons ?? []).map(p => ({ v: p.name, l: p.name }))])
  const act = (p: Promise<unknown>, ok: string) => p.then(() => toast(tr(ok))).catch(e => toast(String(e), 6000))
  async function relookup() {
    const f = await api.protonLookup(g.title, cfg.gog_id || null).catch(() => null)
    if (f) { await save({ game_id: f.umu_id, store: f.store }); toast(tr('Found in the umu database: ') + f.title) } else toast(tr('Not in the umu database. The general settings are used.'))
  }
  async function chooseProgram() { const p = await api.pickPath(false, tr('The program that starts the game')).catch(() => null); if (p) act(api.protonFinish(g.id, p, null, null).then(() => save({ installer: '' })), 'Saved') }
  // moved aside under a dated name, never deleted
  async function reset() {
    confirm = false
    try { const to = await api.protonResetPrefix(g.id); toast(tf('Moved aside: {0}', to.split(/[\\/]/).pop() ?? to), 7000) } catch (e) { toast(String(e), 6000) }
    loadPrefix()
  }
  async function runProgram() { const p = await api.pickPath(false, tr('A Windows program to run in this game\'s folder')).catch(() => null); if (p) act(api.tricksRunExe(g.id, p), 'It was started') }
  const installedText = $derived(tk?.installed?.length ? tf('{0} installed already', String(tk.installed.length)) : tr('Visual C++, DirectX, .NET and more'))
  const SYNC = [{ v: '', l: 'Automatic' }, { v: 'noesync', l: 'Without esync' }, { v: 'nofsync', l: 'Without fsync' }, { v: 'nontsync', l: 'Without ntsync' }, { v: 'none', l: 'None of the three' }]
  const dllText = $derived(dllNames(cfg.dll).join(', ') || tr('None'))
</script>

{#if show}
  <div class="sub">{tr('Proton')}</div>
  {#if st && !st.umu}<Row label="umu-launcher is not installed" desc={tr(st.install_hint)} />{/if}
  {#if cfg.installer}
    <Row label="Installer" desc={cfg.installer} kind="button" value="Run it" onclick={() => act(api.protonRunInstaller(g.id), 'The installer was started')} />
    <Row label="Choose the installed program" desc="When the installer is finished, pick the program that starts the game." kind="button" value="Choose" onclick={chooseProgram} />
  {/if}
  <Row label="Proton version" desc="GE-Proton, newest lets umu download GE-Proton by itself the first time. Otherwise a Proton found on this PC is used." kind="cycle" value={cfg.proton} options={versions} onchange={v => save({ proton: String(v) })} />
  <Row label="DXVK and VKD3D" desc="Direct3D through Vulkan. Turn it off only if a game does not start." kind="toggle" on={cfg.dxvk} onchange={v => save({ dxvk: !!v })} />
  <Row label="FSR upscaling" desc="Sets WINE_FULLSCREEN_FSR. Works with GE-Proton in fullscreen." kind="toggle" on={cfg.fsr} onchange={v => save({ fsr: !!v })} />
  <Row label="MangoHud" desc={st?.mangohud ? 'Shows frame rate and temperatures over the game.' : 'MangoHud is not installed on this PC.'} kind="toggle" on={cfg.mangohud} disabled={!st?.mangohud} onchange={v => save({ mangohud: !!v })} />
  <Row label="GameMode" desc={st?.gamemode ? 'Runs the game with GameMode for steadier speed.' : 'GameMode is not installed on this PC.'} kind="toggle" on={cfg.gamemode} disabled={!st?.gamemode} onchange={v => save({ gamemode: !!v })} />
  <Row label="Game language through Windows" desc="Sets LANG and LC_ALL from the game's language choice. Many games follow the Windows language." kind="toggle" on={cfg.lang_env} onchange={v => save({ lang_env: !!v })} />
  <Row label="Game fixes (umu id)" desc={cfg.game_id ? cfg.game_id + (cfg.store ? ' · ' + cfg.store : '') : 'umu-default. Not looked up yet.'} kind="button" value="Look up" onclick={relookup} />
  <Row label="Extra variables" desc={cfg.env ? cfg.env.split('\n').join('; ') : 'NAME=value, separated by semicolons'} kind="button" value="Edit" onclick={() => (ask = { title: tr('Extra variables'), hint: tr('NAME=value, separated by semicolons. They win over what Obsydyn sets.'), value: cfg.env.split('\n').join('; '), save: v => save({ env: v.split(';').map(x => x.trim()).filter(Boolean).join('\n') }) })} />
  <Row label="Launch options" desc={cfg.args || 'Added after the game'} kind="button" value="Edit" onclick={() => (ask = { title: tr('Launch options'), hint: tr('For example -windowed'), value: cfg.args, save: v => save({ args: v.trim() }) })} />
  <Row label="Windows components" desc={installedText} kind="button" value="Choose" onclick={() => openComponents(g)} />
  <Row label="Open the Windows folder" desc={prefix?.exists ? prefix.path : 'Created at the first start.'} kind="button" value="Open" disabled={!prefix?.exists} onclick={() => act(api.protonOpenPrefix(g.id), 'Opened')} />
  <Row label="More options" desc="Windows settings and registry, DLL overrides, sync, Wayland, HDR, a log, and starting over" kind="button" value={more ? 'Hide' : 'Show'} onclick={() => (more = !more)} />
  {#if more}
    <Row label="Windows settings (winecfg)" desc="Opens Wine's own settings for this game's Windows folder." kind="button" value="Open" onclick={() => act(api.tricksTool(g.id, 'winecfg'), 'It was started')} />
    <Row label="Registry editor" desc="For changes a game's guide asks for." kind="button" value="Open" onclick={() => act(api.tricksTool(g.id, 'regedit'), 'It was started')} />
    <Row label="Run another program here" desc="A patch, an installer or a mod tool, started in this game's Windows folder." kind="button" value="Choose" onclick={runProgram} />
    <Row label="DLL overrides" desc={dllText} kind="button" value="Edit" onclick={() => openDlls(g)} />
    <Row label="Sync method" desc="Proton picks the fastest by itself. Switch one off only if a game freezes." kind="cycle" value={cfg.sync} options={SYNC.map(o => ({ v: o.v, l: tr(o.l) }))} onchange={v => save({ sync: String(v) })} />
    <Row label="Wayland window" desc="GE-Proton shows the game in a native Wayland window. It needs a Wayland desktop." kind="toggle" on={cfg.wayland} onchange={v => save({ wayland: !!v })} />
    <Row label="HDR" desc="GE-Proton passes HDR to the screen, where the game, screen and desktop support it." kind="toggle" on={cfg.hdr} onchange={v => save({ hdr: !!v })} />
    <Row label="Large address aware" desc="For older 32-bit games that run out of memory. Proton 11 does this already." kind="toggle" on={cfg.laa} onchange={v => save({ laa: !!v })} />
    <Row label="Write a log" desc="Proton writes a debug log into the Windows folder at the next start. It slows the game a little." kind="toggle" on={cfg.log} onchange={v => save({ log: !!v })} />
    {#if cfg.log}<Row label="Show the log" desc="The newest log of this game." kind="button" value="Open" onclick={() => act(api.tricksOpenLog(g.id), 'Opened')} />{/if}
    <Row label="Windows components, typed" desc={cfg.winetricks || 'For experts. winetricks names separated by spaces, for example vcrun2019 dotnet462.'} kind="button" value="Edit" onclick={() => (ask = { title: tr('winetricks names'), hint: tr('Names separated by spaces, for example vcrun2019 dotnet462'), value: cfg.winetricks, save: v => save({ winetricks: v.trim() }) })} />
    {#if cfg.winetricks}<Row label="Install the typed components now" desc="Runs winetricks in this game's Windows folder, without questions." kind="button" value="Install" onclick={() => act(api.protonWinetricks(g.id), 'winetricks was started')} />{/if}
    {#if !confirm}
      <Row label="Start over with a new Windows folder" desc="Moves this game's Windows folder aside under a dated name. Saves kept inside it go with it, and you can move them back." kind="button" value="Move aside" danger disabled={!prefix?.exists} onclick={() => (confirm = true)} />
    {:else}
      <Row label="Move this game's Windows folder aside?" desc="Nothing is deleted. The folder gets a date in its name and stays next to the others. The game starts with a fresh one. Saves that live inside the old folder are not found by the game any more." kind="button" value="Move it aside" danger onclick={reset} />
      <Row label="Keep it" kind="button" value="Cancel" onclick={() => (confirm = false)} />
    {/if}
  {/if}
  {#if ask}<Entry title={ask.title} hint={ask.hint} value={ask.value} onsave={v => { ask?.save(v); ask = null }} />{/if}
{:else if other && tk && !tk.hidden}
  <div class="sub">{tr('Windows')}</div>
  {#if tk.why === 'launcher'}
    <Row label="Windows components" desc={launcherText(tk)} kind="button" value={tf('Open {0}', launcherName(tk.launcher))} onclick={() => act(api.tricksOpenLauncher(tk!.launcher, tk!.launcher_flatpak), 'Opened')} />
  {:else}
    <Row label="Windows components" desc={tk.why === 'no_prefix_launcher' || tk.why === 'no_prefix' ? 'Start the game once from its launcher first, so the Windows folder exists.' : tk.why === 'no_protontricks' ? 'Needs protontricks. It can be set up from here.' : installedText} kind="button" value="Choose" onclick={() => openComponents(g)} />
    {#if tk.ready}
      <Row label="Windows settings (winecfg)" desc="Opens Wine's own settings for this game's Windows folder." kind="button" value="Open" onclick={() => act(api.tricksTool(g.id, 'winecfg'), 'It was started')} />
      <Row label="Registry editor" desc="For changes a game's guide asks for." kind="button" value="Open" onclick={() => act(api.tricksTool(g.id, 'regedit'), 'It was started')} />
      <Row label="Run another program here" desc="A patch or a mod tool, started in this game's Windows folder." kind="button" value="Choose" onclick={runProgram} />
    {/if}
  {/if}
{:else if steamGame}
  <div class="sub">{tr('Proton')}</div>
  <Row label="Windows components" desc={tk?.why === 'no_prefix' ? 'Start the game once through Steam first, so Steam creates its Windows folder.' : tk?.why === 'no_protontricks' ? 'Needs protontricks. It can be set up from here.' : installedText} kind="button" value="Choose" onclick={() => openComponents(g)} />
  {#if tk?.ready}
    <Row label="Windows settings (winecfg)" desc="Opens Wine's own settings for this game's Steam Windows folder." kind="button" value="Open" onclick={() => act(api.tricksTool(g.id, 'winecfg'), 'It was started')} />
    <Row label="Registry editor" desc="For changes a game's guide asks for." kind="button" value="Open" onclick={() => act(api.tricksTool(g.id, 'regedit'), 'It was started')} />
    <Row label="Run another program here" desc="A patch or a mod tool, started in this game's Steam Windows folder." kind="button" value="Choose" onclick={runProgram} />
  {/if}
{/if}
