<script lang="ts">
  // Settings, Storage: how Obsydyn backs saves up, the folder of your own sync program for saves
  // (nothing goes through Obsydyn's servers; there are none), and every game that has saves.
  import Row from './Row.svelte'
  import { app, gs, setG, toast, profile, closeOv, openGame } from './state.svelte'
  import { tr, tf, raw } from './lang.svelte'
  import { api, type SaveInfo, type CloudInfo } from './api'
  import { pairs } from './Opt'
  import { gb } from './storage-calc'

  let cloud = $state<CloudInfo | null>(null)
  let rows = $state<SaveInfo[] | null>(null)
  let all = $state(false)
  const me = $derived(profile()?.id ?? 0)
  const titleOf = (id: string) => app.games.find(g => g.id === id)?.title ?? id
  const shown = $derived(rows ? (all ? rows : rows.slice(0, 5)) : [])
  const PLAN: Record<string, string> = { same: 'Same on every PC', upload: 'This PC is newer', download: 'Cloud is newer', conflict: 'Both changed', nothing: '', busy: 'Playing', none: '' }
  function load() {
    api.cloudsaveInfo().then(c => (cloud = c)).catch(() => {})
    api.savexOverview(app.games.filter(g => g.source !== 'app').map(g => g.id), me).then(r => (rows = r.filter(x => x.verdict === 'ok').sort((a, b) => b.live_ms - a.live_ms))).catch(() => (rows = []))
  }
  $effect(() => { app.games.length; me; load() })
  async function pick() {
    const p = await api.pickPath(true, tr('Choose the folder your sync program keeps in step')).catch(() => null)
    if (!p) return
    try { cloud = await api.cloudsaveSetDir(p); toast('Cloud folder set'); load() } catch (e) { toast(String(e)) }
  }
  async function clear() { cloud = await api.cloudsaveSetDir('').catch(() => cloud); toast('Cloud folder removed. The copies in it stay.'); load() }
  function open(id: string) { const g = app.games.find(x => x.id === id); if (!g) return; closeOv('settings'); openGame(g) }
  const conflicts = $derived((rows ?? []).filter(r => r.cloud.on && r.cloud.plan === 'conflict').length)
</script>

<div class="sub">{tr('Saves and backups')}</div>
<Row label="Back up saves before a game starts" desc="A dated copy of the saves, only when they changed, and only for games whose save folder Obsydyn knows or you chose. Online and anti-cheat games are left alone." kind="toggle" on={gs('autosave', 'on') !== 'off'} onchange={v => setG('autosave', v ? 'on' : 'off')} />
<Row label="Backups kept per game" desc="The oldest ones are deleted when there are more." kind="cycle" value={gs('savekeep', '5')} options={pairs([['3', '3'], ['5', '5'], ['10', '10'], ['20', '20']])} onchange={v => setG('savekeep', String(v))} />
<Row label="Cloud folder for saves" desc={cloud?.ok ? tf('{0}{1}. Switch it on per game, on the game\'s Files tab.', raw(cloud.dir), cloud.provider ? ' (' + cloud.provider + ')' : '') : tr('A folder your own sync program (OneDrive, Dropbox, Nextcloud) keeps in step. Obsydyn only copies saves into it. It never signs in anywhere.')} kind="button" value={cloud?.ok ? 'Change' : 'Choose'} onclick={pick} />
{#if cloud?.ok}<Row label="Stop using the cloud folder" desc="Games stop syncing. The copies in the folder stay where they are." kind="button" value="Stop" onclick={clear} />{/if}
{#if conflicts}<div class="lead bad">{tf('Games changed on two PCs: {0}. Open them to choose which saves to keep.', conflicts)}</div>{/if}

{#if rows?.length}
  <div class="sub">{tr('Games with saves')}</div>
  {#each shown as r (r.game)}
    <Row label={raw(titleOf(r.game))} desc={tf('{0} files, {1} · {2} backups', r.live_files, gb(r.live_bytes), r.backups.length) + (r.cloud.on && PLAN[r.cloud.plan] ? ' · ' + tr(PLAN[r.cloud.plan]) : '')} kind="button" value="Open" onclick={() => open(r.game)} />
  {/each}
  {#if rows.length > 5 && !all}<Row label="Show all games with saves" desc={tf('{0} games', rows.length)} kind="button" value="Show" onclick={() => (all = true)} />{/if}
{:else if rows}
  <div class="lead">{tr('No games with saves found yet. Choose a save folder on a game\'s Files tab.')}</div>
{/if}

<style>
  .sub { font-size: 0.9375rem; font-weight: 700; letter-spacing: 0.12em; text-transform: uppercase; color: var(--faint); margin: 18px 4px 2px; }
  .lead { font-size: 1.0625rem; color: var(--dim); padding: 4px 8px 8px; line-height: 1.4; }
  .lead.bad { color: #ffcf8a; }
</style>
