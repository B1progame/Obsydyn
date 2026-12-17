<script lang="ts">
  // Saves of one game: back them up now, and put an earlier backup back. The saves as they are now are
  // always backed up first, so a restore can be undone. The save folder is the one you choose
  // (Minecraft Java's worlds are found by themselves); Obsydyn keeps the last 5 backups.
  import Row from './Row.svelte'
  import CloudChip from './CloudChip.svelte'
  import { gs, setG, toast, profile } from './state.svelte'
  import { tr, tf } from './lang.svelte'
  import { api, type SaveBackup } from './api'
  let { g }: { g: { id: string; title: string } } = $props()

  let found = $state<string | null>(null)
  let list = $state<SaveBackup[]>([])
  let armed = $state('')
  let armT: ReturnType<typeof setTimeout> | undefined
  const me = $derived(profile()?.id ?? 0)
  const own = $derived(gs('savedir:' + g.id, ''))
  const folder = $derived(own || found || '')
  const when = (ms: number) => new Date(ms).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })
  function reload() { const id = g.id; api.savesList(id, me).then(v => { if (id === g.id) list = v }).catch(() => (list = [])) }
  $effect(() => { const id = g.id; found = null; api.savesFolder(id).then(v => { if (id === g.id) found = v }).catch(() => {}); reload() })
  async function choose() {
    const p = await api.pickPath(true, tr('Choose the folder this game keeps its saves in')).catch(() => null)
    if (p) { await setG('savedir:' + g.id, p); toast('Save folder set') }
  }
  async function backup() {
    try { await api.savesBackup(g.id, me, folder); toast('Saves backed up'); reload() } catch (e) { toast(String(e)) }
  }
  async function restore(b: SaveBackup) {
    if (armed !== b.path) { armed = b.path; clearTimeout(armT); armT = setTimeout(() => (armed = ''), 4000); toast(tf('Press again to put back the saves from {0}. The saves now are backed up first.', when(b.at_ms)), 3500); return }
    armed = ''
    try { await api.savesRestore(g.id, me, b.path, folder); toast('Saves restored. The saves from before are in the list.'); reload() } catch (e) { toast(String(e)) }
  }
</script>

<div class="sub">Saves <CloudChip id={g.id} /></div>
<Row label="Save folder" desc={folder ? folder : tr('Where this game keeps its saves. Many keep them in Documents or AppData; choose that folder to back it up.')} kind="button" value={folder ? 'Change' : 'Choose'} onclick={choose} />
{#if folder}
  <Row label="Back up saves now" desc="A dated copy, kept next to Obsydyn's data. The last 5 are kept." kind="button" value="Back up" onclick={backup} />
  {#each list as b (b.path)}
    <Row label={tf('Restore from {0}', when(b.at_ms))} desc={armed === b.path ? 'Press again to confirm. The saves now are backed up first.' : 'Close the game first.'} kind="button" danger={armed === b.path} value={armed === b.path ? 'Confirm' : 'Restore'} onclick={() => restore(b)} />
  {:else}
    <div class="lead">{tr('No backups yet.')}</div>
  {/each}
{/if}

<style>
  .sub { display: flex; align-items: center; gap: 14px; font-size: 0.9375rem; font-weight: 700; letter-spacing: 0.12em; text-transform: uppercase; color: var(--faint); margin: 18px 4px 2px; }
  .lead { font-size: 1.0625rem; color: var(--dim); padding: 4px 8px 8px; }
</style>
