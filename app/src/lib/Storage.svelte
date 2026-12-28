<script lang="ts">
  // Storage: a floating window, opened from Settings and from System. Free and used space per drive, and how much each game takes (counted in the background and
  // remembered). Steam's own storage manager moves Steam games; games you added by hand can be moved
  // by Obsydyn: copied, checked, and only then deleted from the old place.
  import Row from './Row.svelte'
  import Icon from './Icon.svelte'
  import StorageDrive from './StorageDrive.svelte'
  import { toast, closeOv } from './state.svelte'
  import { tr, tf, raw } from './lang.svelte'
  import { api, type StorageOverview, type GameSize, type StoragePart } from './api'
  import { askParent } from './parent.svelte'
  import { onDestroy, onMount } from 'svelte'
  import { backHandlers, focusFirst } from './nav'
  import { gb, partsByKind, KIND_LABEL, ago } from './storage-calc'

  let ov = $state<StorageOverview | null>(null)
  let sort = $state('size')
  let all = $state(false)
  let more = $state(false)
  let sel = $state<string | null>(null)
  let moving = $state<{ id: string; title: string; dest: string } | null>(null)
  let prog = $state('')
  let armed = $state(false)
  const load = () => api.storageOverview().then(v => (ov = v)).catch(() => {})
  load()
  api.storageScan(false).catch(() => {})
  const t = setInterval(() => { if (ov?.scanning || ov?.games.some(g => g.counting)) load() }, 1500)
  const off = api.onProgress(p => { if (p.task === 'relocate') prog = `${p.done} / ${p.total} MB` })
  // closing the page stops the counting
  onDestroy(() => { clearInterval(t); off.then(f => f()); api.storageCancel().catch(() => {}) })

  const games = $derived((ov?.games ?? []).slice().sort((a, b) => sort === 'size' ? (b.bytes ?? -1) - (a.bytes ?? -1) : a.title.localeCompare(b.title)))
  const shown = $derived(all ? games : games.slice(0, 8))
  const counted = $derived(ov ? ov.games.filter(g => !g.counting).length : 0)
  const cur = $derived(sel ? ov?.games.find(g => g.id === sel) ?? null : null)
  const busy = $derived(!!ov && (ov.scanning || ov.games.some(g => g.counting)))
  const pctDone = $derived(ov && ov.total > 0 ? Math.min(100, Math.round((ov.done / ov.total) * 100)) : 0)

  async function choose(g: GameSize) {
    const dest = await api.pickPath(true, tf('Move {0} to which folder?', g.title)).catch(() => null)
    if (dest) { moving = { id: g.id, title: g.title, dest }; armed = false }
  }
  const close = () => closeOv('storage')
  const openGame = (g: GameSize) => { sel = g.id; setTimeout(() => focusFirst('[data-detail] [data-f]'), 60) }
  const backToList = () => { sel = null; moving = null; setTimeout(() => focusFirst('[data-default]'), 60) }
  const back = () => { if (sel) backToList(); else close() }
  onMount(() => { setTimeout(() => focusFirst('[data-default]'), 80) })
  // saves kept from removed profiles: listed here, removed only after a second press (and a parent's PIN)
  let left = $state<Awaited<ReturnType<typeof api.savesLeft>>>([]), sureLeft = $state(0)
  const loadLeft = () => api.savesLeft().then(v => (left = v)).catch(() => {})
  loadLeft()
  async function removeLeft(profile: number) {
    if (sureLeft !== profile) { sureLeft = profile; return }
    const pin = await askParent('Parent PIN')
    if (pin === null) return
    try { await api.savesLeftRemove(profile, pin || undefined); toast(tr('Saves deleted')) } catch (e) { toast(String(e) === 'parent' ? tr('That needs the PIN of a parent.') : String(e), 6000) }
    sureLeft = 0; await loadLeft()
  }
  $effect(() => { backHandlers.storage = () => back(); return () => { delete backHandlers.storage } })

  async function go() {
    if (!moving) return
    if (!armed) { armed = true; toast('Press again to start. The old copy is deleted only after every file arrived.', 4000); return }
    const m = moving
    prog = '0'
    try { await api.storageMove(m.id, m.dest); toast(tf('{0} moved', m.title)); moving = null; prog = ''; api.storageScan(true).catch(() => {}); load() } catch (e) { toast(String(e)); prog = ''; moving = null }
  }
  function launcherNote(g: GameSize) {
    if (g.how === 'steam') { const id = g.id.replace('steam:', ''); api.openUrl('steam://gameproperties/' + id).catch(e => toast(String(e))); toast('In Steam: Local files, Move install folder', 5000) }
    else if (g.how === 'move') choose(g)
    else toast('This game belongs to its launcher. Move it there, so the launcher does not lose it.', 5000)
  }
  const openPart = (g: GameSize, p: StoragePart) => api.storageOpen(g.id, p.path).catch(e => toast(String(e)))
  const kinds = (g: GameSize) => [...new Set(g.parts.map(p => tr(KIND_LABEL[p.kind])))].join(' · ')
  const partDesc = (g: GameSize, p: StoragePart) => {
    const bits = [p.path]
    if (p.partial) bits.push(tr('Partly readable: the real size is larger'))
    if (p.shared_with.length) bits.push(tf('Also used by {0}', p.shared_with.join(', ')))
    return bits.join(' · ')
  }
</script>

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
<div class="st lg-scrim" onclick={e => { if (e.target === e.currentTarget) close() }}>
  <div class="panel lg" data-ov>
    <header>
      <div class="mark lg-orb"><Icon name="drive" size={40} /></div>
      <div class="head">
        <div class="lg-cap">{cur ? tr('Storage') : tr('Settings')}</div>
        <div class="title">{cur ? raw(cur.title) : tr('Storage')}</div>
        <div class="sub">
          {#if cur}{cur.bytes === null ? tr('Counting…') : gb(cur.bytes)}{cur.partial ? ' +' : ''} · {kinds(cur)}
          {:else if ov}{busy ? tf('Counting the games: {0} of {1}', counted, ov.games.length) : tf('{0} games', ov.games.length)}{ov.at && !busy ? ' · ' + (ago(ov.at) === 'just now' ? tr('Updated just now') : tf('Updated {0} ago', ago(ov.at))) : ''}
          {:else}{tr('Counting the games…')}{/if}
        </div>
        {#if busy && ov && ov.total > 0}<div class="prog" role="progressbar" aria-valuenow={pctDone} aria-valuemin="0" aria-valuemax="100"><i style:width="{pctDone}%"></i></div>{/if}
      </div>
    </header>
    <section class="pane scroll" data-detail={cur ? '' : undefined}>
      {#if cur}
        {#each partsByKind(cur) as grp (grp.kind)}
          <div class="grp">{tr(KIND_LABEL[grp.kind])}</div>
          {#each grp.parts as p (p.path)}
            <Row label={grp.kind === 'instances' || grp.kind === 'worlds' ? raw(p.label) : tr(p.label)} desc={partDesc(cur, p)} kind="button" value={p.bytes === null ? '…' : gb(p.bytes) + (p.partial ? ' +' : '')} onclick={() => openPart(cur, p)} />
          {/each}
        {/each}
        <div class="grp">{tr('Actions')}</div>
        {#if cur.how === 'steam'}<Row label="Move in Steam" desc="Steam moves its own games: Local files, Move install folder." kind="button" value="Open" onclick={() => launcherNote(cur)} />
        {:else if cur.how === 'move'}<Row label={tf('Move {0}', cur.title)} desc="Copies the files, checks them, and only then deletes the old folder." kind="button" value="Move" onclick={() => launcherNote(cur)} />
        {:else}<Row label="Moving this game" desc="It belongs to its launcher. Move it there, so the launcher does not lose it." kind="button" value="Why" onclick={() => launcherNote(cur)} />{/if}
        {#if moving && moving.id === cur.id}
          <Row label={tf('Move {0}', moving.title)} desc={prog ? tf('Copying: {0}', prog) : tf('To {0}. The files are copied and checked first; the old folder is deleted only after that.', moving.dest)} kind="button" danger={armed} value={prog ? '…' : armed ? 'Confirm' : 'Move'} disabled={!!prog} onclick={go} />
          {#if !prog}<Row label="Cancel" kind="button" value="Cancel" onclick={() => (moving = null)} />{/if}
        {/if}
      {:else}
        {#if left.length}
          <div class="sub">{tr('Saves of removed profiles')}</div>
          {#each left as l (l.profile)}
            <Row label={raw(l.name || tr('Removed profile'))} desc={raw(`${l.games.slice(0, 4).join(', ')}${l.games.length > 4 ? ', \u2026' : ''} · ${gb(l.bytes)}`)} kind="button" value={tr(sureLeft === l.profile ? 'Delete for good' : 'Delete')} onclick={() => removeLeft(l.profile)} />
          {/each}
        {/if}
        {#if ov?.drives.length}
          <div class="drives">
            {#each ov.drives as d (d.mount)}<StorageDrive {d} games={ov.games} />{/each}
          </div>
        {/if}
        {#if ov}
          <div class="grp">{tr('Games')}</div>
          {#each shown as g (g.id)}
            <Row label={raw(g.title)} desc={`${kinds(g)}${g.partial ? ' · ' + tr('partly readable') : ''}${g.how === 'steam' ? ' · ' + tr('Steam moves it') : g.how === 'move' ? ' · ' + tr('Obsydyn can move it') : ''}`} kind="button" value={g.bytes === null ? '…' : gb(g.bytes) + (g.partial ? ' +' : '')} onclick={() => openGame(g)} />
          {/each}
          {#if games.length > 8}<Row label={all ? 'Show fewer' : `Show all ${games.length} games`} kind="button" value={all ? 'Fewer' : 'All'} onclick={() => (all = !all)} />{/if}
          <div class="grp">{tr('Tools')}</div>
          <Row label="More options" desc="Sorting, counting again and Steam's storage manager" kind="toggle" on={more} onchange={v => (more = !!v)} />
          {#if more}
          <Row label="Sort games by" kind="cycle" value={sort} options={[{ v: 'size', l: 'Size' }, { v: 'name', l: 'Name' }]} onchange={v => (sort = String(v))} />
          <Row label="Count again" desc="Reads every folder again. Nothing is deleted." kind="button" value={busy ? '…' : 'Count'} disabled={busy} onclick={() => { api.storageScan(true).catch(() => {}); load() }} />
          <Row label="Steam's storage manager" desc="Move Steam games between drives, and add a drive, in Steam itself." kind="button" value="Open" onclick={() => api.openUrl('steam://open/storage').catch(e => toast(String(e)))} />
          {/if}
        {:else}
          <div class="muted">{tr('Counting the games…')}</div>
        {/if}
      {/if}
    </section>
    <div class="foot"><button class="back lg-pill quiet" data-f data-default onclick={back}><Icon name="left" size={20} />{tr('Back')}</button></div>
  </div>
</div>

<style>
  .st { z-index: 64; }
  .panel { width: 1180px; height: 880px; display: flex; flex-direction: column; overflow: hidden; animation: rise 0.5s var(--ease); }
  @keyframes rise { from { transform: translateY(24px) scale(0.985); opacity: 0.4; } }
  @media (prefers-reduced-motion: reduce) { .panel { animation: none; } }
  header { display: flex; align-items: center; gap: 30px; padding: 36px 52px 26px; border-bottom: 1px solid rgba(255, 255, 255, 0.07); }
  .mark { --s: 88px; border-radius: 28px; box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.4), 0 6px 16px -6px rgba(0, 0, 0, 0.5), 0 0 60px color-mix(in srgb, var(--ac) 30%, transparent); }
  .head { flex: 1; min-width: 0; }
  .title { font-size: 2.5rem; font-weight: 760; letter-spacing: -0.01em; line-height: 1.1; margin-top: 6px; }
  .sub { font-size: 1.125rem; color: var(--dim); margin-top: 8px; }
  .pane { flex: 1; min-height: 0; overflow-y: auto; scrollbar-width: none; display: flex; flex-direction: column; gap: 10px; padding: 24px 66px 24px; }
  .pane::-webkit-scrollbar { display: none; }
  .pane > :global(*) { flex-shrink: 0; }
  .drives { display: grid; grid-template-columns: repeat(auto-fit, minmax(420px, 1fr)); gap: 14px; margin-bottom: 8px; }
  .prog { height: 6px; border-radius: 3px; background: rgba(255, 255, 255, 0.1); overflow: hidden; margin-top: 12px; max-width: 420px; }
  .prog i { display: block; height: 100%; background: linear-gradient(90deg, var(--ac), var(--ac2)); transition: width 0.4s var(--ease); }
  .grp { font-size: 0.9375rem; font-weight: 650; letter-spacing: 0.06em; text-transform: uppercase; color: var(--dim); padding: 14px 10px 2px; }
  .muted { font-size: 1.125rem; color: var(--dim); padding: 6px 8px; }
  .foot { display: flex; padding: 16px 52px 34px; border-top: 1px solid rgba(255, 255, 255, 0.09); }
  .foot .back { display: inline-flex; align-items: center; gap: 10px; height: 44px; padding: 0 18px; color: var(--dim); font-size: 1rem; font-weight: 600; cursor: pointer; }
  .foot .back:hover:not(:focus) { color: var(--ink, #fff); }
  .foot .back:focus { color: #0a0c14; }
</style>
