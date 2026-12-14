<script lang="ts">
  // The news page: the articles on the left, the open one on the right, read inside Obsydyn.
  import Icon from './Icon.svelte'
  import { news, blocks } from './newsdata.svelte'
  import { api } from './api'
  import { closeOv, toast, since } from './state.svelte'
  import { focusFirst } from './nav'

  const item = $derived(news.items[news.at])
  const body = $derived(item ? blocks(item.body) : [])
  let reader = $state<HTMLElement | null>(null)
  $effect(() => { news.at; reader?.scrollTo({ top: 0 }) })
  $effect(() => { setTimeout(() => focusFirst('[data-default]'), 80) })
  async function web() {
    if (!item?.url) return
    try { await api.openUrl(item.url); toast('Opening in your browser') } catch { toast('This link cannot be opened') }
  }
</script>

<div class="nw" data-ov>
  <aside class="list scroll">
    <div class="lg-cap">News</div>
    <div class="h2">{news.title}</div>
    {#each news.items as n, i}
      <button class="it lg-inset quiet" class:on={i === news.at} data-f data-default={i === news.at ? '' : undefined} onclick={() => (news.at = i)}>
        <b>{n.title}</b><small>{n.feed} · {since(n.date)}</small>
      </button>
    {:else}
      <div class="lead">No news right now.</div>
    {/each}
  </aside>
  <article class="read scroll" bind:this={reader}>
    {#if item}
      <div class="eyebrow">{item.feed}{item.author ? ' · ' + item.author : ''} · {since(item.date)}</div>
      <h1>{item.title}</h1>
      {#each body as b}
        {#if b.kind === 'img'}<img src={b.text} alt="" loading="lazy" onerror={e => ((e.currentTarget as HTMLElement).style.display = 'none')} />
        {:else if b.kind === 'h'}<h2>{b.text}</h2>
        {:else if b.kind === 'li'}<p class="li">{b.text}</p>
        {:else}<p>{b.text}</p>{/if}
      {/each}
      <div class="acts">
        {#if item.url}<button class="lg-pill" data-f onclick={web}><Icon name="external" size={22} />Open in the browser</button>{/if}
        <button class="lg-pill" data-f onclick={() => closeOv('news')}>Close</button>
      </div>
    {/if}
  </article>
</div>

<style>
  .nw { position: absolute; inset: 0; z-index: 64; background: rgba(5, 6, 10, 0.9); backdrop-filter: blur(30px); display: grid; grid-template-columns: 560px 1fr; gap: 40px; padding: 140px 96px 56px; animation: in 0.35s var(--ease); }
  @keyframes in { from { opacity: 0; } }
  .list { display: flex; flex-direction: column; gap: 10px; overflow-y: auto; padding: 6px; margin: -6px; }
  .list .h2 { margin-bottom: 12px; }
  .it { border-radius: 30px; padding: 18px 24px; display: flex; flex-direction: column; gap: 6px; }
  .it b { font-size: 1.1875rem; font-weight: 650; line-height: 1.3; }
  .it small { color: var(--lg-sub); font-size: 0.9375rem; }
  .it.on:not(:focus) { background: linear-gradient(180deg, rgba(255, 255, 255, 0.16), rgba(255, 255, 255, 0.06)); box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.3); }
  .read { overflow-y: auto; max-width: 1000px; padding-right: 20px; }
  h1 { font-size: 3rem; font-weight: 780; letter-spacing: -0.03em; line-height: 1.08; margin: 10px 0 26px; }
  h2 { font-size: 1.625rem; font-weight: 700; margin: 30px 0 10px; }
  p { font-size: 1.25rem; line-height: 1.6; color: var(--dim); margin: 0 0 14px; }
  p.li { padding-left: 26px; position: relative; } p.li::before { content: ''; position: absolute; left: 8px; top: 0.75em; width: 7px; height: 7px; border-radius: 50%; background: var(--ac); }
  img { display: block; max-width: 100%; border-radius: 22px; margin: 18px 0; }
  .acts { display: flex; gap: 14px; margin: 30px 0 20px; }
</style>
