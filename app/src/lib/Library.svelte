<script lang="ts">
  import HintText from './HintText.svelte'
  let { embedded = false, full = false }: { embedded?: boolean; full?: boolean } = $props()
  import Art from './Art.svelte'
  import Icon from './Icon.svelte'
  import { collections, isCouch, toggleIn, addCollection } from './playing.svelte'
  import { statusOf, setStatus, hidden, setHidden, rules, saveRules, inRule, PRESETS, type Rule } from './libmeta.svelte'
  import RuleEditor from './RuleEditor.svelte'
  import { openShelves, shelfKeys, lookOfShelf } from './shelves.svelte'
  import { nameOf } from './shelfcalc'
  import AskText from './AskText.svelte'
  import { tr, tf } from './lang.svelte'
  import { api } from './api'
  import { openOv, toast, rescan } from './state.svelte'
  import { gs } from './state.svelte'
  import { app, playSecs, lastPlayedText, pv, setP, srcLabel, openGame, showGame, isFav, toggleFav, favs } from './state.svelte'
  import { setTab, shoulderHook, focusEl } from './nav'
  import { t } from './i18n'
  import { isHeroic } from './types'
  import type { Game } from './types'
  import { jobFor } from './dl.svelte'
  const jobOf = (g: Game) => (g.native_id && (g.source === 'steam' || g.source === 'epic' || g.source === 'gog') ? jobFor(g.source, g.native_id) : undefined)
  const canInstall = (g: Game) => !g.installed && !!g.native_id && (isHeroic(g) || g.source === 'steam' || g.source === 'epic' || g.source === 'gog')

  // button style: what covers each game's buttons (from the background check after every scan)
  const BS: [string, string][] = [['bs:ps', 'PlayStation'], ['bs:follow', 'Follows controller'], ['bs:helper', 'Helper only']]
  // the strip: the everyday filters, then two groups behind one chip each, so the line fits without cutting a chip
  const MAIN: [string, string][] = [['all', 'All'], ['fav', 'Favorites']]
  const SRC: [string, string][] = [['steam', 'Steam'], ['store', 'Epic and GOG'], ['mc', 'Minecraft'], ['recomp', 'Ports'], ['emu', 'Emulators']]
  const REST: [string, string][] = [['coop', 'Play together'], ['backlog', 'Backlog'], ['finished', 'Finished'], ['bs', 'Button style']]
  let srcOpen = $state(false)
  let moreOpen = $state(false)
  const pickFilter = (id: string) => { filter = id; srcOpen = false; moreOpen = false }
  // owned and not installed yet has its own filter, offered only when there is something in it
  const later = $derived(app.games.some(g => !g.installed))
  const rest = $derived<[string, string][]>(later ? [['later', 'Not installed'], ...REST] : REST)
  const inSrc = $derived(SRC.some(x => x[0] === filter))
  const inRest = $derived(rest.find(x => x[0] === filter || (x[0] === 'bs' && filter.startsWith('bs'))))
  let bsState = $state<Record<string, string>>({})
  const loadBs = () => api.buttonsOverview(false).then(rows => { bsState = Object.fromEntries(rows.map(r => [r.id, r.state])) }).catch(() => {})
  $effect(() => { if (!filter.startsWith('bs')) return; loadBs(); let off = () => {}; api.onButtonsChecked(loadBs).then(f => { off = f }); return () => off() })
  const bsOf = (g: Game) => { const st = bsState[g.id]; return filter === 'bs:ps' ? st === 'set' || st === 'ps' : filter === 'bs:follow' ? st === 'steam' || st === 'likely' : filter === 'bs:helper' ? st === 'helper' || st === 'hint' : st !== undefined }
  let filter = $state(gs('party', 'false') === 'true' ? 'coop' : 'all')
  const cols = $derived(collections())
  const rl = $derived(rules())
  const favSet = $derived(new Set(favs()))
  const hid = $derived(hidden())
  const byRule = (r: Rule) => app.games.filter(g => g.installed !== undefined && !hid.has(g.id) && inRule(g, r, favSet))
  // LB and RB step through the filters while focus is on the filter strip
  $effect(() => {
    shoulderHook.fn = d => {
      const a = document.activeElement as HTMLElement | null
      if (!a?.closest('.fstrip')) return false
      const ids = [...[...MAIN, ...rest].map(x => x[0]), ...shelfKeys()]
      const at = ids.indexOf(filter)
      const n = Math.max(0, Math.min(ids.length - 1, (at < 0 ? 0 : at) + d))
      pickFilter(ids[n])
      setTimeout(() => focusEl(document.querySelector<HTMLElement>('.fstrip .chip.on')), 30)
      return true
    }
    return () => { shoulderHook.fn = undefined }
  })
  let editing = $state<null | { at: number; rule?: Rule }>(null)
  // selecting many games: hide, mark, add to a collection or remove
  let selecting = $state(false)
  let picked = $state<string[]>([])
  let askCol = $state(false)
  const toggle = (id: string) => (picked = picked.includes(id) ? picked.filter(x => x !== id) : [...picked, id])
  const endSelect = () => { selecting = false; picked = [] }
  async function bulk(kind: 'hide' | 'show' | 'backlog' | 'finished' | 'remove') {
    const ids = picked
    if (!ids.length) return
    if (kind === 'hide' || kind === 'show') await setHidden(ids, kind === 'hide')
    else if (kind === 'remove') {
      // games added by hand leave the library; every other game is hidden, since a rescan would find it again
      const mine = ids.filter(id => id.startsWith('native:custom:'))
      for (const id of mine) await api.removeGame(id).catch(() => {})
      await setHidden(ids.filter(id => !mine.includes(id)), true)
      if (mine.length) await rescan()
    } else for (const id of ids) await setStatus(id, kind)
    toast(tf('{0} games changed', ids.length))
    endSelect()
  }
  async function intoCollection(name: string) { for (const id of picked) if (!(cols[name] ?? []).includes(id)) await toggleIn(name, id); await addCollection(name); toast(tr('Added to') + ' ' + name); endSelect() }
  let sort = $state('recent')
  // a library of thousands is drawn in steps: more follows as the end comes near, by scroll or by focus
  const STEP = 48
  let shown = $state(STEP)
  $effect(() => { filter; sort; shown = STEP })
  function nearEnd(end: HTMLElement) {
    const check = () => { if (shown < list.length && end.getBoundingClientRect().top < innerHeight * 2.5) shown += STEP }
    document.addEventListener('scroll', check, { capture: true, passive: true })
    document.addEventListener('focusin', check)
    return { destroy() { document.removeEventListener('scroll', check, true); document.removeEventListener('focusin', check) } }
  }
  const SORTS: Record<string, string> = { recent: 'Recently played', az: 'Name', time: 'Play time' }

  const match = (g: Game) => ({
    all: true, later: !g.installed, fav: isFav(g.id), steam: g.source === 'steam', store: g.source === 'epic' || g.source === 'gog', mc: g.source.startsWith('minecraft'),
    recomp: g.source === 'recomp', emu: g.source === 'emulator', coop: isCouch(g), backlog: statusOf(g.id) === 'backlog', finished: statusOf(g.id) === 'finished', hidden: hid.has(g.id), bs: bsOf(g), 'bs:ps': bsOf(g), 'bs:follow': bsOf(g), 'bs:helper': bsOf(g),
  }[filter] ?? (filter.startsWith('c:') ? (cols[filter.slice(2)] ?? []).includes(g.id) : filter.startsWith('r:') ? rl.some(r => r.name === filter.slice(2) && inRule(g, r, favSet)) : true))

  const list = $derived.by(() => {
    const l = app.games.filter(g => g.installed !== undefined && (filter === 'hidden' ? hid.has(g.id) : !hid.has(g.id)) && match(g))
    const rank = (g: Game) => { const i = app.recent.indexOf(g.id); return i < 0 ? 999 : i }
    return [...l].sort(sort === 'az' ? (a, b) => a.title.localeCompare(b.title) : sort === 'time' ? (a, b) => playSecs(b) - playSecs(a) : (a, b) => rank(a) - rank(b))
  })
  const shelves = $derived(filter === 'all' && sort === 'recent' ? [
    { name: 'Favorites', items: favs().map(id => app.games.find(g => g.id === id)).filter((g): g is Game => !!g).slice(0, 12) },
    { name: 'Recently played', items: list.filter(g => app.recent.includes(g.id)).slice(0, 8) },
    // own shelves in the person's order; app.games is already filtered by age
    ...shelfKeys().map(k => ({ name: nameOf(k), items: (k.startsWith('r:') ? byRule(rl.find(r => r.name === nameOf(k))!) : (cols[nameOf(k)] ?? []).map(id => app.games.find(g => g.id === id)).filter((g): g is Game => !!g && !hid.has(g.id))).slice(0, 12) })),
    { name: 'Play together', items: app.games.filter(isCouch).slice(0, 8) },
    { name: 'Not played yet', items: app.games.filter(g => g.installed && playSecs(g) === 0).slice(0, 8) },
  ].filter(s => s.items.length) : [])
</script>

<section class="lib scroll" class:emb={embedded} class:full>
  <div class="tbar">
    <div class="fstrip scroll-x" role="tablist" aria-label={tr('Filters')}>
      {#each MAIN as f}<button class="chip plain" role="tab" aria-selected={filter === f[0]} class:on={filter === f[0]} data-f data-up={embedded ? '.tile.lib' : undefined} onclick={() => pickFilter(f[0])}>{tr(f[1])}</button>{/each}
      <button class="chip plain src" class:on={inSrc} aria-expanded={srcOpen} data-f data-up={embedded ? '.tile.lib' : undefined} onclick={() => { srcOpen = !srcOpen; moreOpen = false }}>{inSrc ? tr(SRC.find(x => x[0] === filter)![1]) : tr('Source')}<Icon name="down" size={18} /></button>
      <button class="chip plain src" class:on={!!inRest} aria-expanded={moreOpen} data-f data-up={embedded ? '.tile.lib' : undefined} onclick={() => { moreOpen = !moreOpen; srcOpen = false }}>{tr(inRest ? inRest[1] : 'More')}<Icon name="down" size={18} /></button>
      {#each shelfKeys() as k (k)}<button class="chip plain" class:on={filter === k} data-f data-up={embedded ? '.tile.lib' : undefined} onclick={() => (filter = k)}><i class="sdot" style:background={lookOfShelf(k).color}></i>{nameOf(k)}</button>{/each}
      {#if hid.size}<button class="chip plain" class:on={filter === 'hidden'} data-f data-up={embedded ? '.tile.lib' : undefined} onclick={() => (filter = 'hidden')}>{tr('Hidden')}</button>{/if}
    </div>
    <div class="tools">
      {#if app.games.some(x => x.title === 'Modrinth App')}<button class="tb txt" data-f data-up={embedded ? '.tile.lib' : undefined} onclick={() => openGame(app.games.find(x => x.title === 'Modrinth App')!)}>Modrinth</button>{/if}
      {#if filter.startsWith('r:')}{@const i = rl.findIndex(r => r.name === filter.slice(2))}{#if i >= 0}<button class="tb" title={tr('Edit rule')} aria-label={tr('Edit rule')} data-f data-up={embedded ? '.tile.lib' : undefined} onclick={() => (editing = { at: i, rule: rl[i] })}><Icon name="wrench" size={24} /></button>{/if}{/if}
      <button class="tb txt" title={tf('Sort: {0}', tr(SORTS[sort]))} aria-label={tf('Sort: {0}', tr(SORTS[sort]))} data-f data-up={embedded ? '.tile.lib' : undefined} onclick={() => (sort = sort === 'recent' ? 'az' : sort === 'az' ? 'time' : 'recent')}><Icon name="sliders" size={24} /><span>{tr(SORTS[sort])}</span></button>
      <button class="tb" class:on={selecting} title={selecting ? tr('Stop selecting') : tr('Select')} aria-label={selecting ? tr('Stop selecting') : tr('Select')} aria-pressed={selecting} data-f data-up={embedded ? '.tile.lib' : undefined} onclick={() => (selecting ? endSelect() : (selecting = true))}><Icon name="check" size={24} /></button>
      <button class="tb" title={tr('What do I play next?')} aria-label={tr('What do I play next?')} data-f data-up={embedded ? '.tile.lib' : undefined} onclick={() => openOv('playnext')}><Icon name="wand" size={24} /></button>
      <button class="tb" title={tr('Add a game')} aria-label={tr('Add a game')} data-f data-up={embedded ? '.tile.lib' : undefined} onclick={() => openOv('addgame')}><Icon name="plus" size={24} /></button>
      <button class="tb" title={tr('Shelves')} aria-label={tr('Shelves')} data-f data-up={embedded ? '.tile.lib' : undefined} onclick={() => openShelves()}><Icon name="box" size={24} /></button>
      <button class="tb" title={tr('New rule collection')} aria-label={tr('New rule collection')} data-f data-up={embedded ? '.tile.lib' : undefined} onclick={() => (editing = { at: -1 })}><Icon name="library" size={24} /></button>
    </div>
  </div>
  {#if srcOpen || moreOpen || filter.startsWith('bs')}
    <div class="subrow">
      {#if srcOpen}{#each SRC as f}<button class="chip plain soft" class:on={filter === f[0]} data-f data-up={embedded ? '.tile.lib' : undefined} onclick={() => pickFilter(f[0])}>{tr(f[1])}</button>{/each}{/if}
      {#if moreOpen}{#each rest as f}<button class="chip plain soft" class:on={filter === f[0]} data-f data-up={embedded ? '.tile.lib' : undefined} onclick={() => pickFilter(f[0])}>{tr(f[1])}</button>{/each}{/if}
      {#if filter.startsWith('bs') && !moreOpen && !srcOpen}{#each BS as f}<button class="chip plain soft" class:on={filter === f[0]} data-f data-up={embedded ? '.tile.lib' : undefined} onclick={() => (filter = f[0])}>{tr(f[1])}</button>{/each}{/if}
    </div>
  {/if}

  {#if selecting}
    <div class="bulk lg-inset">
      <b>{tf('{0} selected', picked.length)}</b>
      <button class="chip plain" data-f onclick={() => (picked = list.map(g => g.id))}>{tr('Select all shown')}</button>
      <button class="chip plain" data-f onclick={() => (picked = [])}>{tr('Unselect all')}</button>
      <button class="chip plain" data-f onclick={() => bulk(filter === 'hidden' ? 'show' : 'hide')}>{tr(filter === 'hidden' ? 'Show again' : 'Hide')}</button>
      <button class="chip plain" data-f onclick={() => { if (!picked.length) return; if (shelfKeys().some(k => k.startsWith('c:'))) { openShelves('', [...picked]); endSelect() } else askCol = true }}>{tr('Add to collection')}</button>
      <button class="chip plain" data-f onclick={() => bulk('backlog')}>{tr('Backlog')}</button>
      <button class="chip plain" data-f onclick={() => bulk('finished')}>{tr('Finished')}</button>
      <button class="chip plain" data-f onclick={() => bulk('remove')}>{tr('Remove from list')}</button>
    </div>
  {/if}
  {#each shelves as s}
    <div class="shelf">
      <div class="h2">{s.name}</div>
      <div class="grid">{#each s.items.slice(0, 6) as g (g.id)}{@render cover(g)}{/each}</div>
    </div>
  {/each}

  <div class="shelf">
    {#if shelves.length}<div class="h2">All games</div>{/if}
    {#if list.length}
      <div class="grid">{#each list.slice(0, shown) as g (g.id)}{@render cover(g)}{/each}</div>
      <div use:nearEnd></div>
    {:else}
      <div class="empty muted"><HintText text={filter === 'fav' ? 'No favorites yet. Press the heart next to Play on Home, or [y] on a game here.' : 'No games here yet.'} /></div>
    {/if}
  </div>
</section>

{#if editing}
  <RuleEditor initial={editing.rule} onclose={() => (editing = null)}
    onsave={r => { const l = [...rl]; if (editing!.at >= 0) l[editing!.at] = r; else l.push(r); saveRules(l); filter = 'r:' + r.name }}
    ondelete={editing.at >= 0 ? () => { saveRules(rl.filter((_, i) => i !== editing!.at)); filter = 'all' } : undefined} />
{/if}
{#if askCol}<AskText title={tr('Collection for these games')} desc={Object.keys(cols).join(', ')} placeholder={tr('For example Co-op')} onsave={v => v && intoCollection(v)} onclose={() => (askCol = false)} />{/if}

{#snippet cover(g: Game)}
  <button class="cover plain" class:gone={!g.installed} class:picked={selecting && picked.includes(g.id)} data-f onclick={() => (selecting ? toggle(g.id) : showGame(g))} onoptions={() => toggleFav(g.id)}>
    <Art {g} soon pos="60% 50%" />
    <span class="cs"></span>
    {#if selecting}<i class="badge pick" class:on={picked.includes(g.id)}>{#if picked.includes(g.id)}<Icon name="check" size={18} />{/if}</i>{/if}
    {#if statusOf(g.id)}<i class="mark">{tr(statusOf(g.id) === 'backlog' ? 'Backlog' : 'Finished')}</i>{/if}
    {#if g.coop}<i class="badge"><Icon name="users" size={18} /></i>{/if}
    {#if isFav(g.id)}<i class="badge heart" class:two={g.coop}><Icon name="heart" size={17} /></i>{/if}
    {#if !g.installed}<i class="badge lock"><Icon name={canInstall(g) ? 'download' : 'lock'} size={18} /></i>{/if}
    {#if jobOf(g)}{@const j = jobOf(g)!}<span class="dlbar"><i style:width="{Math.max(3, Math.round((j.total > 0 ? j.got / j.total : j.pct) * 100))}%"></i></span>{/if}
    <span class="ct"><b>{g.title}</b><small>{srcLabel(g.source)}</small></span>
  </button>
{/snippet}

<style>
  /* wider than its content, so the glow of a focused cover at the edge is not cut by the scroll box */
  .lib { position: absolute; left: 36px; right: 36px; top: 112px; bottom: 36px; padding: 36px 60px 60px; }
  .lib.emb { transition: top 0.5s var(--ease); }
  .lib.emb.full { top: 96px; }
  .lib.emb { top: 316px; bottom: 0; left: 48px; right: 48px; padding-top: 40px; }
  /* one toolbar: the filters scroll on a single line, the actions stay put on the right */
  .tbar { display: flex; align-items: center; gap: 20px; margin-bottom: 34px; }
  .fstrip { flex: 1; min-width: 0; display: flex; align-items: center; gap: 10px; overflow-x: auto; scrollbar-width: none; padding: 40px 48px 80px 26px; margin: -40px -14px -80px -26px; pointer-events: none; white-space: nowrap; /* the room keeps shadows and the focus glow from being cut */
    mask-image: linear-gradient(90deg, transparent 0, #000 18px, #000 calc(100% - 40px), transparent 100%); -webkit-mask-image: linear-gradient(90deg, transparent 0, #000 18px, #000 calc(100% - 40px), transparent 100%); }
  .fstrip::-webkit-scrollbar { display: none; }
  .fstrip .chip { flex: none; pointer-events: auto; }
  .sdot { width: 10px; height: 10px; border-radius: 50%; flex: none; }
  .chip.on:not(:focus) { background: rgba(255, 255, 255, 0.92); color: #0a0c14; border-color: transparent; font-weight: 650; }
  .chip.src { gap: 8px; padding-right: 16px; }
  .tools { flex: none; display: flex; align-items: center; gap: 10px; padding-left: 20px; border-left: 1px solid rgba(255, 255, 255, 0.12); }
  .tb { display: inline-flex; align-items: center; justify-content: center; gap: 10px; min-width: 52px; height: 52px; padding: 0; border-radius: 26px; color: var(--ink); background: rgba(255, 255, 255, 0.07); border: 1px solid var(--line); font-size: 1.0625rem; font-weight: 600; cursor: pointer; transition: transform 0.25s var(--spring), background 0.2s; }
  .tb.txt { padding: 0 20px 0 16px; }
  .tb.on:not(:focus) { background: rgba(255, 255, 255, 0.92); color: #0a0c14; }
  .tb:focus { background: #fff; color: #0a0c14; transform: scale(1.06); outline: none; }
  .subrow { display: flex; flex-wrap: wrap; gap: 10px; margin: -2px 0 18px; padding: 10px 14px; border-radius: 30px; background: rgba(255, 255, 255, 0.04); width: fit-content; max-width: 100%; }
  .chip.soft { height: 42px; padding: 0 20px; font-size: 1.0625rem; }
  .shelf { margin-bottom: 38px; }
  .h2 { margin: 0 0 18px 6px; }
  /* shelves use the same six columns as All games, so every tile has one size and one left edge, and
     nothing is cut off at the right or under a clipping strip */
  .grid { display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: 24px; padding: 8px 6px; }
  .cover { position: relative; aspect-ratio: 3/4; border-radius: 26px; overflow: hidden; border: 1px solid var(--line); text-align: left; isolation: isolate; }
  .cover.gone { opacity: 0.5; filter: grayscale(0.7); }
  .cs { position: absolute; inset: 0; z-index: 1; border-radius: inherit; background: linear-gradient(0deg, rgba(4, 5, 9, 0.94) 0%, rgba(4, 5, 9, 0.72) 24%, rgba(4, 5, 9, 0.2) 46%, rgba(4, 5, 9, 0) 60%); }
  .ct { position: absolute; z-index: 2; left: 20px; right: 20px; bottom: 18px; font-size: 1.4375rem; font-weight: 700; line-height: 1.15; letter-spacing: -0.01em; display: flex; flex-direction: column; gap: 6px; text-shadow: 0 1px 12px rgba(0, 0, 0, 0.7); }
  .ct b { font: inherit; display: -webkit-box; -webkit-line-clamp: 2; line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
  .ct small { font-size: 0.9375rem; font-weight: 550; color: rgba(255, 255, 255, 0.72); }
  .cover:focus::after { z-index: 3; }
  .cover:focus { transform: scale(1.06); box-shadow: 0 0 0 4px #fff, 0 0 0 9px rgba(255, 255, 255, 0.14), 0 30px 70px rgba(0, 0, 0, 0.6), 0 0 80px color-mix(in srgb, var(--ac) 35%, transparent); }
  .badge { position: absolute; z-index: 2; top: 14px; right: 14px; width: 34px; height: 34px; border-radius: 50%; display: grid; place-items: center; background: var(--lg-chip-bg); }
  .badge.heart { color: #ff8fa8; }
  .dlbar { position: absolute; z-index: 3; left: 0; right: 0; bottom: 0; height: 6px; background: rgba(255, 255, 255, 0.15); }
  .dlbar i { display: block; height: 100%; background: linear-gradient(90deg, #8b7bff, #4fb6ff); }
  .badge.heart.two { right: 56px; }
  .badge.heart :global(svg path) { fill: currentColor; }
  .bulk { display: flex; flex-wrap: wrap; gap: 12px; align-items: center; padding: 14px 20px; margin-bottom: 24px; border-radius: 28px; }
  .bulk b { margin-right: 8px; }
  .cover.picked { box-shadow: 0 0 0 4px var(--ac); }
  .badge.pick { left: 14px; right: auto; border: 2px solid rgba(255, 255, 255, 0.7); }
  .badge.pick.on { background: var(--ac); border-color: #fff; }
  .mark { position: absolute; z-index: 2; top: 14px; left: 14px; padding: 4px 12px; border-radius: 99px; font-style: normal; font-size: 0.8125rem; font-weight: 700; background: var(--lg-chip-bg); }
  .empty { padding: 80px 0; text-align: center; font-size: 1.5rem; }
</style>
