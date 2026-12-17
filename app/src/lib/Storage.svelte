<script lang="ts">
  // Storage: a floating window, opened from Settings and from System. Free and used space per drive, and how much each game takes (counted in the background and
  // remembered). Steam's own storage manager moves Steam games; games you added by hand can be moved
  // by Obsydyn: copied, checked, and only then deleted from the old place.
  import Row from './Row.svelte'
  import Icon from './Icon.svelte'
  import { toast, closeOv } from './state.svelte'
  import { tr, tf } from './lang.svelte'
  import { api, type StorageOverview, type GameSize } from './api'
  import { onDestroy, onMount } from 'svelte'
  import { backHandlers, focusFirst } from './nav'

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
  const close = () => closeOv('storage')
  onMount(() => { setTimeout(() => focusFirst('[data-default]'), 80) })
  $effect(() => { backHandlers.storage = () => close(); return () => { delete backHandlers.storage } })
  const used = (d: { free: number; total: number }) => (d.total > 0 ? (d.total - d.free) / d.total : 0)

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

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
<div class="st lg-scrim" onclick={e => { if (e.target === e.currentTarget) close() }}>
  <div class="panel lg" data-ov>
    <header>
      <div class="mark lg-orb"><Icon name="folder" size={40} /></div>
      <div class="head">
        <div class="lg-cap">Settings</div>
        <div class="title">Storage</div>
        <div class="sub">{ov ? (ov.scanning || counted < ov.games.length ? tf('Counting the games: {0} of {1}', counted, ov.games.length) : tf('{0} games', ov.games.length)) : tr('Counting the games…')}</div>
      </div>
    </header>
    <section class="pane">
      {#if ov?.drives.length}
        <div class="drives">
          {#each ov.drives as d (d.mount)}
            <div class="drive lg-inset quiet">
              <div class="dt"><span class="dm"><Icon name="folder" size={26} /></span><div class="dn"><b>{d.mount}</b><small>{d.name}</small></div><span class="pct" class:full={used(d) > 0.9}>{Math.round(used(d) * 100)}%</span></div>
              <div class="bar"><i style:width="{Math.max(2, Math.round(used(d) * 100))}%" class:full={used(d) > 0.9}></i></div>
              <div class="dl"><span>{tf('{0} used', gb(d.total - d.free))}</span><span>{tf('{0} free of {1}', gb(d.free), gb(d.total))}</span></div>
            </div>
          {/each}
        </div>
      {/if}
      {#if ov}
        <Row label="Sort games by" kind="cycle" value={sort} options={[{ v: 'size', l: 'Size' }, { v: 'name', l: 'Name' }]} onchange={v => (sort = String(v))} />
        {#each shown as g (g.id)}
          <Row label={g.title} desc={`${g.drive || g.folder}${g.how === 'steam' ? ' · ' + tr('Steam moves it') : g.how === 'move' ? ' · ' + tr('Obsydyn can move it') : ''}`} kind="button" value={g.bytes === null ? '…' : gb(g.bytes)} onclick={() => open(g)} />
        {/each}
        {#if games.length > 12}<Row label={all ? 'Show fewer' : `Show all ${games.length} games`} kind="button" value={all ? 'Fewer' : 'All'} onclick={() => (all = !all)} />{/if}
        <Row label="Steam's storage manager" desc="Move Steam games between drives, and add a drive, in Steam itself." kind="button" value="Open" onclick={() => api.openUrl('steam://open/storage').catch(e => toast(String(e)))} />
        {#if moving}
          <Row label={tf('Move {0}', moving.title)} desc={prog ? tf('Copying: {0}', prog) : tf('To {0}. The files are copied and checked first; the old folder is deleted only after that.', moving.dest)} kind="button" danger={armed} value={prog ? '…' : armed ? 'Confirm' : 'Move'} disabled={!!prog} onclick={go} />
          {#if !prog}<Row label="Cancel" kind="button" value="Cancel" onclick={() => (moving = null)} />{/if}
        {/if}
      {:else}
        <div class="muted">{tr('Counting the games…')}</div>
      {/if}
    </section>
    <div class="foot"><button class="back lg-pill quiet" data-f data-default onclick={close}><Icon name="left" size={20} />{tr('Back')}</button></div>
  </div>
</div>

<style>
  .st { z-index: 64; }
  .panel { width: 1180px; max-width: calc(100vw - 80px); height: 880px; max-height: calc(100vh - 80px); display: flex; flex-direction: column; overflow: hidden; animation: rise 0.5s var(--ease); }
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
  .drive { padding: 22px 28px; border-radius: 30px; display: flex; flex-direction: column; gap: 14px; min-width: 0; }
  .dt { display: flex; align-items: center; gap: 16px; }
  .dm { width: 48px; height: 48px; border-radius: 16px; display: grid; place-items: center; background: rgba(255, 255, 255, 0.09); flex: none; }
  .dn { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
  .dn b { font-size: 1.375rem; font-weight: 680; overflow-wrap: anywhere; }
  .dn small { font-size: 1rem; color: var(--dim); overflow-wrap: anywhere; }
  .pct { font-size: 1.75rem; font-weight: 720; letter-spacing: -0.02em; font-variant-numeric: tabular-nums; }
  .pct.full { color: #ffb25b; }
  .bar { height: 14px; border-radius: 7px; background: rgba(255, 255, 255, 0.1); overflow: hidden; }
  .bar i { display: block; height: 100%; border-radius: 7px; background: linear-gradient(90deg, var(--ac), var(--ac2)); transition: width 0.6s var(--ease); }
  .bar i.full { background: linear-gradient(90deg, #ffb25b, #ff7a6b); }
  .dl { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 4px 16px; font-size: 1.0625rem; color: var(--dim); }
  .muted { font-size: 1.125rem; color: var(--dim); padding: 6px 8px; }
  .foot { display: flex; padding: 16px 52px 24px; border-top: 1px solid rgba(255, 255, 255, 0.09); }
  .foot .back { display: inline-flex; align-items: center; gap: 10px; height: 44px; padding: 0 18px; color: var(--dim); font-size: 1rem; font-weight: 600; cursor: pointer; }
  .foot .back:hover:not(:focus) { color: var(--ink, #fff); }
  .foot .back:focus { color: #0a0c14; }
</style>
