<script lang="ts">
  // The news page: the articles on the left, the open one on the right, read inside Obsydyn.
  import Icon from './Icon.svelte'
  import { news, blocks } from './newsdata.svelte'
  import { api } from './api'
  import { closeOv, toast, since, pv, setP } from './state.svelte'
  import { tr, tf, raw } from './lang.svelte'
  import { focusFirst } from './nav'

  const list = (key: string): string[] => { try { return JSON.parse(pv(key, '[]')) } catch { return [] } }
  const off = $derived(new Set(list('news_off')))
  const read = $derived(new Set(list('news_read')))
  const items = $derived(news.items.filter(n => !off.has(n.feed)))
  const item = $derived(items[news.at])
  const key = (n: { url: string; title: string }) => n.url || n.title
  // what is on screen counts as read (the newest 200 are remembered)
  $effect(() => { if (item && !read.has(key(item))) setP('news_read', JSON.stringify([...read, key(item)].slice(-200))) })
  function hide(feed: string) { news.at = 0; setP('news_off', JSON.stringify([...off, feed])) }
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
    {#each items as n, i}
      <button class="it lg-inset quiet" class:on={i === news.at} data-f data-default={i === news.at ? '' : undefined} onclick={() => (news.at = i)}>
        <b>{#if !read.has(key(n))}<i class="new" aria-label={tr('Unread')}></i>{/if}{n.title}</b><small>{n.feed} · {since(n.date)}</small>
      </button>
    {:else}
      <div class="none lg-inset quiet"><span class="ni"><Icon name="globe" size={44} sw={1.3} /></span><div class="lead">No news right now.</div>
      <button class="lg-pill pri" data-f data-default onclick={() => closeOv('news')}>Close</button></div>
    {/each}
    {#if off.size}<button class="lg-pill sm quiet" data-f onclick={() => setP('news_off', '[]')}>{tf('Show hidden sources ({0})', off.size)}</button>{/if}
  </aside>
  <article class="read scroll" bind:this={reader}>
    {#if item}
      <div class="col">
      <div class="eyebrow">{item.feed}{item.author ? ' · ' + item.author : ''} · {since(item.date)}</div>
      <h1>{item.title}</h1>
      {#each body as b}
        {#if b.kind === 'img'}<img src={b.text} alt="" loading="lazy" onerror={e => ((e.currentTarget as HTMLElement).style.display = 'none')} />
        {:else if b.kind === 'h'}<h2>{b.text}</h2>
        {:else if b.kind === 'h2'}<h3>{b.text}</h3>
        {:else if b.kind === 'li'}<p class="li">{b.text}</p>
        {:else}<p>{b.text}</p>{/if}
      {/each}
      <div class="acts">
        {#if item.url}<button class="lg-pill pri" data-f data-default onclick={web}><Icon name="external" size={22} />Open in the browser</button>{/if}
        {#if item.feed}<button class="lg-pill quiet" data-f onclick={() => hide(item.feed)}>{tf('Hide {0}', raw(item.feed))}</button>{/if}
        <button class="lg-pill quiet" data-f onclick={() => closeOv('news')}>Close</button>
      </div>
      </div>
    {/if}
  </article>
</div>

<style>
  .new { display: inline-block; width: 9px; height: 9px; border-radius: 50%; background: var(--ac); margin-right: 8px; }
  .none { border-radius: 34px; padding: 40px 28px; display: flex; flex-direction: column; align-items: center; gap: 18px; text-align: center; }
  .ni { width: 92px; height: 92px; border-radius: 50%; display: grid; place-items: center; background: rgba(255, 255, 255, 0.07); box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.25); }
  /* nothing to read: the card sits in the middle of the screen, not in the list column */
  .nw:has(.none) .list { grid-column: 1 / -1; width: 560px; justify-self: center; justify-content: center; }
  .nw:has(.none) .read { display: none; }
  .eyebrow { letter-spacing: 0.14em; }
  .acts { padding-top: 26px; border-top: 1px solid rgba(255, 255, 255, 0.1); }
  .nw { position: absolute; inset: 0; z-index: 64; background: var(--lg-sheet-bg); backdrop-filter: var(--lg-sheet-blur); display: grid; grid-template-columns: minmax(340px, 520px) minmax(0, 1fr); gap: 40px; padding: 140px 96px 56px; animation: in 0.35s var(--ease); }
  @keyframes in { from { opacity: 0; } }
  .list { display: flex; flex-direction: column; gap: 10px; overflow-y: auto; padding: 6px 6px 28px; margin: -6px; min-width: 0; }
  .list .h2 { margin-bottom: 12px; }
  .it { border-radius: 30px; padding: 18px 24px; display: flex; flex-direction: column; gap: 6px; }
  .it b { font-size: 1.1875rem; font-weight: 650; line-height: 1.3; overflow-wrap: anywhere; }
  .it small { color: var(--lg-sub); font-size: 0.9375rem; }
  .it.on:not(:focus) { background: linear-gradient(180deg, rgba(255, 255, 255, 0.16), rgba(255, 255, 255, 0.06)); box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.3); }
  /* the reading column: a comfortable line length, wrapped, centred in the space next to the list */
  .read { overflow-y: auto; min-width: 0; padding: 0 20px 40px; }
  .col { width: min(100%, 52rem); margin: 0 auto; min-width: 0; overflow-wrap: anywhere; hyphens: auto; }
  h1 { font-size: 3rem; font-weight: 780; letter-spacing: -0.03em; line-height: 1.08; margin: 10px 0 26px; text-wrap: balance; }
  h2 { font-size: 1.625rem; font-weight: 700; margin: 34px 0 10px; line-height: 1.25; }
  h3 { font-size: 1.3125rem; font-weight: 680; margin: 24px 0 8px; line-height: 1.3; color: var(--ink, #fff); }
  p { font-size: 1.25rem; line-height: 1.6; color: var(--dim); margin: 0 0 14px; max-width: 100%; }
  p.li { padding-left: 30px; position: relative; margin-bottom: 8px; } p.li::before { content: ''; position: absolute; left: 10px; top: 0.72em; width: 7px; height: 7px; border-radius: 50%; background: var(--ac); }
  img { display: block; max-width: 100%; height: auto; max-height: 520px; object-fit: contain; border-radius: 22px; margin: 18px auto; }
  .acts { display: flex; flex-wrap: wrap; gap: 14px; margin: 30px 0 20px; }
</style>
