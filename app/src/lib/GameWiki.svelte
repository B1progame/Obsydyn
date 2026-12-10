<script lang="ts">
  // A game's wiki read inside Obsydyn: its fan wiki (Fandom) or PCGamingWiki. Links inside the page
  // open the next page here; Back goes to the page before. Search finds any page of that wiki.
  import Icon from './Icon.svelte'
  import Keys from './Keys.svelte'
  import { wiki, fanWiki, PCGW, cleanWiki } from './wikidata.svelte'
  import { api, type WikiPage } from './api'
  import { app, closeOv, toast } from './state.svelte'
  import { backHandlers, focusFirst } from './nav'
  import { onMount } from 'svelte'

  let page = $state<WikiPage | null>(null)
  let html = $state('')
  let status = $state<'loading' | 'ok' | 'none' | 'error'>('loading')
  let trail = $state<string[]>([])
  let searching = $state(false)
  let q = $state('')
  let hits = $state<string[]>([])
  let reader = $state<HTMLElement | null>(null)

  async function load(title: string | null, push = true) {
    const g = wiki.game
    if (!g) return
    status = 'loading'; searching = false
    try {
      if (!wiki.site) wiki.site = wiki.kind === 'pc' ? PCGW : await fanWiki(g)
      if (!wiki.site) { status = 'none'; return }
      const p = await api.wikiPage(wiki.site.base, title, g.title)
      if (push && page) trail = [...trail, page.title]
      page = p; html = cleanWiki(p.html); status = 'ok'
      reader?.scrollTo({ top: 0 })
      setTimeout(() => focusFirst('.wk [data-default]'), 80)
    } catch (e) {
      status = 'error'
      if (app.offline) toast('Offline. The wiki needs the internet.')
    }
  }
  function switchTo(kind: 'fan' | 'pc') { if (wiki.kind === kind) return; wiki.kind = kind; wiki.site = null; page = null; trail = []; load(null, false) }
  function back() {
    if (searching) { searching = false; return }
    const prev = trail.at(-1)
    if (prev) { trail = trail.slice(0, -1); load(prev, false) } else closeOv('wiki')
  }
  function follow(e: MouseEvent) {
    const a = (e.target as HTMLElement).closest<HTMLElement>('[data-wiki]')
    if (a) { e.preventDefault(); load(a.dataset.wiki!) }
  }
  let timer: ReturnType<typeof setTimeout> | undefined
  $effect(() => {
    const term = q.trim()
    clearTimeout(timer)
    if (!searching || term.length < 2 || !wiki.site) { hits = []; return }
    timer = setTimeout(async () => { try { hits = await api.wikiSearch(wiki.site!.base, term) } catch { hits = [] } }, 300)
  })
  async function web() {
    if (!page) return
    try { await api.openUrl(page.url); toast('Opening in your browser') } catch { toast('This page cannot be opened') }
  }
  $effect(() => { backHandlers.wiki = back; return () => { delete backHandlers.wiki } })
  onMount(() => { load(null, false) })
</script>

<div class="wk" data-ov>
  <header>
    <div class="who">
      <span class="eyebrow">{wiki.game?.title}</span>
      <div class="h2">{wiki.site?.name ?? (wiki.kind === 'pc' ? 'PCGamingWiki' : 'Game wiki')}</div>
    </div>
    <div class="chips">
      <button class="chip plain" class:on={wiki.kind === 'fan'} data-f onclick={() => switchTo('fan')}>Fan wiki</button>
      <button class="chip plain" class:on={wiki.kind === 'pc'} data-f onclick={() => switchTo('pc')}>PC fixes and settings</button>
    </div>
    <div class="acts">
      <button class="btn" data-f onclick={() => { searching = !searching; q = ''; setTimeout(() => focusFirst('.wk .res [data-f]'), 60) }}><Icon name="search" size={22} />Search</button>
      {#if trail.length}<button class="btn" data-f onclick={back}><Icon name="left" size={22} />{trail.at(-1)}</button>{/if}
      {#if page}<button class="btn" data-f onclick={web}><Icon name="external" size={22} />Browser</button>{/if}
      <button class="btn" data-f onclick={() => closeOv('wiki')}>Close</button>
    </div>
  </header>

  {#if searching}
    <div class="search">
      <div class="field glass"><Icon name="search" size={26} /><span class:ph={!q}>{q || 'Search ' + (wiki.site?.name ?? 'the wiki')}</span><i class="caret"></i></div>
      <div class="res">
        {#each hits as h}<button class="hit plain" data-f onclick={() => load(h)}><Icon name="book" size={22} />{h}</button>{/each}
        {#if q.trim().length >= 2 && !hits.length}<div class="muted">No pages found.</div>{/if}
      </div>
      <Keys bind:value={q} onenter={() => hits[0] && load(hits[0])} max={40} />
    </div>
  {:else}
    <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
    <article class="read scroll" bind:this={reader} onclick={follow}>
      {#if status === 'loading'}<div class="lead">Opening the wiki…</div>
      {:else if status === 'none'}
        <div class="lead">No fan wiki was found for {wiki.game?.title}.</div>
        <button class="btn" data-f data-default onclick={() => switchTo('pc')}><Icon name="wrench" size={22} />PC fixes and settings</button>
      {:else if status === 'error'}
        <div class="lead">This page could not be opened. Check the internet connection.</div>
        <button class="btn" data-f data-default onclick={() => load(null, false)}>Try again</button>
      {:else if page}
        <h1 data-f data-default tabindex="-1">{page.title}</h1>
        <div class="body">{@html html}</div>
        <p class="src">From {wiki.site?.name}, written by its community (CC BY-SA).</p>
      {/if}
    </article>
  {/if}
</div>

<style>
  .wk { position: absolute; inset: 0; z-index: 64; background: rgba(5, 6, 10, 0.92); backdrop-filter: blur(30px); display: flex; flex-direction: column; gap: 26px; padding: 56px 96px 40px; animation: in 0.35s var(--ease); }
  @keyframes in { from { opacity: 0; } }
  header { display: flex; align-items: center; gap: 28px; flex-wrap: wrap; }
  .who { min-width: 360px; }
  .chips { display: flex; gap: 10px; }
  .chip { height: 50px; padding: 0 22px; border-radius: 25px; background: rgba(255, 255, 255, 0.07); border: 1px solid var(--line); color: var(--dim); font-weight: 650; font-size: 1.0625rem; }
  .chip.on { background: #fff; color: #0a0c14; }
  .chip:focus { box-shadow: 0 0 0 3px var(--ac); }
  .acts { display: flex; gap: 12px; margin-left: auto; }
  .read { flex: 1; overflow-y: auto; max-width: 1240px; padding: 0 24px 40px 4px; }
  h1 { font-size: 3rem; font-weight: 780; letter-spacing: -0.03em; margin: 0 0 22px; outline: none; }
  .body { font-size: 1.25rem; line-height: 1.6; color: var(--dim); }
  .body :global(p) { margin: 0 0 14px; }
  .body :global(h2) { font-size: 1.75rem; color: var(--ink); font-weight: 720; margin: 34px 0 12px; }
  .body :global(h3), .body :global(h4) { font-size: 1.375rem; color: var(--ink); font-weight: 700; margin: 24px 0 8px; }
  .body :global(ul), .body :global(ol) { margin: 0 0 14px; padding-left: 30px; }
  .body :global(b), .body :global(strong) { color: var(--ink); }
  .body :global(img) { max-width: 100%; max-height: 420px; border-radius: 18px; margin: 10px 0; display: block; }
  .body :global(a) { color: color-mix(in srgb, var(--ac) 70%, #fff); text-decoration: none; border-radius: 6px; cursor: pointer; }
  .body :global(a:focus) { outline: none; background: #fff; color: #0a0c14; box-shadow: 0 0 0 4px #fff; }
  .body :global(table) { border-collapse: collapse; margin: 14px 0; font-size: 1.05rem; }
  .body :global(td), .body :global(th) { border: 1px solid var(--line); padding: 8px 12px; vertical-align: top; text-align: left; }
  .body :global(th) { color: var(--ink); background: rgba(255, 255, 255, 0.05); }
  .body :global(.infobox) { float: right; width: 360px; margin: 0 0 20px 30px; padding: 18px; border-radius: 24px; background: rgba(255, 255, 255, 0.06); border: 1px solid var(--line); font-size: 1rem; }
  .body :global(.infobox h2) { font-size: 1.25rem; margin: 0 0 10px; }
  .body :global(figure) { margin: 10px 0; }
  .body :global(figcaption) { font-size: 0.95rem; color: var(--faint); }
  .src { color: var(--faint); font-size: 0.95rem; margin-top: 30px; clear: both; }
  .search { display: flex; flex-direction: column; gap: 18px; max-width: 1100px; }
  .field { height: 76px; border-radius: 38px; display: flex; align-items: center; gap: 16px; padding: 0 28px; font-size: 1.5rem; font-weight: 600; }
  .field .ph { color: var(--faint); }
  .caret { width: 3px; height: 34px; background: var(--ac); animation: bl 1s steps(2) infinite; }
  @keyframes bl { 50% { opacity: 0; } }
  .res { display: flex; flex-wrap: wrap; gap: 10px; min-height: 60px; }
  .hit { height: 56px; padding: 0 22px; border-radius: 28px; display: flex; gap: 12px; align-items: center; background: rgba(255, 255, 255, 0.07); border: 1px solid var(--line); font-size: 1.125rem; font-weight: 600; }
  .hit:focus { background: #fff; color: #0a0c14; }
</style>
