<script lang="ts">
  // The newest announcement of this game on its page, with the first sentence of it. Opens the news page.
  import { app, openOv, pv, setP, since } from './state.svelte'
  import { news, newsFor, forReader, teaser } from './newsdata.svelte'
  import type { NewsItem } from './api'
  import type { Game } from './types'
  import { tr, tf } from './lang.svelte'

  let { g }: { g: Game } = $props()
  let found = $state<NewsItem[]>([])
  $effect(() => {
    const game = g
    found = []
    if (app.offline) return
    let gone = false
    newsFor(game).then(v => { if (!gone) found = v })
    return () => { gone = true }
  })
  const view = $derived(forReader(found, pv('news_off', '[]'), pv('news_read', '[]')))
  const line = $derived(view.latest ? teaser(view.latest.body) : '')
  function read() { news.title = g.title; news.items = view.items; news.at = 0; openOv('news') }
</script>

{#if view.latest}
  <button class="gn lg-inset quiet" data-f onclick={read}>
    <span class="top">{#if view.unread}<i aria-label={tr('Unread')}></i>{/if}<b data-raw>{view.latest.title}</b><small data-raw>{view.latest.feed} · {since(view.latest.date)}</small></span>
    {#if line}<span class="line" data-raw>{line}</span>{/if}
  </button>
{:else if found.length}
  <!-- every source is hidden: without this there would be no way back to them -->
  <button class="lg-pill sm quiet" data-f onclick={() => setP('news_off', '[]')}>{tf('Show hidden sources ({0})', JSON.parse(pv('news_off', '[]')).length)}</button>
{/if}

<style>
  .gn { display: flex; flex-direction: column; gap: 4px; max-width: 760px; padding: 12px 20px; border-radius: 22px; text-align: left; color: var(--ink); }
  .top { display: flex; align-items: center; gap: 10px; min-width: 0; }
  .top b { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 650; }
  .top small { flex: none; color: var(--faint); }
  i { width: 9px; height: 9px; border-radius: 50%; background: var(--ac); flex: none; }
  .line { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 1rem; opacity: 0.75; }
</style>
