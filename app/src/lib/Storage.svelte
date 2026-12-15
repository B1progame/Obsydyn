<script lang="ts">
  // Storage: free and used space per drive, and how much each game takes (counted in the background and
  // remembered). Steam's own storage manager moves Steam games; games you added by hand can be moved
  // by Obsydyn: copied, checked, and only then deleted from the old place.
  import Row from './Row.svelte'
  import { toast } from './state.svelte'
  import { tr, tf } from './lang.svelte'
  import { api, type StorageOverview, type GameSize } from './api'
  import { onDestroy } from 'svelte'

  let ov = $state<StorageOverview | null>(null)
  let sort = $state('size')
  let all = $state(false)
  let moving = $state<{ id: string; title: string; dest: string } | null>(null)
  let prog = $state('')
  let armed = $state(false)
  const load = () => api.storageOverview().then(v => (ov = v)).catch(() => {})
  load()
  api.storageScan(false).catch(() => {})
  const t = setInterval(() => { if (ov?.scanning || ov?.games.some(g => g.bytes === null)) load() }, 2500)
  const off = api.onProgress(p => { if (p.task === 'relocate') prog = `${p.done} / ${p.total} MB` })
  onDestroy(() => { clearInterval(t); off.then(f => f()) })

  const gb = (b: number) => (b >= 1e9 ? (b >= 1e11 ? Math.round(b / 1e9) : (b / 1e9).toFixed(1)) + ' GB' : Math.max(1, Math.round(b / 1e6)) + ' MB')
  const games = $derived((ov?.games ?? []).slice().sort((a, b) => sort === 'size' ? (b.bytes ?? -1) - (a.bytes ?? -1) : a.title.localeCompare(b.title)))
  const shown = $derived(all ? games : games.slice(0, 12))
  const counted = $derived(ov ? ov.games.filter(g => g.bytes !== null).length : 0)

  async function choose(g: GameSize) {
    const dest = await api.pickPath(true, tf('Move {0} to which folder?', g.title)).catch(() => null)
    if (dest) { moving = { id: g.id, title: g.title, dest }; armed = false }
  }
  async function go() {
    if (!moving) return
    if (!armed) { armed = true; toast('Press again to start. The old copy is deleted only after every file arrived.', 4000); return }
    const m = moving
    prog = '0'
    try { await api.storageMove(m.id, m.dest); toast(tf('{0} moved', m.title)); moving = null; prog = ''; api.storageScan(true).catch(() => {}); load() } catch (e) { toast(String(e)); prog = ''; moving = null }
  }
  function open(g: GameSize) {
    if (g.how === 'steam') { const id = g.id.replace('steam:', ''); api.openUrl('steam://gameproperties/' + id).catch(e => toast(String(e))); toast('In Steam: Local files, Move install folder', 5000) }
    else if (g.how === 'move') choose(g)
    else toast('This game belongs to its launcher. Move it there, so the launcher does not lose it.', 5000)
  }
</script>

<div class="sub">Storage</div>
{#each ov?.drives ?? [] as d (d.mount)}
  <Row label={d.mount} desc={d.name} value={`${gb(d.free)} free of ${gb(d.total)}`} bar={(d.total - d.free) / d.total} />
{/each}
{#if ov}
  <Row label="Sort games by" kind="cycle" value={sort} options={[{ v: 'size', l: 'Size' }, { v: 'name', l: 'Name' }]} onchange={v => (sort = String(v))} />
  {#if ov.scanning || counted < ov.games.length}<div class="note">{tf('Counting the games: {0} of {1}', counted, ov.games.length)}</div>{/if}
  {#each shown as g (g.id)}
    <Row label={g.title} desc={`${g.drive || g.folder}${g.how === 'steam' ? ' · ' + tr('Steam moves it') : g.how === 'move' ? ' · ' + tr('Obsydyn can move it') : ''}`} kind="button" value={g.bytes === null ? '…' : gb(g.bytes)} onclick={() => open(g)} />
  {/each}
  {#if games.length > 12}<Row label={all ? 'Show fewer' : `Show all ${games.length} games`} kind="button" value={all ? 'Fewer' : 'All'} onclick={() => (all = !all)} />{/if}
  <Row label="Steam's storage manager" desc="Move Steam games between drives, and add a drive, in Steam itself." kind="button" value="Open" onclick={() => api.openUrl('steam://open/storage').catch(e => toast(String(e)))} />
  {#if moving}
    <Row label={tf('Move {0}', moving.title)} desc={prog ? tf('Copying: {0}', prog) : tf('To {0}. The files are copied and checked first; the old folder is deleted only after that.', moving.dest)} kind="button" danger={armed} value={prog ? '…' : armed ? 'Confirm' : 'Move'} disabled={!!prog} onclick={go} />
    {#if !prog}<Row label="Cancel" kind="button" value="Cancel" onclick={() => (moving = null)} />{/if}
  {/if}
{/if}

<style>
  .sub { font-size: 0.9375rem; font-weight: 700; letter-spacing: 0.12em; text-transform: uppercase; color: var(--dim); margin: 40px 6px 14px; }
  .note { font-size: 1.0625rem; color: var(--dim); padding: 4px 6px 8px; }
</style>
