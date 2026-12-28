<script lang="ts">
  // Which game is this? The person types a name and picks the game; the name, the pictures and everything
  // that depends on the game follow. The game's id, play time and start settings stay.
  import Icon from './Icon.svelte'
  import AskText from './AskText.svelte'
  import { app, gs, closeOv, toast, identOf } from './state.svelte'
  import { api, type IdentHit } from './api'
  import { identChoose, identReset } from './identify.svelte'
  import { backHandlers, focusFirst } from './nav'
  import { onMount } from 'svelte'
  import { tr, tf } from './lang.svelte'

  const g = $derived(app.which!)
  const rec = $derived(identOf(g.id))
  let query = $state('')
  let hits = $state<IdentHit[]>([])
  let busy = $state(false)
  let asked = $state(false)
  let ask = $state(false)
  let bad = $state<Record<string, boolean>>({})
  const changed = $derived(!!rec && (rec.by === 'auto' || rec.by === 'user'))

  // doubtful finds of the automatic look come first
  const maybe = $derived<IdentHit[]>((rec?.by === 'maybe' ? rec.cands : []).map(c => ({ title: c.title, year: null, steam: c.steam, gog: c.gog, sgdb: null, thumb: c.steam ? `https://cdn.cloudflare.steamstatic.com/steam/apps/${c.steam}/library_600x900_2x.jpg` : '', from: 'list' })))

  async function search(q: string) {
    query = q.trim()
    if (query.length < 2) return
    busy = true; asked = true
    try { hits = await api.identSearch(query, gs('sgdb_key', ''), !app.offline) } catch { hits = []; toast('The search did not work') }
    busy = false
    setTimeout(() => focusFirst('.wg .grid [data-f]'), 80)
  }
  onMount(() => { if (maybe.length) { hits = maybe; asked = true } else search(g.title) })
  $effect(() => { backHandlers.which = () => (ask ? (ask = false) : closeOv('which')); return () => { delete backHandlers.which } })

  async function choose(h: IdentHit) {
    busy = true
    try { await identChoose(g, h); toast(tf('This is now {0}', h.title)); closeOv('which') }
    catch (e) { toast(String(e)) }
    busy = false
  }
  async function reset() {
    busy = true
    try { await identReset(g); toast('Back to the original name'); closeOv('which') } catch (e) { toast(String(e)) }
    busy = false
  }
  const from = (h: IdentHit) => h.from === 'list' ? '' : h.from
</script>

<div class="wg lg-scrim">
  <div class="panel lg" data-ov>
    <div class="top lg-rise" style:--i="0">
      <span class="lg-orb"><Icon name="search" size={30} sw={1.5} /></span>
      <div class="ttl">
        <div class="lg-cap cg">{g.title}</div>
        <div class="lg-title">Which game is this?</div>
      </div>
      <div class="acts">
        {#if changed}<button class="lg-pill sm" data-f onclick={reset}><Icon name="refresh" size={22} />Reset to the original name</button>{/if}
        <button class="lg-pill sm" data-f onclick={() => (ask = true)}><Icon name="search" size={22} />{query ? tr('Search again') : tr('Search')}</button>
        <button class="lg-pill sm pri" data-f data-default onclick={() => closeOv('which')}>Done</button>
      </div>
    </div>
    <div class="lg-sub lead">{#if rec?.by === 'maybe' && maybe.length}These games could fit. Pick the right one, or search by name.{:else}The name, the pictures and the store data follow the game you pick. Play time and start settings stay.{/if}</div>
    <div class="grid scroll">
      {#each hits as h (h.title + (h.steam ?? '') + (h.sgdb ?? ''))}
        <button class="pic lg-inset" data-f disabled={busy} onclick={() => choose(h)}>
          <span class="im">{#if h.thumb && !bad[h.thumb]}<img src={h.thumb} alt="" loading="lazy" referrerpolicy="no-referrer" onerror={() => (bad[h.thumb] = true)} />{:else}<span class="blank"><Icon name="image" size={36} sw={1.3} /></span>{/if}</span>
          <span class="nm">{h.title}</span>
          <span class="meta">{[h.year, from(h)].filter(Boolean).join(' · ')}</span>
        </button>
      {/each}
      {#if busy && !hits.length}<div class="msg lg-inset quiet">Looking for games…</div>
      {:else if asked && !hits.length}<div class="msg lg-inset quiet">{app.offline ? 'No game found. You are offline, so only the list on this PC was searched.' : 'No game found. Try the name another way.'}</div>{/if}
    </div>
  </div>
</div>
{#if ask}<AskText title="Which game is this?" desc="The name of the game" value={query || g.title} saveLabel="Search" onsave={search} onclose={() => (ask = false)} />{/if}

<style>
  .wg { z-index: 70; animation: in 0.3s var(--ease); }
  @keyframes in { from { opacity: 0; } }
  .panel { width: 1500px; max-width: calc(1920px - 64px); box-sizing: border-box; height: 900px; max-height: calc(1080px - 64px); padding: 36px 44px 34px; display: flex; flex-direction: column; gap: 20px; }
  .top { display: flex; align-items: center; gap: 22px; padding-bottom: 22px; border-bottom: 1px solid rgba(255, 255, 255, 0.1); }
  .top .lg-orb { --s: 64px; }
  .ttl { display: flex; flex-direction: column; gap: 6px; min-width: 0; max-width: 520px; }
  .cg { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .acts { display: flex; gap: 12px; margin-left: auto; }
  .lead { margin-top: -4px; }
  .grid { flex: 1; overflow-y: auto; display: grid; grid-template-columns: repeat(6, 1fr); gap: 18px; align-content: start; padding: 14px; margin: -14px; }
  .pic { padding: 10px 10px 16px; display: flex; flex-direction: column; gap: 8px; text-align: left; }
  .im { display: block; aspect-ratio: 2 / 3; border-radius: 18px; overflow: hidden; background: rgba(0, 0, 0, 0.25); }
  .im img { width: 100%; height: 100%; object-fit: cover; display: block; }
  .blank { display: grid; place-items: center; width: 100%; height: 100%; color: var(--dim); }
  .nm { font-size: 1.0625rem; font-weight: 650; line-height: 1.25; padding: 0 6px; display: -webkit-box; -webkit-line-clamp: 2; line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
  .meta { font-size: 0.9rem; color: var(--dim); padding: 0 6px; min-height: 1.2em; }
  .pic:focus .nm, .pic:focus .meta { color: #0a0c14; }
  .msg { grid-column: 1 / -1; padding: 30px 34px; font-size: 1.1875rem; color: var(--dim); }
</style>
