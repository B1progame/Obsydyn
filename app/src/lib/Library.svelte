<script lang="ts">
  let { embedded = false, full = false }: { embedded?: boolean; full?: boolean } = $props()
  import Art from './Art.svelte'
  import Icon from './Icon.svelte'
  import { collections, isCouch } from './playing.svelte'
  import { gs } from './state.svelte'
  import { app, playSecs, lastPlayedText, pv, setP, srcLabel, openGame, showGame, isFav, toggleFav, favs } from './state.svelte'
  import { setTab } from './nav'
  import { t } from './i18n'
  import type { Game } from './types'
  import { jobFor } from './dl.svelte'
  const jobOf = (g: Game) => (g.native_id && (g.source === 'steam' || g.source === 'epic' || g.source === 'gog') ? jobFor(g.source, g.native_id) : undefined)
  const canInstall = (g: Game) => !g.installed && !!g.native_id && (g.source === 'steam' || g.source === 'epic' || g.source === 'gog')

  const FILTERS: [string, string][] = [['all', 'All'], ['fav', 'Favorites'], ['steam', 'Steam'], ['store', 'Epic and GOG'], ['mc', 'Minecraft'], ['recomp', 'Ports'], ['emu', 'Emulators'], ['coop', 'Play together']]
  let filter = $state(gs('party', 'false') === 'true' ? 'coop' : 'all')
  const cols = $derived(collections())
  let sort = $state('recent')
  const SORTS: Record<string, string> = { recent: 'Recently played', az: 'Name', time: 'Play time' }

  const match = (g: Game) => ({
    all: true, fav: isFav(g.id), steam: g.source === 'steam', store: g.source === 'epic' || g.source === 'gog', mc: g.source.startsWith('minecraft'),
    recomp: g.source === 'recomp', emu: g.source === 'emulator', coop: isCouch(g),
  }[filter] ?? (filter.startsWith('c:') ? (cols[filter.slice(2)] ?? []).includes(g.id) : true))

  const list = $derived.by(() => {
    const l = app.games.filter(g => g.installed !== undefined && match(g))
    const rank = (g: Game) => { const i = app.recent.indexOf(g.id); return i < 0 ? 999 : i }
    return [...l].sort(sort === 'az' ? (a, b) => a.title.localeCompare(b.title) : sort === 'time' ? (a, b) => playSecs(b) - playSecs(a) : (a, b) => rank(a) - rank(b))
  })
  const shelves = $derived(filter === 'all' && sort === 'recent' ? [
    { name: 'Favorites', items: favs().map(id => app.games.find(g => g.id === id)).filter((g): g is Game => !!g).slice(0, 12) },
    { name: 'Recently played', items: list.filter(g => app.recent.includes(g.id)).slice(0, 8) },
    ...Object.entries(cols).map(([name, ids]) => ({ name, items: ids.map(id => app.games.find(g => g.id === id)).filter((g): g is Game => !!g).slice(0, 12) })),
    { name: 'Play together', items: app.games.filter(isCouch).slice(0, 8) },
    { name: 'Not played yet', items: app.games.filter(g => playSecs(g) === 0).slice(0, 8) },
  ].filter(s => s.items.length) : [])
</script>

<section class="lib scroll" class:emb={embedded} class:full>
  <div class="bar">
    {#each [...FILTERS, ...Object.keys(cols).map(c => ['c:' + c, c])] as f}<button class="chip plain" class:on={filter === f[0]} data-f data-up={embedded ? '.tile.lib' : undefined} onclick={() => (filter = f[0])}>{f[1]}</button>{/each}
    {#if app.games.some(x => x.title === 'Modrinth App')}
    <button class="chip plain end" data-f data-up={embedded ? '.tile.lib' : undefined} onclick={() => openGame(app.games.find(x => x.title === 'Modrinth App')!)}>Modrinth</button>
    {/if}
    <button class="chip plain" data-f data-up={embedded ? '.tile.lib' : undefined} onclick={() => (sort = sort === 'recent' ? 'az' : sort === 'az' ? 'time' : 'recent')}>Sort: {SORTS[sort]}</button>
  </div>

  {#each shelves as s}
    <div class="shelf">
      <div class="h2">{s.name}</div>
      <div class="grid">{#each s.items.slice(0, 6) as g (g.id)}{@render cover(g)}{/each}</div>
    </div>
  {/each}

  <div class="shelf">
    {#if shelves.length}<div class="h2">All games</div>{/if}
    {#if list.length}
      <div class="grid">{#each list as g (g.id)}{@render cover(g)}{/each}</div>
    {:else}
      <div class="empty muted">{filter === 'fav' ? 'No favorites yet. Press the heart next to Play on Home, or Y on a game here.' : 'No games here yet.'}</div>
    {/if}
  </div>
</section>

{#snippet cover(g: Game)}
  <button class="cover plain" class:gone={!g.installed} data-f onclick={() => showGame(g)} onoptions={() => toggleFav(g.id)}>
    <Art {g} pos="60% 50%" />
    <span class="cs"></span>
    {#if g.coop}<i class="badge"><Icon name="users" size={18} /></i>{/if}
    {#if isFav(g.id)}<i class="badge heart" class:two={g.coop}><Icon name="heart" size={17} /></i>{/if}
    {#if !g.installed}<i class="badge lock"><Icon name={canInstall(g) ? 'download' : 'lock'} size={18} /></i>{/if}
    {#if jobOf(g)}{@const j = jobOf(g)!}<span class="dlbar"><i style:width="{Math.max(3, Math.round((j.total > 0 ? j.got / j.total : j.pct) * 100))}%"></i></span>{/if}
    <span class="ct"><b>{g.title}</b><small>{srcLabel(g.source)}</small></span>
  </button>
{/snippet}

<style>
  .lib { position: absolute; left: 84px; right: 84px; top: 136px; bottom: 36px; padding: 12px 12px 60px; }
  .lib.emb { transition: top 0.5s var(--ease); }
  .lib.emb.full { top: 120px; }
  .lib.emb { top: 340px; bottom: 0; left: 96px; right: 96px; padding-top: 16px; }
  .bar { display: flex; gap: 12px; align-items: center; margin-bottom: 26px; flex-wrap: wrap; }
  .chip.end { margin-left: auto; }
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
  .badge { position: absolute; z-index: 2; top: 14px; right: 14px; width: 34px; height: 34px; border-radius: 50%; display: grid; place-items: center; background: rgba(0, 0, 0, 0.5); backdrop-filter: blur(10px); }
  .badge.heart { color: #ff8fa8; }
  .dlbar { position: absolute; z-index: 3; left: 0; right: 0; bottom: 0; height: 6px; background: rgba(255, 255, 255, 0.15); }
  .dlbar i { display: block; height: 100%; background: linear-gradient(90deg, #8b7bff, #4fb6ff); }
  .badge.heart.two { right: 56px; }
  .badge.heart :global(svg path) { fill: currentColor; }
  .empty { padding: 80px 0; text-align: center; font-size: 1.5rem; }
</style>
