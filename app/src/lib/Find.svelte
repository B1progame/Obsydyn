<script lang="ts">
  import PadBtn from './PadBtn.svelte'
  // Search: one field, and under it what matches, in groups (games, settings, stores, actions).
  // With nothing typed: the last searches and a few places to go. Everything is a focusable row,
  // so the D-pad, the arrow keys and the mouse all move through it the same way.
  import { fallback } from './imgfallback'
  import TextCaret from './TextCaret.svelte'
  import Art from './Art.svelte'
  import Icon from './Icon.svelte'
  import Keys from './Keys.svelte'
  import { app, closeOv, openOv, srcLabel, openGame, storeCc, openStoreItem } from './state.svelte'
  import { api, type StoreItem } from './api'
  import { CATS } from './settings-data'
  import { t } from './i18n'
  import { tr } from './lang.svelte'
  import { onMount } from 'svelte'

  const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  function score(q: string, s: string) {
    q = norm(q); s = norm(s)
    if (!q) return 0
    if (s.startsWith(q)) return 4
    if (s.split(/[^a-z0-9]+/).some(w => w.startsWith(q))) return 3
    if (s.includes(q)) return 2
    return 0
  }
  const q = $derived(app.findText.trim())

  // the last searches, kept on this PC (never sent anywhere)
  const KEY = 'obsydyn.find.recent'
  let recent = $state<string[]>([])
  onMount(() => { try { recent = JSON.parse(localStorage.getItem(KEY) || '[]').filter((x: unknown) => typeof x === 'string').slice(0, 6) } catch { recent = [] } })
  function remember() {
    if (q.length < 2) return
    recent = [q, ...recent.filter(r => r.toLowerCase() !== q.toLowerCase())].slice(0, 6)
    try { localStorage.setItem(KEY, JSON.stringify(recent)) } catch { /* private mode: not kept */ }
  }
  function forget() { recent = []; try { localStorage.removeItem(KEY) } catch { /* nothing to remove */ } }

  const games = $derived(q ? app.games.map(g => ({ g, s: Math.max(score(q, g.title), score(q, g.sub) - 0.5) })).filter(x => x.s > 0).sort((a, b) => b.s - a.s).slice(0, 6).map(x => x.g) : [...app.games].slice(0, 6))
  const sets = $derived(q ? CATS.map(c => ({ c, s: Math.max(score(q, t(c.key)) + 1, c.kw.split(' ').some(w => norm(w).startsWith(norm(q))) ? 3 : 0) })).filter(x => x.s > 1).sort((a, b) => b.s - a.s).slice(0, 4).map(x => x.c) : [])

  // places to go: shown as a short list when nothing is typed, and filtered by the typing otherwise
  type Act = { id: string; label: string; icon: string; go: () => void }
  const ACTS: Act[] = [
    { id: 'library', label: 'Library', icon: 'library', go: () => { app.tab = 'library' } },
    { id: 'media', label: 'Media', icon: 'media', go: () => { app.tab = 'media' } },
    { id: 'store', label: 'Store', icon: 'bag', go: () => { app.tab = 'store' } },
    { id: 'apps', label: 'All apps', icon: 'box', go: () => { app.tab = 'apps' } },
    { id: 'storefind', label: 'Search the stores', icon: 'search', go: () => openOv('storefind') },
    { id: 'downloads', label: 'Downloads', icon: 'download', go: () => openOv('downloads') },
    { id: 'trophies', label: 'Trophies', icon: 'trophy', go: () => openOv('trophies') },
    { id: 'scan', label: 'Find games', icon: 'folder', go: () => openOv('scan') },
    { id: 'addgame', label: 'Add a game', icon: 'plus', go: () => openOv('addgame') },
    { id: 'wrapped', label: 'Wrapped', icon: 'star', go: () => openOv('wrapped') },
  ]
  const acts = $derived(q ? ACTS.filter(a => score(q, tr(a.label)) >= 3).slice(0, 3) : ACTS.slice(0, 4))

  // games you do not have yet: the Steam store, asked once typing pauses
  let store = $state<StoreItem[]>([])
  let st: ReturnType<typeof setTimeout> | undefined
  $effect(() => {
    const text = q
    clearTimeout(st)
    if (text.length < 3 || app.offline) { store = []; return }
    st = setTimeout(() => api.storeSearch(text, storeCc()).then(r => { if (text === app.findText.trim()) store = r.filter(it => !app.games.some(g => g.source === 'steam' && 'steam:' + g.native_id === it.id)).slice(0, 4) }).catch(() => (store = [])), 450)
  })
  function openStore(it: StoreItem) { remember(); closeOv('find'); openStoreItem({ ...it, scene: 'space', pal: ['#07101a', '#1e3a5f', '#60a5fa', '#e0f2fe'], seed: 7 }) }
  function openFound(id: string) { remember(); closeOv('find'); openGame(app.games.find(g => g.id === id)); app.tab = 'home' }
  function openSet(id: string) { remember(); closeOv('find'); app.settingsCat = id; openOv('settings') }
  function runAct(a: Act) { closeOv('find'); a.go() }

  // Enter with nothing focused opens the first hit
  const first = $derived<(() => void) | null>(!q ? null : games[0] ? () => openFound(games[0].id) : sets[0] ? () => openSet(sets[0].id) : acts[0] ? () => runAct(acts[0]) : store[0] ? () => openStore(store[0]) : null)
  onMount(() => {
    const h = (e: KeyboardEvent) => { if (e.key !== 'Enter' || !first) return; const a = document.activeElement as HTMLElement | null; if (a?.closest('.find [data-f]')) return; e.preventDefault(); first() }
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  })

  // voice search: shown where this system can listen (Windows), started with the mic button or Y
  let canVoice = $state(false)
  onMount(() => { api.voiceInfo().then(v => (canVoice = v.supported)).catch(() => {}) })
  const speak = () => { if (canVoice) openOv('voice') }
  const nothing = $derived(!!q && !games.length && !sets.length && !store.length && !acts.length)
</script>

<div class="find" data-ov onoptions={speak}>
  <div class="col">
    <div class="field lg-field"><Icon name="search" size={30} /><TextCaret value={app.findText} placeholder={t('search')} />{#if canVoice}<button class="mic lg-pill sm" data-f aria-label={tr('Voice search')} onclick={speak}><Icon name="mic" size={28} /><span class="yk"><PadBtn k="y" size={18} /></span></button>{/if}</div>
    <div class="kb"><Keys y={!canVoice} bind:value={app.findText} onenter={() => { if (first) first(); else closeOv('find') }} max={30} /></div>

    <div class="res scroll">
      {#if !q && recent.length}
        <div class="head"><div class="eyebrow">Recent searches</div><button class="clr lg-pill quiet sm" data-f onclick={forget}>Clear</button></div>
        <div class="chips">{#each recent as r}<button class="chip lg-pill sm" data-f onclick={() => (app.findText = r)}><Icon name="clock" size={20} />{r}</button>{/each}</div>
      {/if}

      {#if games.length}
        <div class="eyebrow">{q ? 'Games' : 'Your games'}</div>
        <div class="grid">{#each games as g (g.id)}
          <button class="row lg-inset" data-f onclick={() => openFound(g.id)}>
            <span class="th"><Art {g} /></span>
            <span class="tt">{g.title}<small>{srcLabel(g.source)}</small></span>
          </button>
        {/each}</div>
      {/if}

      {#if sets.length}
        <div class="eyebrow">Settings</div>
        <div class="grid">{#each sets as c}
          <button class="row lg-inset" data-f onclick={() => openSet(c.id)}><span class="th ic lg-orb"><Icon name={c.icon} size={28} /></span><span class="tt">{t(c.key)}</span></button>
        {/each}</div>
      {/if}

      {#if store.length}
        <div class="eyebrow">In the store</div>
        <div class="grid">{#each store as it (it.id)}
          <button class="row lg-inset" data-f onclick={() => openStore(it)}><span class="th wide"><img class="sti" src={it.img} alt="" loading="lazy" use:fallback={it.small} /></span><span class="tt">{it.title}<small>{it.price}{it.tag ? ' · ' + it.tag : ''}</small></span></button>
        {/each}</div>
      {/if}

      {#if acts.length}
        <div class="eyebrow">{q ? 'Actions' : 'Go to'}</div>
        <div class="grid">{#each acts as a (a.id)}
          <button class="row act lg-inset" data-f onclick={() => runAct(a)}><span class="th ic lg-orb"><Icon name={a.icon} size={28} /></span><span class="tt">{tr(a.label)}</span></button>
        {/each}</div>
      {/if}

      {#if nothing}<div class="none">Nothing found for "{app.findText}".</div>{/if}
    </div>
  </div>
</div>

<style>
  .find { position: absolute; inset: 0; z-index: 65; background: var(--lg-sheet-bg); backdrop-filter: var(--lg-sheet-blur); display: flex; justify-content: center; padding: 120px 96px 0; animation: in 0.35s var(--ease); }
  @keyframes in { from { opacity: 0; } }
  .col { width: 100%; max-width: 1240px; display: flex; flex-direction: column; gap: 18px; min-height: 0; }
  .field { height: 84px; border-radius: 42px; gap: 18px; padding: 0 30px; font-size: 1.875rem; font-weight: 600; word-break: normal; flex: none; }
  .mic { flex: none; width: 56px; height: 56px; margin-right: -12px; padding: 0; }
  .yk { position: absolute; right: -6px; bottom: -4px; width: 24px; height: 24px; border-radius: 50%; display: grid; place-items: center; font-size: 0.8125rem; font-weight: 750; background: rgba(10, 12, 20, 0.85); color: #fff; border: 1px solid var(--line); }
  .kb { flex: none; display: flex; justify-content: center; }
  .res { flex: 1; min-height: 0; display: flex; flex-direction: column; gap: 10px; padding: 8px 14px 60px; margin: 0 -14px; }
  .eyebrow { margin-top: 16px; }
  .eyebrow:first-child { margin-top: 0; }
  .head { display: flex; align-items: center; justify-content: space-between; }
  .head .eyebrow { margin: 0; }
  .clr { height: 44px; padding: 0 20px; font-size: 1rem; }
  .chips { display: flex; flex-wrap: wrap; gap: 10px; }
  .chip { height: 52px; padding: 0 24px; font-size: 1.0625rem; max-width: 100%; }
  .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(440px, 1fr)); gap: 12px; }
  .row { display: flex; align-items: center; gap: 20px; padding: 10px 22px 10px 10px; border-radius: 28px; min-width: 0; text-align: left; }
  .th { position: relative; width: 72px; height: 72px; border-radius: 18px; overflow: hidden; flex: none; }
  .th.ic { border-radius: 50%; overflow: visible; }
  /* store pictures are wide headers: shown whole, not cut to a square */
  .th.wide { width: 150px; height: 70px; border-radius: 14px; }
  .row:focus .th.ic { color: #0a0c14; }
  .tt { display: flex; flex-direction: column; gap: 3px; font-size: 1.3125rem; font-weight: 650; min-width: 0; overflow-wrap: anywhere; }
  .tt small { font-size: 0.9375rem; font-weight: 550; color: var(--lg-sub); }
  .none { font-size: 1.375rem; padding: 40px 10px; color: var(--dim); }
  .sti { width: 100%; height: 100%; object-fit: cover; border-radius: inherit; }
</style>
