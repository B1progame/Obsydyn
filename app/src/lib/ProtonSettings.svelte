<script lang="ts">
  // The game page's Proton settings (Linux, Windows games without Steam): version, DXVK/VKD3D, FSR, MangoHud,
  // GameMode, variables, launch options, winetricks verbs, the prefix folder and its reset. Saved as `proton:<id>`.
  import Row from './Row.svelte'
  import Entry from './Entry.svelte'
  import { app, gs, setG, toast } from './state.svelte'
  import { api, type ProtonStatus, type ProtonCfg } from './api'
  import { tr } from './lang.svelte'
  import { isWindowsProgram } from './protonui.svelte'
  import type { Game } from './types'
  let { g }: { g: Game } = $props()

  const base: ProtonCfg = { managed: false, proton: '', dxvk: true, fsr: false, mangohud: false, gamemode: false, env: '', args: '', game_id: '', store: '', winetricks: '', lang_env: false, installer: '', gog_id: '' }
  const cfg = $derived<ProtonCfg>({ ...base, ...(() => { try { return JSON.parse(gs('proton:' + g.id, '{}')) } catch { return {} } })() })
  const show = $derived(app.platform === 'linux' && g.source !== 'steam' && !!g.exe && (isWindowsProgram(g.exe) || !!cfg.installer))
  const save = (c: Partial<ProtonCfg>) => setG('proton:' + g.id, JSON.stringify({ ...cfg, ...c }))
  let st = $state<ProtonStatus | null>(null)
  let prefix = $state<{ path: string; exists: boolean } | null>(null)
  let ask = $state<null | { title: string; hint: string; value: string; save: (v: string) => void }>(null)
  let confirm = $state(false)
  $effect(() => { if (show) { api.protonStatus().then(v => (st = v)).catch(() => {}); loadPrefix() } })
  const loadPrefix = () => api.protonPrefix(g.id).then(v => (prefix = v)).catch(() => {})

  const versions = $derived([{ v: '', l: tr('Best one found') }, { v: 'GE-Proton', l: tr('GE-Proton, newest (umu downloads it)') }, ...(st?.protons ?? []).map(p => ({ v: p.name, l: p.name }))])
  const act = (p: Promise<unknown>, ok: string) => p.then(() => toast(tr(ok))).catch(e => toast(String(e)))
  async function relookup() {
    const f = await api.protonLookup(g.title, cfg.gog_id || null).catch(() => null)
    if (f) { await save({ game_id: f.umu_id, store: f.store }); toast(tr('Found in the umu database: ') + f.title) } else toast(tr('Not in the umu database. The general settings are used.'))
  }
  async function chooseProgram() { const p = await api.pickPath(false, tr('The program that starts the game')).catch(() => null); if (p) act(api.protonFinish(g.id, p, null, null).then(() => save({ installer: '' })), 'Saved') }
  async function reset() { confirm = false; await act(api.protonResetPrefix(g.id), 'The Windows folder was deleted. It is created again at the next start.'); loadPrefix() }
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
  <Row label="Windows components (winetricks)" desc={cfg.winetricks || 'Advanced. Verbs such as vcrun2022 or d3dx9, separated by spaces.'} kind="button" value="Edit" onclick={() => (ask = { title: tr('Winetricks verbs'), hint: tr('Verbs separated by spaces, for example vcrun2022 d3dx9'), value: cfg.winetricks, save: v => save({ winetricks: v.trim() }) })} />
  {#if cfg.winetricks}<Row label="Install the components now" desc="Runs winetricks in this game's Windows folder." kind="button" value="Install" onclick={() => act(api.protonWinetricks(g.id), 'winetricks was started')} />{/if}
  <Row label="Open the Windows folder" desc={prefix?.exists ? prefix.path : 'Created at the first start.'} kind="button" value="Open" disabled={!prefix?.exists} onclick={() => act(api.protonOpenPrefix(g.id), 'Opened')} />
  {#if !confirm}
    <Row label="Reset the Windows folder" desc="Deletes this game's Windows folder, including its Windows settings. Saves kept in it go too." kind="button" value="Reset" danger disabled={!prefix?.exists} onclick={() => (confirm = true)} />
  {:else}
    <Row label="Really delete this game's Windows folder?" desc="This cannot be undone. The game's own files are not touched." kind="button" value="Delete it" danger onclick={reset} />
    <Row label="Keep it" kind="button" value="Cancel" onclick={() => (confirm = false)} />
  {/if}
  {#if ask}<Entry title={ask.title} hint={ask.hint} value={ask.value} onsave={v => { ask?.save(v); ask = null }} />{/if}
{/if}
