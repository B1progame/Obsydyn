<script lang="ts">
  import TextCaret from './TextCaret.svelte'
  // A game's wiki read inside Obsydyn: its fan wiki (Fandom) or PCGamingWiki. Links inside the page
  // open the next page here; Back goes to the page before. Search finds any page of that wiki.
  import Icon from './Icon.svelte'
  import Keys from './Keys.svelte'
  import { wiki, fanWiki, PCGW, cleanWiki, rememberPage } from './wikidata.svelte'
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
      if (title) rememberPage(g, p.title)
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
  onMount(() => {
    const q0 = wiki.query, s0 = wiki.start
    wiki.query = ''; wiki.start = ''
    if (s0) { load(s0, false); return }
    load(null, false).then(() => { if (q0 && status === 'ok') { searching = true; q = q0; setTimeout(() => focusFirst('.wk .res [data-f]'), 400) } })
  })
</script>

<div class="wk" data-ov>
  <header>
    <div class="who">
      <span class="lg-cap">{wiki.game?.title}</span>
      <div class="h2">{wiki.site?.name ?? (wiki.kind === 'pc' ? 'PCGamingWiki' : 'Game wiki')}</div>
    </div>
    <div class="chips">
      <button class="seg lg-pill sm quiet" class:on={wiki.kind === 'fan'} data-f onclick={() => switchTo('fan')}>Fan wiki</button>
      <button class="seg lg-pill sm quiet" class:on={wiki.kind === 'pc'} data-f onclick={() => switchTo('pc')}>PC fixes and settings</button>
    </div>
    <div class="acts">
      <button class="lg-pill" data-f onclick={() => { searching = !searching; q = ''; setTimeout(() => focusFirst('.wk .res [data-f]'), 60) }}><Icon name="search" size={22} />Search</button>
      {#if trail.length}<button class="lg-pill" data-f onclick={back}><Icon name="left" size={22} />{trail.at(-1)}</button>{/if}
      {#if page}<button class="lg-pill" data-f onclick={web}><Icon name="external" size={22} />Browser</button>{/if}
      <button class="lg-pill" data-f onclick={() => closeOv('wiki')}>Close</button>
    </div>
  </header>

  {#if searching}
    <div class="search">
      <div class="field lg-field"><Icon name="search" size={26} /><TextCaret value={q} placeholder={'Search ' + (wiki.site?.name ?? 'the wiki')} /></div>
      <div class="res">
        {#each hits as h}<button class="hit lg-pill sm" data-f onclick={() => load(h)}><Icon name="book" size={22} />{h}</button>{/each}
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
        <button class="lg-pill" data-f data-default onclick={() => switchTo('pc')}><Icon name="wrench" size={22} />PC fixes and settings</button>
      {:else if status === 'error'}
        <div class="lead">This page could not be opened. Check the internet connection.</div>
        <button class="lg-pill" data-f data-default onclick={() => load(null, false)}>Try again</button>
      {:else if page}
        <h1 data-f data-default tabindex="-1">{page.title}</h1>
        <div class="body">{@html html}</div>
        <p class="src">From {wiki.site?.name}, written by its community (CC BY-SA).</p>
      {/if}
    </article>
  {/if}
</div>

<style>
  .wk { position: absolute; inset: 0; z-index: 64; background: var(--lg-sheet-bg); backdrop-filter: var(--lg-sheet-blur); display: flex; flex-direction: column; gap: 26px; padding: 56px 96px 40px; animation: in 0.35s var(--ease); }
  @keyframes in { from { opacity: 0; } }
  header { display: flex; align-items: center; gap: 28px; flex-wrap: wrap; }
  .who { min-width: 360px; }
  .chips { display: flex; gap: 10px; }
  .seg.on:not(:focus) { color: var(--ink); background: linear-gradient(180deg, rgba(255, 255, 255, 0.26), rgba(255, 255, 255, 0.1)); box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.5), inset 0 -1px 0 rgba(0, 0, 0, 0.22); }
  .seg.on::before { opacity: 1; }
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
  .body :global(.infobox) { float: right; width: 360px; margin: 0 0 20px 30px; padding: 18px; border-radius: 30px; background: linear-gradient(180deg, rgba(255, 255, 255, 0.095), rgba(255, 255, 255, 0.03)); box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.2), inset 0 -1px 0 rgba(0, 0, 0, 0.22); font-size: 1rem; }
  .body :global(.infobox h2) { font-size: 1.25rem; margin: 0 0 10px; }
  .body :global(figure) { margin: 10px 0; }
  .body :global(figcaption) { font-size: 0.95rem; color: var(--faint); }
  .src { color: var(--faint); font-size: 0.95rem; margin-top: 30px; clear: both; }
  .search { display: flex; flex-direction: column; gap: 18px; max-width: 1100px; }
  .field { height: 76px; min-height: 0; border-radius: 38px; gap: 16px; padding: 0 28px; font-size: 1.5rem; font-weight: 600; word-break: normal; }
  .res { display: flex; flex-wrap: wrap; gap: 10px; min-height: 60px; }
  .hit { gap: 12px; font-weight: 600; }
</style>
