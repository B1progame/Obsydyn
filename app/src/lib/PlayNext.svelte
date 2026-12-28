<script lang="ts">
  // What do I play next: time and mood in, three suggestions out. Nothing leaves this PC.
  import Icon from './Icon.svelte'
  import Art from './Art.svelte'
  import { app, gs, pv, setP, playGame, closeOv } from './state.svelte'
  import { backHandlers, focusFirst } from './nav'
  import { hidden, metaOf, statusOf } from './libmeta.svelte'
  import { suggest, type Mood, type Time } from './playnext'
  import { tr, raw } from './lang.svelte'
  import { onMount } from 'svelte'

  let time = $state<Time>('medium'), mood = $state<Mood>('any'), round = $state(0)
  const excluded = $derived(new Set<string>((() => { try { return JSON.parse(pv('next_no', '[]')) as string[] } catch { return [] } })()))
  const items = $derived.by(() => {
    const off = hidden()
    return app.games.filter(g => g.installed && g.page !== 'launcher' && !off.has(g.id)).map(g => ({ id: g.id, genre: metaOf(g.id).genre, coop: g.coop, secs: app.secs[g.id] ?? 0, lastAt: Number(gs('played_at:' + g.id, '0')) || 0, status: statusOf(g.id) }))
  })
  const picks = $derived(suggest(items, time, mood, excluded, Math.floor(Date.now() / 1000), round).map(p => ({ why: p.why, g: app.games.find(x => x.id === p.id)! })))
  const TIMES: [Time, string][] = [['short', 'Half an hour'], ['medium', 'An hour or two'], ['long', 'The whole evening']]
  const MOODS: [Mood, string][] = [['any', 'Anything'], ['relaxed', 'Relaxed'], ['action', 'Action'], ['story', 'A story'], ['together', 'Together']]
  const no = (id: string) => setP('next_no', JSON.stringify([...excluded, id]))
  const close = () => closeOv('playnext')
  onMount(() => { setTimeout(() => focusFirst(), 60) })
  $effect(() => { backHandlers.playnext = close; return () => { delete backHandlers.playnext } })
</script>

<div class="pn lg-scrim">
  <div class="panel lg" data-ov>
    <header><span class="title">{tr('What do I play next?')}</span><button class="lg-pill sm" data-f onclick={close}>{tr('Close')}</button></header>
    <div class="row">{#each TIMES as [v, l]}<button class="lg-pill sm" class:pri={time === v} aria-pressed={time === v} data-f onclick={() => { time = v; round = 0 }}>{tr(l)}</button>{/each}</div>
    <div class="row">{#each MOODS as [v, l]}<button class="lg-pill sm" class:pri={mood === v} aria-pressed={mood === v} data-f onclick={() => { mood = v; round = 0 }}>{tr(l)}</button>{/each}</div>
    <div class="cards">
      {#each picks as p, i (p.g.id)}
        <div class="card lg-inset quiet">
          <div class="art"><Art g={p.g} /></div>
          <b data-raw>{p.g.title}</b>
          <small>{tr(p.why)}</small>
          <button class="lg-pill sm pri" data-f data-default={i === 0 ? '' : undefined} onclick={() => { close(); playGame(p.g) }}><Icon name="play" size={20} />{tr('Play')}</button>
          <button class="lg-pill sm quiet" data-f onclick={() => no(p.g.id)}>{tr('Not this one')}</button>
        </div>
      {:else}
        <p class="empty">{tr('Nothing fits. Try another mood.')}</p>
      {/each}
    </div>
    <div class="row">
      <button class="lg-pill sm" data-f onclick={() => round++}>{tr('Three others')}</button>
      {#if excluded.size}<button class="lg-pill sm quiet" data-f onclick={() => setP('next_no', '[]')}>{tr('Forget exclusions')}</button>{/if}
    </div>
  </div>
</div>

<style>
  .pn { position: absolute; inset: 0; z-index: 66; display: grid; place-items: center; }
  .panel { width: min(1040px, 1804.8px); max-height: 993.6px; overflow: auto; border-radius: 36px; padding: 28px 32px; display: flex; flex-direction: column; gap: 16px; }
  header { display: flex; align-items: center; justify-content: space-between; }
  .title { font-size: 1.75rem; font-weight: 740; }
  .row { display: flex; flex-wrap: wrap; gap: 10px; }
  .cards { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 16px; }
  .card { display: flex; flex-direction: column; gap: 10px; padding: 16px; border-radius: 28px; }
  .art { position: relative; aspect-ratio: 1; border-radius: 18px; overflow: hidden; }
  .card b { font-size: 1.1875rem; overflow-wrap: anywhere; }
  .card small { color: var(--dim); font-size: 1rem; min-height: 2.6em; }
  .empty { grid-column: 1 / -1; color: var(--dim); }
</style>
