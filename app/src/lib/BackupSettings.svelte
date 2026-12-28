<script lang="ts">
  // Backup to a chosen folder or external drive, and a checked restore. No passwords, keys or PINs go out.
  import Row from './Row.svelte'
  import { app, gs, setG, toast, pid } from './state.svelte'
  import { pairs } from './Opt'
  import { api } from './api'
  import { askParent, askPin } from './parent.svelte'
  import { tr, tf, raw, locale } from './lang.svelte'

  import { backupWhy as why, EJECT } from './backupText'
  import type { BackupDrive, BackupState, BackupPreview } from './api'

  let st = $state<BackupState | null>(null)
  let drives = $state<BackupDrive[]>([])
  let what = $state<BackupPreview | null>(null)
  api.backupDrives().then(v => (drives = v)).catch(() => {})
  const gb = (n: number) => `${(n / 1e9).toFixed(n < 1e10 ? 1 : 0)} GB`
  async function useDrive(id: string) { try { await api.backupUseDrive(id); app.g.backup_plug = ''; toast(tr('Drive chosen')) } catch (e) { toast(why(e), 6000) } await load() }
  async function ask(b: string) {
    what = null
    try { what = await api.backupPreview(b); sure = b } catch (e) { toast(why(e), 6000) }
  }
  let busy = $state(false), sure = $state('')
  const load = () => api.backupState().then(v => (st = v)).catch(() => {})
  load()
  async function choose() { const p = await api.pickPath(true, tr('Backup folder')).catch(() => null); if (p) { await setG('backup_dir', p); await api.backupRemember().catch(() => {}); app.g.backup_plug = ''; await load() } }
  async function now() {
    busy = true
    try { await api.backupNow(); toast(tr('Backup made and checked') + (st?.drive ? '. ' + tr(EJECT) : ''), st?.drive ? 9000 : 3600) } catch (e) { toast(why(e), 6000) }
    busy = false; await load()
  }
  async function restore(name: string) {
    const pin = await askParent('Parent PIN', pid())
    if (pin === null) return
    busy = true
    try { await api.backupRestore(name, pin || null) }
    catch (e) {
      // PINs never leave the PC: when one is lost and no adult would have one, an adult chooses it now (twice)
      if (String(e) !== 'newpin') toast(why(e), 6000)
      else {
        toast(why(e), 8000)
        const typed = (title: string, ok: (p: string) => boolean) => askPin(tr(title), async p => ({ ok: ok(p), locked: 0, left: 5 }))
        const first = await typed('New adult PIN', p => p.length === 4)
        const again = first === null ? null : await typed('Type it again', p => p === first)
        if (again !== null) { try { await api.backupRestore(name, pin || null, again) } catch (e2) { toast(why(e2), 6000) } }
      }
    }
    busy = false; sure = ''
  }
  // Obsydyn-backup-20261222213000 -> a date people read
  const when = (n: string) => { const m = /(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)/.exec(n); return m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5])).toLocaleString(locale()) : n }
</script>

<Row label="Backup folder" desc={!st?.dir ? 'A folder on this PC or an external drive' : st.present ? (st.free === null ? raw(st.dir) : tf('{0}, {1} free', raw(st.dir), raw(gb(st.free)))) : st.drive ? 'The backup drive is not plugged in.' : raw(st.dir)} kind="button" value="Choose" onclick={choose} />
{#each drives as d (d.id)}
  <Row label={tf('Use drive: {0}', raw(d.name ? `${d.name} (${d.root})` : d.root))} desc={tf('{0} free of {1}. Recognised again even with another letter.', raw(gb(d.free)), raw(gb(d.total)))} kind="button" value="Use" onclick={() => useDrive(d.id)} />
{/each}
{#if st?.drive}
  <Row label="When the drive is plugged in" desc="Makes a backup by itself." kind="cycle" value={gs('backup_plug', '')} options={pairs([['', 'Ask'], ['on', 'Back up'], ['off', 'Do nothing']])} onchange={v => setG('backup_plug', String(v))} />
{/if}
<Row label="Scheduled backups" desc="Checked at start. Saves, settings and profiles. Screensaver pictures and mods are not included. No passwords, keys or PINs." kind="cycle" value={gs('backup', 'off')} options={pairs([['off', 'Off'], ['weekly', 'Weekly'], ['daily', 'Daily']])} onchange={v => setG('backup', String(v))} />
<p class="rule">{tr('Old automatic copies are thinned out: the newest five stay, and one for each of the last three months. Copies made by hand and other files are never deleted.')}</p>
{#if st?.dir && st.present}
  {#if st.unfinished}<p class="rule">{tr('An interrupted copy was found. It is not used, and the next backup clears it away.')}</p>{/if}
  <Row label="Back up now" desc={st.last ? tf('Last backup: {0}', raw(new Date(st.last * 1000).toLocaleString(locale()))) : tr('No backup yet')} kind="button" value={busy ? 'Working' : 'Start'} onclick={() => { if (!busy) now() }} />
  {#each st.backups.slice(0, 5) as b (b)}
    <Row label={tf('Restore: {0}', raw(when(b)))} desc={sure === b && what ? tf('Checked. Replaces today’s settings and saves with: {0}; save files: {1}; size: {2}. Today’s data is moved aside first, not deleted.', raw(what.profiles.join(', ')), what.saves, raw(what.bytes < 1e9 ? `${Math.max(1, Math.round(what.bytes / 1e6))} MB` : gb(what.bytes))) : ''} kind="button" value={sure === b ? 'Yes, restore' : 'Restore'} onclick={() => { if (busy) return; if (sure === b) restore(b); else ask(b) }} />
  {/each}
{/if}

<style>
  .rule { margin: 2px 8px 6px; font-size: 1rem; line-height: 1.45; color: var(--dim); }
</style>
