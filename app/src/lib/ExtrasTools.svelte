<script lang="ts">
  // Settings, Extras: one calm list of what Obsydyn uses on this PC. Each line: what it is for, whether it is
  // there, and one button. Nothing is downloaded before the question ("Set up everything" lists it first).
  import Row from './Row.svelte'
  import { app, toast } from './state.svelte'
  import { tr, tf } from './lang.svelte'
  import { api } from './api'
  import { openPtSetup } from './tricksui.svelte'
  import { logos, loadLogos, FALLBACK_ICON } from './extralogos.svelte'
  import { tl, TEXT, ORDER, loadTools, askTools, startTools, bytes, sizeOf, fetchable, jobLine, isDriver } from './toolsui.svelte'

  const rows = $derived(ORDER.map(id => tl.tools.find(t => t.id === id)).filter((t): t is NonNullable<typeof t> => !!t))
  const todo = $derived(fetchable())
  const total = $derived(todo.reduce((n, t) => n + t.size, 0))
  const busy = $derived(tl.job.active)
  let armed = $state('')
  $effect(() => { loadTools() })
  $effect(() => { loadLogos(rows) })

  function stateText(t: (typeof rows)[number]): string {
    if (t.state === 'ready') return t.source === 'own' ? tr('Ready, fetched by Obsydyn') : t.source === 'umu' ? tr('Included with umu-launcher') : t.source === 'flatpak' ? tr('Ready, as a Flatpak') : t.source === 'game' ? tr('Fetched for each game that uses it') : tr('Ready')
    if (t.state === 'update') return tf('Update available: {0}', t.latest)
    return tr('Not installed')
  }
  const ver = (t: (typeof rows)[number]) => (t.version && t.state !== 'missing' && (t.source === 'own' || t.id === 'ge-proton' || t.admin) ? ' · ' + t.version : '')
  const detail = (t: (typeof rows)[number]) => tr(TEXT[t.id]?.what ?? '') + ' ' + stateText(t) + ver(t) + '.'
  const steps = (t: (typeof rows)[number]) => (t.state === 'missing' && t.blocker ? tr(TEXT[t.id]?.steps ?? '') : '')

  async function remove(id: string) {
    if (armed !== id) { armed = id; toast(tr('Press again to remove it'), 3500); setTimeout(() => { if (armed === id) armed = '' }, 3500); return }
    armed = ''
    try { await api.toolsRemove(id); toast(isDriver(id) ? tr('The uninstaller is open. Finish it there, then come back here.') : tr('Removed'), isDriver(id) ? 7000 : undefined); loadTools(false) } catch (e) { toast(tr(String(e)), 5000) }
  }
</script>

{#if app.platform === 'linux'}
  <Row label="Set up everything" desc={todo.length ? todo.map(t => TEXT[t.id].name).join(', ') + (total ? ' · ' + bytes(total) : '') : tr('Everything Obsydyn can fetch is there.')} kind="button" value={todo.length ? 'Show what is downloaded' : 'Ready'} disabled={!todo.length || busy} onclick={() => askTools(todo.map(t => t.id), 'plan')} />
{/if}
{#each rows as t (t.id)}
  {@const mine = busy && (tl.job.id === t.id)}
  {@const queued = busy && tl.job.left.includes(t.id)}
  {#if mine}
    <Row label={TEXT[t.id].name} logo={logos[t.id]} icon={FALLBACK_ICON[t.id]} desc={jobLine(tl.job)} kind="button" value="Cancel" bar={tl.job.phase === 'verify' || tl.job.phase === 'place' ? null : tl.job.fraction} onclick={() => api.toolsCancel()} />
  {:else if queued}
    <Row label={TEXT[t.id].name} logo={logos[t.id]} icon={FALLBACK_ICON[t.id]} desc={tr('Waiting for the others')} />
  {:else if t.id === 'protontricks' && t.state === 'missing' && !t.blocker}
    <Row label={TEXT[t.id].name} logo={logos[t.id]} icon={FALLBACK_ICON[t.id]} desc={detail(t)} kind="button" value={tr('Set up') + ' · ' + sizeOf(t)} disabled={busy} onclick={openPtSetup} />
  {:else if t.state === 'missing' && t.installable}
    <Row label={TEXT[t.id].name} logo={logos[t.id]} icon={FALLBACK_ICON[t.id]} desc={detail(t)} kind="button" value={(t.admin ? tr('Install') : tr('Download')) + (sizeOf(t) ? ' · ' + sizeOf(t) : '')} disabled={busy} onclick={() => askTools([t.id], 'plan')} />
  {:else if t.state === 'update'}
    <Row label={TEXT[t.id].name} logo={logos[t.id]} icon={FALLBACK_ICON[t.id]} desc={detail(t)} kind="button" value={tr('Update') + (sizeOf(t) ? ' · ' + sizeOf(t) : '')} disabled={busy} onclick={() => askTools([t.id], 'plan')} />
    {#if t.removable}<Row label={tf('Remove {0}', TEXT[t.id].name)} desc={t.admin ? tr('Windows opens the uninstaller of the program and asks for your permission.') : tr('Only what Obsydyn fetched is removed.')} kind="button" value={armed === t.id ? 'Press again' : 'Remove'} disabled={busy} onclick={() => remove(t.id)} />{/if}
  {:else if t.state === 'ready' && t.removable}
    <Row label={TEXT[t.id].name} logo={logos[t.id]} icon={FALLBACK_ICON[t.id]} desc={detail(t)} kind="button" value={armed === t.id ? 'Press again' : 'Remove'} disabled={busy} onclick={() => remove(t.id)} />
  {:else}
    <Row label={TEXT[t.id].name} logo={logos[t.id]} icon={FALLBACK_ICON[t.id]} desc={[detail(t), steps(t)].filter(Boolean).join(' ')} value={t.state === 'ready' ? 'Ready' : 'Missing'} />
  {/if}
{/each}
{#if tl.job.error && !busy}<Row label="The last download failed" desc={tr(tl.job.error)} />{/if}
