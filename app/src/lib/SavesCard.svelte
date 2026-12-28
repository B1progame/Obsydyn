<script lang="ts">
  // Saves of one game: a dated backup before every start (Settings, Storage), a backup by hand, every
  // backup in a list with its size, one press to put one back (the saves now are backed up first, so a
  // restore can be undone), delete, clean up, and the person's own cloud folder: the same saves on
  // every PC, through the sync program they already use. Obsydyn only copies files into that folder.
  import Row from './Row.svelte'
  import CloudChip from './CloudChip.svelte'
  import Icon from './Icon.svelte'
  import { gs, setG, toast, profile } from './state.svelte'
  import { tr, tf, raw } from './lang.svelte'
  import { api, native, type SaveInfo, type CloudInfo } from './api'
  import { mockEnable } from './savescenery'
  import { gb } from './storage-calc'
  let { g }: { g: { id: string; title: string } } = $props()

  let info = $state<SaveInfo | null>(null)
  let cloud = $state<CloudInfo | null>(null)
  let armed = $state('')
  let busy = $state(false)
  let armT: ReturnType<typeof setTimeout> | undefined
  const me = $derived(profile()?.id ?? 0)
  const own = $derived(gs('savedir:' + g.id, ''))
  const folder = $derived(own || info?.folder || '')
  const keep = $derived(Math.max(1, parseInt(gs('savekeep', '5')) || 5))
  const list = $derived(info?.backups ?? [])
  const cl = $derived(info?.cloud)
  const blocked = $derived(!!info && info.verdict !== 'ok')
  const when = (ms: number) => new Date(ms).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })
  function reload() { const id = g.id; api.savexInfo(id, me).then(v => { if (id === g.id) info = v }).catch(() => (info = null)) }
  $effect(() => { const id = g.id; info = null; api.cloudsaveInfo().then(c => { if (id === g.id) cloud = c }).catch(() => {}); reload() })
  async function choose() {
    const p = await api.pickPath(true, tr('Choose the folder this game keeps its saves in')).catch(() => null)
    if (p) { await setG('savedir:' + g.id, p); toast('Save folder set'); reload() }
  }
  async function backup() {
    try { await api.savexBackup(g.id, me, folder); toast('Saves backed up'); reload() } catch (e) { toast(String(e)) }
  }
  function arm(key: string, text: string) { armed = key; clearTimeout(armT); armT = setTimeout(() => (armed = ''), 4000); toast(text, 3500) }
  async function restore(path: string, at: number) {
    if (armed !== path) return arm(path, tf('Press again to put back the saves from {0}. The saves now are backed up first.', when(at)))
    armed = ''
    try { await api.savexRestore(g.id, me, path, folder); toast('Saves restored. The saves from before are in the list.'); reload() } catch (e) { toast(String(e)) }
  }
  async function remove(path: string) {
    if (armed !== 'x' + path) return arm('x' + path, tr('Press again to delete this backup for good.'))
    armed = ''
    try { await api.savexDelete(g.id, me, path); reload() } catch (e) { toast(String(e)) }
  }
  async function tidy() {
    try { const n = await api.savexPrune(g.id, me, keep); toast(tf('{0} old backups deleted', n)); reload() } catch (e) { toast(String(e)) }
  }
  async function cloudOn(v: boolean) {
    await setG('cloudgame:' + g.id, v ? 'on' : '')
    if (!native) mockEnable(g.id, v)
    reload()
    if (v) await sync(null)
  }
  const SAID: Record<string, string> = { same: 'Your saves are the same on every PC.', uploaded: 'Your saves are in your cloud folder now.', downloaded: 'The saves from your cloud folder are in place. The ones from before are backed up.', conflict: 'Both sides changed. Choose which saves to keep.', nothing: 'There are no saves to sync yet.' }
  async function sync(choice: 'mine' | 'cloud' | null) {
    busy = true
    try { const r = await api.cloudsaveSync(g.id, me, choice); toast(SAID[r] ?? r) } catch (e) { toast(String(e)) }
    busy = false
    reload()
  }
  const PLAN: Record<string, string> = { same: 'Same on every PC', upload: 'This PC has newer saves', download: 'Your cloud folder has newer saves', conflict: 'Both changed: you choose', nothing: 'No saves yet', busy: 'Close the game to sync', none: '' }
</script>

<div class="sub">Saves <CloudChip id={g.id} /></div>
<Row label="Save folder" desc={folder ? folder : tr('Where this game keeps its saves. Many keep them in Documents or AppData; choose that folder to back it up.')} kind="button" value={folder ? 'Change' : 'Choose'} onclick={choose} />
{#if blocked}
  <div class="lead">{tr('Obsydyn leaves online and anti-cheat games alone: no backups or cloud copies of their saves.')}</div>
{:else if folder}
  {#if info && info.live_files}<div class="lead">{tf('{0} files, {1}. Last changed {2}.', info.live_files, gb(info.live_bytes), when(info.live_ms))}</div>{/if}
  <Row label="Back up saves now" desc={tf('A dated copy, kept next to Obsydyn\'s data. The newest {0} are kept.', keep)} kind="button" value="Back up" onclick={backup} />
  {#each list as b (b.path)}
    <div class="bk lg-inset">
      <span class="bt"><b>{when(b.at_ms)}</b><small>{tf('{0} files, {1}', b.files, gb(b.bytes))}</small></span>
      <button class="lg-pill sm" class:warn={armed === b.path} data-f type="button" onclick={() => restore(b.path, b.at_ms)}><Icon name="back" size={20} />{armed === b.path ? tr('Confirm') : tr('Restore')}</button>
      <button class="lg-pill sm quiet" class:warn={armed === 'x' + b.path} data-f type="button" onclick={() => remove(b.path)} aria-label={tr('Delete')}><Icon name="x" size={20} />{armed === 'x' + b.path ? tr('Confirm') : ''}</button>
    </div>
  {:else}
    <div class="lead">{tr('No backups yet.')}</div>
  {/each}
  {#if list.length > keep}<Row label="Clean up" desc={tf('Delete the oldest backups and keep the newest {0}. They take {1} now.', keep, gb(info?.backup_bytes ?? 0))} kind="button" value="Clean up" onclick={tidy} />{/if}

  <div class="sub">Your cloud folder</div>
  {#if !cloud?.ok}
    <div class="lead">{tr('Choose a folder in Settings, Storage, that your own sync program (OneDrive, Dropbox, Nextcloud) already keeps in step. Obsydyn only copies files into it and never signs in anywhere.')}</div>
  {:else}
    <Row label="Same saves on every PC" desc={tf('Copied to {0}{1}. Needs this game closed.', raw(cloud.dir), cloud.provider ? ' (' + cloud.provider + ')' : '')} kind="toggle" on={!!cl?.on} onchange={v => cloudOn(!!v)} />
    {#if cl?.on}
      <div class="lead" class:bad={cl.plan === 'conflict'}>{tr(PLAN[cl.plan] ?? '')}{#if cl.cloud_device}{' · '}{tf('last sent by {0}, {1}', raw(cl.cloud_device), when(cl.cloud_at))}{/if}</div>
      {#if cl.plan === 'conflict'}
        <div class="two">
          <button class="lg-pill" data-f type="button" disabled={busy} onclick={() => sync('mine')}>{tr('Keep the saves of this PC')}</button>
          <button class="lg-pill" data-f type="button" disabled={busy} onclick={() => sync('cloud')}>{tr('Use the saves from the cloud')}</button>
        </div>
        <div class="lead">{tr('The saves you do not keep stay as a backup: this PC\'s in the list, the cloud\'s next to it as an earlier copy.')}</div>
      {:else}
        <Row label="Sync now" desc="Looks at both sides and brings the newer saves over." kind="button" value={busy ? 'Working...' : 'Sync'} onclick={() => sync(null)} disabled={busy} />
      {/if}
      {#if cl.has_previous}<Row label="Earlier cloud copy" desc="The cloud saves a sync replaced. Put them back here; the saves now are backed up first." kind="button" value="Put back" onclick={() => api.cloudsavePrevious(g.id, me).then(() => { toast('Saves restored. The saves from before are in the list.'); reload() }).catch(e => toast(String(e)))} />{/if}
    {/if}
  {/if}
{/if}

<style>
  .sub { display: flex; align-items: center; gap: 14px; font-size: 0.9375rem; font-weight: 700; letter-spacing: 0.12em; text-transform: uppercase; color: var(--faint); margin: 18px 4px 2px; }
  .lead { font-size: 1.0625rem; color: var(--dim); padding: 4px 8px 8px; line-height: 1.4; }
  .lead.bad { color: #ffcf8a; }
  .bk { display: flex; align-items: center; gap: 12px; padding: 12px 18px 12px 28px; border-radius: 26px; }
  .bt { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 3px; }
  .bt b { font-size: 1.1875rem; font-weight: 600; }
  .bt small { font-size: 1rem; color: var(--dim); }
  .bk .lg-pill { height: 48px; padding: 0 20px; display: inline-flex; align-items: center; gap: 8px; }
  .warn { color: #ffb3b3; }
  .two { display: flex; flex-wrap: wrap; gap: 12px; padding: 4px 8px 8px; }
  .two .lg-pill { height: 52px; padding: 0 24px; }
</style>
