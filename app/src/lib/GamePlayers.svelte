<script lang="ts">
  // "Players" on the game page: every Obsydyn player has their own save game, language and name in this
  // single-player game. Saves are put in place before the game starts and stored back after it quits;
  // the saves are backed up before every switch. Online and anti-cheat games are left out, with the reason.
  // `compact`: one line for the start tab, about the active player.
  import { untrack } from 'svelte'
  import Row from './Row.svelte'
  import Avatar from './Avatar.svelte'
  import AskText from './AskText.svelte'
  import GameRules from './GameRules.svelte'
  import { app, setG, toast, pid, openOv } from './state.svelte'
  import { api, type PlayersInfo, type PlayerRow, type SaveBackup, type SteamLangInfo, type InGameProfile } from './api'
  import { tr, tf, raw } from './lang.svelte'
  import type { Game } from './types'
  let { g, compact = false, onopen }: { g: Game; compact?: boolean; onopen?: () => void } = $props()

  let info = $state<PlayersInfo | null>(null)
  let steam = $state<SteamLangInfo | null>(null)
  let nameFor = $state<PlayerRow | null>(null)
  let openList = $state<number | null>(null)
  let backups = $state<SaveBackup[]>([])
  let armed = $state('')
  // the detector found where the game keeps its language / name (a rule, or a sure finding that is used from the next start)
  let rules = $state({ lang: false, name: false })
  const OWN_LANGS = [{ code: 'en', name: 'English' }, { code: 'de', name: 'Deutsch' }, { code: 'fr', name: 'Français' }, { code: 'es', name: 'Español' }, { code: 'it', name: 'Italiano' }, { code: 'pt', name: 'Português' }, { code: 'pl', name: 'Polski' }]
  let armT: ReturnType<typeof setTimeout> | undefined
  // the profiles the game itself keeps (in its own save and settings places), for the chosen player
  let inGame = $state<InGameProfile[]>([])
  async function loadInGame(id: string, who: number) {
    const v = await api.inGameProfiles(id, who).catch(() => null)
    if (id === g.id && who === cur?.id) inGame = v?.profiles ?? []
  }
  async function pickInGame(p: PlayerRow, x: InGameProfile) {
    // pressing the chosen one again takes the choice back
    await api.inGamePick(g.id, p.id, x.mine && !x.auto ? '' : x.place, x.name)
    await load(); loadInGame(g.id, p.id)
  }

  async function load() {
    const id = g.id
    const v = await api.playersInfo(id).catch(() => null)
    if (id !== g.id) return
    info = v
    if (v?.steam && !steam) api.steamLangInfo(id).then(s => { if (id === g.id) steam = s }).catch(() => {})
  }
  $effect(() => { g.id; info = null; steam = null; openList = null; load() })
  // the page reloads when a game ends (the owner of the folder changes)
  $effect(() => { app.running.length; app.ov.length; untrack(() => { if (info) load() }) })

  let selId = $state<number | null>(null)
  const cur = $derived(info?.players.find(p => p.id === (selId ?? pid())) ?? info?.players[0])
  const live = $derived(info?.players.find(p => p.owns_live))
  function pick(id: number) { selId = id; openList = null; inGame = [] }
  $effect(() => { const who = cur?.id, id = g.id; if (who != null && !compact && info?.verdict.kind === 'ok') untrack(() => loadInGame(id, who)); else inGame = [] })
  const me = $derived(info?.players.find(p => p.id === pid()))
  const owned = $derived(info?.players.find(p => p.id === info?.saves_of))
  const active = $derived(!!info && info.verdict.kind === 'ok' && info.enabled)
  const langOpts = $derived.by(() => {
    if (!info) return []
    const base = [{ v: '', l: tr('Standard for this player') }, { v: 'follow', l: tr("Follow Obsydyn's language") }, { v: 'off', l: tr('Leave the game as it is') }]
    if (info.steam) return [...base.slice(0, 1), ...base.slice(2), ...(steam?.available ?? []).map(l => ({ v: l.api, l: l.label }))]
    return [...base, ...(info.languages.length ? info.languages : OWN_LANGS).map(l => ({ v: l.code, l: l.name }))]
  })
  const canLang = $derived(!!info && (info.steam ? !!steam && !steam.emu && steam.manifest : info.languages.length > 0 || rules.lang))

  async function toggle(on: boolean) { await setG('ownsave:' + g.id, on ? '' : 'off'); load() }
  async function setLang(p: PlayerRow, v: string) { await api.settingsSet(p.id, 'glang:' + g.id, v); load() }
  async function setNick(p: PlayerRow, v: string) { await api.settingsSet(p.id, 'pname:' + g.id, v.trim()); nameFor = null; load() }
  async function showBackups(p: PlayerRow) {
    if (openList === p.id) { openList = null; return }
    openList = p.id; backups = []
    backups = await api.savesList(g.id, p.id).catch(() => [])
  }
  const when = (ms: number) => new Date(ms).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })
  async function restore(p: PlayerRow, b: SaveBackup) {
    if (armed !== b.path) { armed = b.path; clearTimeout(armT); armT = setTimeout(() => (armed = ''), 4000); toast(tf('Press again to put back the saves from {0}. The saves now are backed up first.', when(b.at_ms)), 3500); return }
    armed = ''
    try { await api.playersRestore(g.id, p.id, b.path); toast('Saves restored. The saves from before are in the list.'); backups = await api.savesList(g.id, p.id); load() } catch (e) { toast(String(e)) }
  }
  function askOwner() { app.saveOwnerFor = g; app.saveOwnerPlay = false; openOv('saveowner') }
</script>

{#if info && compact}
  {#if info.verdict.kind !== 'ok'}
    <Row label="Own save game per player" desc={tr(info.verdict.reason)} kind="button" value="Not for this game" onclick={onopen} />
  {:else if active && me}
    <Row label={tf("{0}'s own save game", raw(me.name))} desc={me.has_saves || me.owns_live ? tr('Kept apart from the other players. It is put in place before the game starts and stored back when you quit.') : tr('A new game starts for this player. The saves of the other players stay as they are.')} kind="button" value={tf('On · {0}', raw(me.name))} onclick={onopen} />
  {:else}
    <Row label="Own save game per player" desc="Every player has their own save games, language and name in this game. The saves are backed up before every switch." kind="button" value="Off" onclick={onopen} />
  {/if}
{:else if info}
  <div class="sub">{tr('Players')}</div>
  {#if info.verdict.kind !== 'ok'}
    <Row label={tr(info.verdict.reason)} />
  {:else}
    <Row label="Own save game per player" desc="Every player has their own save games, language and name in this game. The saves are backed up before every switch." kind="toggle" on={info.enabled} onchange={v => toggle(!!v)} />
    {#if info.enabled}
      {#if !info.folder}
        <Row label="Obsydyn does not know where this game keeps its saves yet. Choose the folder under Saves." />
      {:else if info.needs_owner}
        <Row label="Whose are the saves in this folder?" desc="They are already on this PC. Say who they belong to; Obsydyn copies them to that player and backs them up first." kind="button" value="Choose" onclick={askOwner} />
      {:else if owned && info.players.length > 1}
        <Row label="Whose saves are these?" desc="The saves that were already on this PC. Choosing another player copies them there, after a backup. Nothing is deleted." kind="button" value={raw(owned.name)} onclick={askOwner} />
      {/if}
      <div class="seg" role="radiogroup" aria-label={tr('Players')}>
        {#each info.players as p (p.id)}
          <button class="lg-pill seg-b" class:pri={cur?.id === p.id} role="radio" aria-checked={cur?.id === p.id} data-f onclick={() => pick(p.id)}><span class="sav"><Avatar id={p.id} name={p.name} /></span>{p.name}</button>
        {/each}
      </div>
      {#if live}<div class="cap">{tf('Saves in the game folder now: {0}', raw(live.name))}</div>{/if}
      {#if cur}
        {#if canLang}
          <Row label="Language" desc={info.steam ? 'Steam only changes the language while Steam is closed. Obsydyn never closes Steam on its own.' : ''} kind="cycle" value={cur.lang} options={langOpts} onchange={v => setLang(cur!, String(v))} />
        {/if}
        {#if info.name_kind === 'config' || info.name_kind === 'emulator' || rules.name}
          <Row label="Name in the game" desc={cur.nick ? '' : cur.default_name === cur.name ? tr('Uses the profile name') : tr('Uses their name for all games')} kind="button" value={raw(cur.nick || cur.default_name)} onclick={() => (nameFor = cur!)} />
        {/if}
        <Row label="Backups" desc={cur.has_saves || cur.backups ? '' : tr('No saves yet for this player.')} kind="button" value={tf('{0} kept', String(cur.backups))} onclick={() => showBackups(cur!)} />
        {#if openList === cur.id}
          {#each backups as b (b.path)}
            <Row label={tf('Restore from {0}', when(b.at_ms))} desc={armed === b.path ? 'Press again to confirm. The saves now are backed up first.' : 'Close the game first.'} kind="button" danger={armed === b.path} value={armed === b.path ? 'Confirm' : 'Restore'} onclick={() => restore(cur!, b)} />
          {:else}
            <div class="lead">{tr('No backups yet.')}</div>
          {/each}
        {/if}
      {/if}
      {#if cur && inGame.length}
        <div class="cap">{tf('Profiles found in the game. Which one is {0}?', raw(cur.name))}</div>
        {#each inGame as x (x.place + x.name)}
          <Row label={raw(x.name)} desc={raw(x.place)} kind="button" value={x.mine ? (x.auto ? 'Recognised by the name' : 'Chosen') : 'This one'} onclick={() => pickInGame(cur!, x)} />
        {/each}
      {/if}
      {#if info.steam}
        <Row label="Steam games keep the Steam name. Obsydyn never changes Steam accounts or Steam emulator files." />
      {:else if info.name_kind === 'account'}
        <Row label={tr(info.name_sentence)} />
      {/if}
    {/if}
    <GameRules {g} onrules={r => (rules = r)} />
  {/if}
  {#if nameFor}<AskText title="Name in the game" desc="Leave it empty to use the profile name." value={nameFor.nick} placeholder={nameFor.default_name} saveLabel="Save" onsave={v => setNick(nameFor!, v)} onclose={() => (nameFor = null)} />{/if}
{/if}

<style>
  .sub { font-size: 0.9375rem; font-weight: 700; letter-spacing: 0.12em; text-transform: uppercase; color: var(--faint); margin: 18px 4px 2px; }
  .seg { display: flex; flex-wrap: wrap; gap: 10px; margin: 12px 4px 4px; }
  .seg-b { display: inline-flex; align-items: center; gap: 10px; width: auto; min-width: 0; }
  .sav { position: relative; width: 28px; height: 28px; min-width: 28px; max-width: 28px; border-radius: 50%; overflow: hidden; display: inline-block; flex: none; }
  .sav :global(.avimg), .sav :global(.avtxt) { width: 100%; height: 100%; }
  .sav :global(.avtxt) { display: inline-flex; align-items: center; justify-content: center; font-size: 0.875rem; font-weight: 700; color: #fff; }
  .cap { font-size: 0.9375rem; color: var(--dim); margin: 2px 8px 10px; }
  .lead { font-size: 1.0625rem; color: var(--dim); padding: 4px 8px 8px; }
</style>
