<script lang="ts">
  // Make space: big games not played for a long time. Obsydyn deletes nothing: the game's own launcher
  // removes it, and the saves can be backed up first.
  import Icon from './Icon.svelte'
  import { onDestroy, onMount } from 'svelte'
  import { app, closeOv, toast, pid, pv } from './state.svelte'
  import { backHandlers, focusFirst } from './nav'
  import { locale, tr, tf, raw } from './lang.svelte'
  import { api, type StorageOverview, type SaveInfo } from './api'
  import { extra } from './b28yapi'
  import { askParent } from './parent.svelte'
  import { isChild } from './pricewatch'
  import { gb } from './storage-calc'
  import { candidates, lastPlays, type Candidate } from './makespace'

  const AGES: [number, string][] = [[30, '1 month'], [90, '3 months'], [180, '6 months'], [365, '1 year']]
  let age = $state(1)
  let ov = $state<StorageOverview | null>(null)
  let last = $state<Map<string, number> | null>(null)
  let sel = $state<Candidate | null>(null)
  let saves = $state<SaveInfo | null | undefined>(undefined)
  let backed = $state(false)
  let asking = $state(false)

  const load = () => api.storageOverview().then(v => (ov = v)).catch(() => {})
  load()
  api.storageScan(false).catch(() => {})
  const timer = setInterval(() => { if (ov?.scanning || ov?.games.some(g => g.counting)) load() }, 1500)
  onDestroy(() => { clearInterval(timer); api.storageCancel().catch(() => {}) })
  onMount(async () => {
    setTimeout(() => focusFirst('[data-space] [data-default]'), 100)
    // every profile's play counts: a game someone else played last week is not an old one
    const lists = await Promise.all(app.profiles.map(p => api.playSessions(p.id!).catch(() => [])))
    last = lastPlays(...lists, await api.steamPlay().catch(() => []))
  })

  const games = $derived(app.games.filter(g => g.source !== 'app' && g.installed !== false))
  const sizes = $derived(new Map((ov?.games ?? []).map(g => [g.id, { bytes: g.counting ? null : g.bytes, partial: g.partial }])))
  const found = $derived(last ? candidates(games, sizes, last, Date.now() / 1000, AGES[age][0]) : null)
  const counting = $derived(!!ov && (ov.scanning || ov.games.some(g => g.counting)))

  const size = (c: Candidate) => c.bytes === null ? tr('Size unknown') : c.partial ? tf('At least {0}', gb(c.bytes)) : gb(c.bytes)
  const played = (c: Candidate) => c.last === null ? tr('Last played: unknown') : tf('Last played {0}', new Date(c.last * 1000).toLocaleDateString(locale(), { dateStyle: 'medium' }))

  function open(c: Candidate) {
    sel = c; asking = false; backed = false; saves = undefined
    api.savexInfo(c.id, pid() ?? 0).then(v => { if (sel?.id === c.id) saves = v }).catch(() => (saves = null))
    setTimeout(() => focusFirst('[data-space] [data-default]'), 60)
  }
  async function backup() {
    if (!sel || !saves?.folder) return
    try { await api.savexBackup(sel.id, pid() ?? 0, saves.folder); backed = true; toast('Saves backed up') } catch (e) { toast(tr(String(e)), 6000) }
  }
  async function remove() {
    if (!sel) return
    if (isChild(pv('child'), pv('age', 'all')) && (await askParent('Parent PIN')) === null) return
    try {
      const where = await extra.cleanupUninstall(sel.id)
      toast(where === 'steam' ? 'Steam asks you to confirm the uninstall' : where === 'windows' ? 'Remove it in the Windows list of apps' : 'Remove the game in the launcher that opened', 7000)
      back()
    } catch (e) { toast(tr(String(e)), 6000) }
  }
  function back() {
    if (asking) { asking = false; setTimeout(() => focusFirst('[data-space] [data-default]'), 60) }
    else if (sel) { sel = null; setTimeout(() => focusFirst('[data-space] [data-default]'), 60) }
    else closeOv('makespace')
  }
  $effect(() => { backHandlers.makespace = back; return () => { delete backHandlers.makespace } })
</script>

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
<div class="ms lg-scrim" onclick={e => { if (e.target === e.currentTarget) closeOv('makespace') }}>
  <div class="panel lg" data-ov data-space>
    <header>
      <div class="mark lg-orb"><Icon name="drive" size={38} /></div>
      <div class="head">
        <div class="lg-cap">{tr('Storage')}</div>
        <h2>{sel ? raw(sel.title) : tr('Make space')}</h2>
      </div>
      {#if !sel}<button class="btn sm" data-f onclick={() => (age = (age + 1) % AGES.length)}>{tf('Not played for {0}', tr(AGES[age][1]))}</button>{/if}
      <button class="btn sm" data-f onclick={back}>{sel ? tr('Back') : tr('Close')}</button>
    </header>

    {#if !sel}
      <div class="body scroll">
        {#if counting}<div class="note">{tr('Still counting the game folders.')}</div>{/if}
        {#if !found}
          <div class="note">{tr('Looking…')}</div>
        {:else if !found.old.length && !found.unknown.length}
          <div class="none">{tr('No big game has been unplayed for that long.')}</div>
        {:else}
          {#each [['Not played for a long time', found.old], ['Last played unknown', found.unknown]] as const as [title, list], s (title)}
            {#if list.length}
              <div class="lg-cap">{tr(title)}</div>
              {#each list as c, i (c.id)}
                <button class="g lg-inset" data-f data-default={i === 0 && (s === 0 || !found.old.length) ? '' : undefined} onclick={() => open(c)}>
                  <span class="t">{raw(c.title)}<small>{played(c)}</small></span><b>{size(c)}</b><Icon name="right" size={22} />
                </button>
              {/each}
            {/if}
          {/each}
        {/if}
      </div>
    {:else}
      <div class="body detail">
        <div class="facts"><b>{size(sel)}</b><span>{played(sel)}</span></div>
        <div class="box lg-inset">
          <div class="lg-cap">{tr('Your saves')}</div>
          <p>{tr('Uninstalling removes the game. Saves kept outside the game folder usually stay, saves inside it can be lost. Back them up first.')}</p>
          {#if saves === undefined}
            <p class="dim">{tr('Looking…')}</p>
          {:else if saves?.folder}
            <button class="btn sm" data-f data-default={asking ? undefined : ''} onclick={backup}><Icon name={backed ? 'check' : 'shield'} size={20} />{backed ? tr('Saves backed up') : tr('Back up the saves first')}</button>
          {:else}
            <p class="dim">{tr('Obsydyn does not know where this game saves, so it cannot back them up.')}</p>
          {/if}
        </div>
        {#if !asking}
          <button class="btn" data-f data-default={saves?.folder ? undefined : ''} onclick={() => { asking = true; setTimeout(() => focusFirst('[data-confirm]'), 60) }}><Icon name="external" size={22} />{tr('Uninstall in its launcher')}</button>
        {:else}
          <div class="box lg-inset confirm">
            <p>{tf('Open the uninstall of {0}? Obsydyn deletes nothing itself, the launcher does.', raw(sel.title))}</p>
            <div class="row">
              <button class="btn sm" data-f data-confirm onclick={back}>{tr('Cancel')}</button>
              <button class="btn sm danger" data-f onclick={remove}>{tr('Open the uninstall')}</button>
            </div>
          </div>
        {/if}
      </div>
    {/if}
  </div>
</div>

<style>
  .ms { z-index: 64; }
  .panel { width: 1100px; height: 880px; display: flex; flex-direction: column; overflow: hidden; }
  header { display: flex; align-items: center; gap: 24px; padding: 30px 48px 20px; border-bottom: 1px solid rgba(255, 255, 255, 0.07); }
  .mark { --s: 80px; border-radius: 26px; }
  .head { flex: 1; min-width: 0; }
  h2 { font-size: 2rem; font-weight: 750; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .body { flex: 1; min-height: 0; padding: 24px 48px 32px; display: flex; flex-direction: column; gap: 12px; }
  .note { color: var(--dim); }
  .none { margin: auto; color: var(--dim); font-size: 1.25rem; }
  .g { display: flex; align-items: center; gap: 20px; padding: 14px 26px; border-radius: 30px; text-align: left; flex: none; }
  .g:focus { background: rgba(255, 255, 255, 0.16); color: #fff; box-shadow: 0 0 0 4px #fff; }
  .t { flex: 1; min-width: 0; display: flex; flex-direction: column; font-weight: 650; font-size: 1.25rem; } .t small { color: var(--dim); font-weight: 500; font-size: 1rem; }
  .detail { align-items: flex-start; gap: 18px; }
  .facts { display: flex; align-items: baseline; gap: 22px; } .facts b { font-size: 2.2rem; } .facts span { color: var(--dim); }
  .box { align-self: stretch; padding: 22px 28px; border-radius: 30px; display: flex; flex-direction: column; align-items: flex-start; gap: 12px; line-height: 1.5; }
  .dim { color: var(--dim); }
  .row { display: flex; gap: 14px; }
</style>
