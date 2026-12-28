<script lang="ts">
  // The game's pictures: its trailer and Steam's screenshots (else its own art and your screenshots), for any game (a game from another store
  // or one added by hand is matched to its Steam page by name). The list is kept on this PC, so the
  // page fills at once and refreshes in the background. A tap or A opens the full screen viewer:
  // left and right (or LB and RB) go through the pictures, B closes it.
  import Icon from './Icon.svelte'
  import Trailer from './Trailer.svelte'
  import { trailerFor } from './Backdrop.svelte'
  import Art from './Art.svelte'
  import { app } from './state.svelte'
  import { steamIdOf } from './steamid'
  import { tr, tf } from './lang.svelte'
  import { api, type StoreDetails } from './api'
  import { untrack } from 'svelte'
  import { cc, loadDetails } from './storedata.svelte'
  import { backHandlers, focusFirst, shoulderHook } from './nav'
  import type { Game } from './types'
  let { g }: { g: Game } = $props()

  type Item = { kind: 'trailer' | 'shot'; full: string; thumb: string }
  let appid = $state('')
  let d = $state<StoreDetails | null>(null)
  let trailer = $state<string | null>(null)
  let looked = $state(false)
  let at = $state(-1)
  let back = ''
  // without a Steam page: the game's own wide art and the pictures taken while playing it
  let own = $state<Item[]>([])

  // the Steam page of this game: its own id, or matched by name once and remembered (steamid.ts)
  $effect(() => {
    const id = g.id
    appid = ''; d = null; trailer = null; looked = false; at = -1; own = []
    // a store page that does not answer must not leave the spinner there for good
    const late = setTimeout(() => (looked = true), 12000)
    untrack(() => {
      ownPictures(id)
      ;(async () => {
        const a = app.offline && g.source !== 'steam' ? null : await steamIdOf(g)
        if (id !== g.id) return
        appid = a ?? ''
        if (!a) { looked = true; return }
        loadDetails(a, v => { if (id === g.id) { d = v; looked = true } })
        trailerFor(g).then(u => { if (id === g.id) trailer = u }).catch(() => {})
      })()
    })
    return () => clearTimeout(late)
  })
  async function ownPictures(id: string) {
    const list: Item[] = g.img?.hero ? [{ kind: 'shot', full: g.img.hero, thumb: g.img.hero }] : []
    own = [...list]
    try {
      for (const s of (await api.listScreenshots()).filter(s => s.title === g.title).slice(0, 12)) {
        const full = await api.screenshotImage(s.path)
        if (id !== g.id) return
        own = [...own, { kind: 'shot', full, thumb: s.thumb }]
      }
    } catch {}
  }

  const items = $derived.by<Item[]>(() => {
    if (!d || (!d.shots.length && !d.trailer && !trailer)) return own
    const thumbs = d.thumbs?.length === d.shots.length ? d.thumbs : d.shots
    const poster = d.movie_thumb ?? thumbs[0] ?? d.shots[0] ?? ''
    return [...(trailer || d.trailer ? [{ kind: 'trailer' as const, full: poster, thumb: poster }] : []), ...d.shots.map((f, i) => ({ kind: 'shot' as const, full: f, thumb: thumbs[i] }))]
  })
  const cur = $derived(at >= 0 ? items[at] : null)
  const tUrl = $derived(trailer ?? d?.trailer ?? null)

  function open(i: number) { back = `[data-gal="${i}"]`; at = i; setTimeout(() => focusFirst('.gv .go[data-default]'), 40) }
  function close() { const sel = back; at = -1; setTimeout(() => (document.querySelector(sel) as HTMLElement | null)?.focus(), 60) }
  function step(n: number) { if (items.length) at = (at + n + items.length) % items.length }
  // while the viewer is open: B closes it, LB and RB turn the pages, the picture next to it is loaded ahead
  $effect(() => {
    if (at < 0) return
    backHandlers._page = close
    shoulderHook.fn = n => { step(n); return true }
    return () => { delete backHandlers._page; shoulderHook.fn = undefined }
  })
  $effect(() => { if (at < 0) return; for (const k of [at + 1, at - 1]) { const it = items[(k + items.length) % items.length]; if (it && it.kind === 'shot') new Image().src = it.full } })
  function key(e: KeyboardEvent) {
    if (at < 0) return
    if (e.key === 'ArrowRight') { step(1); e.preventDefault(); e.stopPropagation() }
    else if (e.key === 'ArrowLeft') { step(-1); e.preventDefault(); e.stopPropagation() }
  }
  const hero = $derived(items[0])
  // the viewer covers the whole screen: inside the scrolling page it would sit under the top bar and its fade
  function onTop(node: HTMLElement) {
    document.querySelector('.stage')?.appendChild(node)
    return { destroy: () => node.remove() }
  }
</script>

<svelte:window onkeydown={key} />

<div class="gal">
  {#if !looked}
    <div class="ph lg-inset"><span class="spin"></span>{tr('Looking for pictures…')}</div>
  {:else if !items.length}
    <div class="empty lg-inset">
      <div class="art"><Art {g} pos="60% 40%" full /></div>
      <div class="msg">{app.offline ? tr('Offline: pictures and trailers need the internet once. They stay on this PC after that.') : tr('No trailer or pictures found for this game yet.')}</div>
    </div>
  {:else}
    <button class="hero lg-inset" data-f data-gal="0" type="button" onclick={() => open(0)} aria-label={hero.kind === 'trailer' ? tr('Play trailer') : tr('Open picture')}>
      <img src={hero.full} alt="" draggable="false" />
      {#if hero.kind === 'trailer'}<span class="pl"><Icon name="play" size={34} /></span>{/if}
      <span class="cnt">{tf('{0} pictures', items.filter(i => i.kind === 'shot').length)}{hero.kind === 'trailer' ? ' · ' + tr('Trailer') : ''}</span>
    </button>
    <div class="strip">
      {#each items as it, i (i + it.thumb)}
        {#if i > 0}
          <button class="th lg-inset" data-f data-gal={i} type="button" onclick={() => open(i)} aria-label={it.kind === 'trailer' ? tr('Trailer') : tf('Picture {0}', i)}>
            <img src={it.thumb} alt="" loading="lazy" draggable="false" />
            {#if it.kind === 'trailer'}<span class="pl s"><Icon name="play" size={22} /></span>{/if}
          </button>
        {/if}
      {/each}
    </div>
    <div class="from">{items === own ? tr('No store page with pictures was found: these are the game\'s own art and your screenshots.') : tr('Pictures and trailers come from the game\'s Steam page and are kept on this PC.')}</div>
  {/if}
</div>

{#if cur}
  <div class="gv" use:onTop role="dialog" aria-label={tr('Pictures')} aria-modal="true">
    <div class="stage">
      {#if cur.kind === 'trailer' && tUrl}
        {#key tUrl}<Trailer src={tUrl} poster={cur.full} delay={200} loop={false} sound />{/key}
      {:else}
        <img src={cur.full} alt="" draggable="false" />
      {/if}
    </div>
    <div class="bar lg">
      <button class="go lg-pill round" data-f type="button" onclick={() => step(-1)} aria-label={tr('Previous')}><Icon name="left" size={26} /></button>
      <span class="n">{at + 1} / {items.length}</span>
      <button class="go lg-pill round" data-f data-default type="button" onclick={() => step(1)} aria-label={tr('Next')}><Icon name="right" size={26} /></button>
      <button class="go lg-pill" data-f type="button" onclick={close}>{tr('Close')}</button>
    </div>
  </div>
{/if}

<style>
  .gal { display: flex; flex-direction: column; gap: 16px; padding: 4px 0 8px; }
  .ph { display: flex; align-items: center; gap: 14px; padding: 28px; border-radius: 26px; color: var(--dim); font-size: 1.125rem; line-height: 1.4; }
  .empty { position: relative; overflow: hidden; border-radius: 28px; aspect-ratio: 16 / 7; display: flex; align-items: flex-end; }
  .empty .art { position: absolute; inset: 0; opacity: 0.55; filter: saturate(0.85); }
  .empty .msg { position: relative; margin: 18px; padding: 10px 18px; border-radius: 20px; font-size: 1.0625rem; line-height: 1.4; color: var(--dim); background: rgba(16, 16, 20, 0.55); -webkit-backdrop-filter: blur(8px); backdrop-filter: blur(8px); }
  .hero { position: relative; display: block; width: 100%; aspect-ratio: 16 / 9; border-radius: 28px; overflow: hidden; padding: 0; cursor: pointer; }
  .hero img, .th img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
  .pl { position: absolute; left: 50%; top: 50%; width: 84px; height: 84px; margin: -42px 0 0 -42px; border-radius: 50%; display: grid; place-items: center; color: #fff; background: rgba(20, 20, 24, 0.5); border: 1px solid rgba(255, 255, 255, 0.2); -webkit-backdrop-filter: blur(10px); backdrop-filter: blur(10px); transition: transform 0.35s cubic-bezier(0.3, 1.3, 0.5, 1); }
  .pl.s { width: 48px; height: 48px; margin: -24px 0 0 -24px; }
  .hero:hover .pl, .hero:focus .pl { transform: scale(1.08); }
  .cnt { position: absolute; left: 18px; bottom: 16px; padding: 7px 16px; border-radius: 20px; font-size: 1rem; font-weight: 600; background: rgba(16, 16, 20, 0.55); -webkit-backdrop-filter: blur(8px); backdrop-filter: blur(8px); color: rgba(255, 255, 255, 0.92); }
  .strip { display: grid; grid-template-columns: repeat(auto-fill, minmax(190px, 1fr)); gap: 12px; }
  .th { position: relative; display: block; aspect-ratio: 16 / 9; border-radius: 20px; overflow: hidden; padding: 0; cursor: pointer; }
  .from { font-size: 0.9375rem; color: var(--faint); padding: 0 6px; }

  .gv { position: fixed; inset: 0; z-index: 90; background: rgba(4, 4, 6, 0.94); display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 22px; padding: 43.2px 76.8px 32.4px; animation: gv-in 0.4s cubic-bezier(0.2, 0.9, 0.3, 1); }
  .stage { position: relative; flex: 1; min-height: 0; width: 100%; max-width: 1766.4px; border-radius: 26px; overflow: hidden; }
  .stage img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: contain; }
  .bar { display: flex; align-items: center; gap: 16px; padding: 10px 14px; border-radius: 40px; }
  .go { height: 56px; min-width: 56px; padding: 0 24px; display: inline-flex; align-items: center; justify-content: center; }
  .go.round { padding: 0; width: 56px; }
  .n { min-width: 90px; text-align: center; font-size: 1.1875rem; font-weight: 600; font-variant-numeric: tabular-nums; }
  @keyframes gv-in { from { opacity: 0; transform: scale(0.985); } to { opacity: 1; transform: none; } }
  @media (prefers-reduced-motion: reduce) { .gv { animation: none; } .pl { transition: none; } }
</style>
