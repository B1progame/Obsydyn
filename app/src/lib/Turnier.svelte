<script lang="ts">
  // Sofa tournament: set up with the controller, then the plan on the left and the next match on the right.
  import { onMount, tick } from 'svelte'
  import Icon from './Icon.svelte'
  import Art from './Art.svelte'
  import AskText from './AskText.svelte'
  import { app, closeOv, playGame } from './state.svelte'
  import { backHandlers, focusFirst } from './nav'
  import { tr, tf, raw } from './lang.svelte'
  import { tourney, saveTourney } from './turnierstate.svelte'
  import { create, matches, setResult, table, places, nextMatch, playable, sitsOut, DRAW, MIN, MAX, type Mode, type Player, type Match } from './turniercalc'

  const t = $derived(tourney())
  const all = $derived(t ? matches(t) : [])
  const next = $derived(t ? nextMatch(t) : undefined)
  const rounds = $derived([...new Set(all.map(m => m.round))])
  let picked = $state('')
  const cur = $derived(all.find(m => m.id === picked && playable(m)) ?? next)
  const done = $derived(!!t && !next)

  let players = $state<Player[]>([])
  let mode = $state<Mode>('ko')
  let gameId = $state('')
  let picking = $state(false)
  let guest = $state(false)
  let discard = $state(false)
  const games = $derived(app.games.filter(g => g.installed))
  const game = $derived(app.games.find(g => g.id === (t ? t.game : gameId)))
  const full = $derived(players.length >= MAX)

  const refocus = async (sel?: string) => { await tick(); setTimeout(() => focusFirst(sel), 40) }
  const has = (id: number | null) => players.some(p => p.profile === id)
  function toggle(name: string, id: number | null) {
    if (has(id)) players = players.filter(p => p.profile !== id)
    else if (!full) players = [...players, { name, profile: id }]
  }
  function addGuest(name: string) {
    name = name.slice(0, 24)
    if (name && !full && !players.some(p => p.name === name)) players = [...players, { name, profile: null }]
  }
  async function start() {
    if (players.length < MIN) return
    picked = ''
    await saveTourney(create(mode, $state.snapshot(players), gameId))
    refocus('.win')
  }
  async function enter(m: Match, w: number | null) {
    if (!t) return
    picked = w === null ? m.id : ''
    await saveTourney(setResult(t, m.id, w))
    refocus('.win')
  }
  async function fresh() {
    if (!discard) { discard = true; return }
    discard = false
    players = t ? t.players.map(p => ({ ...p })) : []
    mode = t?.mode ?? 'ko'; gameId = t?.game ?? ''
    await saveTourney(null)
    refocus()
  }
  function choose(id: string) { gameId = id; picking = false; refocus('.go') }
  function back() {
    if (picking) { picking = false; refocus('.go') } else closeOv('turnier')
  }
  $effect(() => { backHandlers.turnier = back; return () => { delete backHandlers.turnier } })
  onMount(() => { setTimeout(() => focusFirst('[data-default]'), 80) })

  const who = (i: number | null) => (i === null || !t ? tr('Open') : raw(t.players[i].name))
  function roundName(r: number) {
    if (t?.mode !== 'ko') return tf('Round {0}', r)
    const left = rounds.length - r
    return left === 0 ? tr('Final') : left === 1 ? tr('Semi-finals') : tf('Round {0}', r)
  }
  const champions = $derived(done && t ? places(t).filter(p => p.place === 1).map(p => t.players[p.player].name) : [])
</script>

<div class="tn lg-scrim" role="dialog" aria-modal="true" aria-label="Sofa tournament">
  <div class="panel lg" data-ov>
    <header>
      <div class="ht">
        <div class="lg-title">{#if picking}Choose a game{:else}Sofa tournament{/if}</div>
        <div class="lg-sub">
          {#if t}{t.mode === 'ko' ? tr('Knockout') : tr('Everyone against everyone')}{#if game}<span> · {raw(game.title)}</span>{/if}{:else}2 to 8 players on one sofa{/if}
        </div>
      </div>
      {#if t}
        {#if game && game.installed && !done}<button class="lg-pill" data-f onclick={() => game && playGame(game)}><Icon name="play" size={22} />Start game</button>{/if}
        <button class="lg-pill" data-f onclick={fresh} onblur={() => (discard = false)}>{#if discard}Press again to discard{:else}New tournament{/if}</button>
      {/if}
      <button class="lg-pill" data-f aria-label="Close" onclick={() => closeOv('turnier')}><Icon name="x" size={22} /></button>
    </header>

    {#if picking}
      <div class="games scroll">
        <button class="gm lg-inset" data-f data-default onclick={() => choose('')}><span class="none"><Icon name="x" size={40} /></span><b>No game</b></button>
        {#each games as g (g.id)}
          <button class="gm lg-inset" data-f onclick={() => choose(g.id)}><span class="cv"><Art {g} /></span><b>{raw(g.title)}</b></button>
        {/each}
      </div>
    {:else if !t}
      <div class="two">
        <div class="col scroll">
          <div class="lg-cap">Players</div>
          <div class="chips">
            {#each app.profiles.filter(p => p.id !== null) as p, i (p.id)}
              <button class="lg-pill" class:on={has(p.id)} data-f data-default={i === 0 || undefined} onclick={() => toggle(p.name, p.id)}>{#if has(p.id)}<Icon name="check" size={20} />{/if}{raw(p.name)}</button>
            {/each}
            <button class="lg-pill" data-f disabled={full} onclick={() => (guest = true)}><Icon name="plus" size={20} />Add a guest</button>
          </div>
          <ol class="list">
            {#each players as p, i (p.name + p.profile)}
              <li><span class="n">{i + 1}</span><span class="nm">{raw(p.name)}</span><button class="lg-pill sm" data-f aria-label="Remove" onclick={() => { players = players.filter((_, j) => j !== i); refocus() }}><Icon name="x" size={18} /></button></li>
            {/each}
          </ol>
        </div>
        <div class="col side">
          <div class="lg-cap">Mode</div>
          <button class="lg-pill wide" class:on={mode === 'ko'} data-f onclick={() => (mode = 'ko')}>{#if mode === 'ko'}<Icon name="check" size={20} />{/if}Knockout</button>
          <button class="lg-pill wide" class:on={mode === 'rr'} data-f onclick={() => (mode = 'rr')}>{#if mode === 'rr'}<Icon name="check" size={20} />{/if}Everyone against everyone</button>
          <div class="lg-cap">Game</div>
          <button class="lg-pill wide" data-f onclick={() => { picking = true; refocus('[data-default]') }}><Icon name="library" size={20} />{game ? raw(game.title) : tr('No game')}</button>
          <span class="sp"></span>
          {#if players.length < MIN}<p class="note">Pick at least two players.</p>{/if}
          <button class="lg-pill pri wide go" data-f disabled={players.length < MIN} onclick={start}>Draw the match plan</button>
        </div>
      </div>
    {:else}
      <div class="two">
        <div class="col scroll">
          {#each rounds as r (r)}
            <div class="lg-cap">{roundName(r)}</div>
            {#if sitsOut(t, r) !== null}<p class="note">{tf('{0} sits out this round.', who(sitsOut(t, r)))}</p>{/if}
            {#each all.filter(m => m.round === r) as m (m.id)}
              {#if m.bye}
                <p class="note">{tf('{0} has a bye and moves on.', who(m.a))}</p>
              {:else}
                <button class="mt lg-inset" class:cur={cur?.id === m.id} data-f disabled={!playable(m)} onclick={() => { picked = m.id; refocus('.win') }}>
                  <span class="p" class:won={m.w === m.a && m.w !== null}>{who(m.a)}</span>
                  <span class="vs">{#if m.w === DRAW}Draw{:else}vs{/if}</span>
                  <span class="p r" class:won={m.w === m.b && m.w !== null}>{who(m.b)}</span>
                </button>
              {/if}
            {/each}
          {/each}
        </div>
        <div class="col side scroll">
          {#if done && !picked}
            <div class="champ lg-inset">
              <Icon name="trophy" size={56} />
              <div class="lg-cap">{#if champions.length > 1}Shared first place{:else}Winner{/if}</div>
              <b>{raw(champions.join(', '))}</b>
            </div>
          {:else if cur}
            <div class="now lg-inset">
              <div class="lg-cap">{#if cur.w === null}Next match{:else}Change the result{/if}</div>
              <div class="pair"><b>{who(cur.a)}</b><span>vs</span><b>{who(cur.b)}</b></div>
              <button class="lg-pill wide win" data-f data-default onclick={() => enter(cur!, cur!.a)}>{tf('{0} wins', who(cur.a))}</button>
              <button class="lg-pill wide" data-f onclick={() => enter(cur!, cur!.b)}>{tf('{0} wins', who(cur.b))}</button>
              {#if t.mode === 'rr'}<button class="lg-pill wide" data-f onclick={() => enter(cur!, DRAW)}>Draw</button>{/if}
              {#if cur.w !== null}<button class="lg-pill wide" data-f onclick={() => enter(cur!, null)}>Clear result</button>{/if}
            </div>
          {/if}
          {#if t.mode === 'rr'}
            <table>
              <thead><tr><th>#</th><th class="l">Player</th><th>Played</th><th>Won</th><th>Drawn</th><th>Lost</th><th>Points</th></tr></thead>
              <tbody>
                {#each table(t) as row (row.player)}
                  <tr><td>{row.place}</td><td class="l">{who(row.player)}</td><td>{row.played}</td><td>{row.wins}</td><td>{row.draws}</td><td>{row.losses}</td><td><b>{row.points}</b></td></tr>
                {/each}
              </tbody>
            </table>
            <p class="note">A win is 3 points, a draw 1. Level players are split by their matches against each other, then by wins.</p>
          {:else if done}
            <ol class="list">
              {#each places(t) as p (p.player)}<li><span class="n">{p.place}</span><span class="nm">{who(p.player)}</span></li>{/each}
            </ol>
          {/if}
        </div>
      </div>
    {/if}
  </div>
</div>
{#if guest}<AskText title={tr('Name of the guest')} saveLabel={tr('Add')} onsave={addGuest} onclose={() => { guest = false; refocus('.go:not(:disabled), [data-default]') }} />{/if}

<style>
  .tn { z-index: 60; }
  .panel { width: 1660px; height: 940px; padding: 36px 40px; display: flex; flex-direction: column; gap: 24px; }
  header { display: flex; align-items: center; gap: 14px; }
  .ht { flex: 1; min-width: 0; }
  .two { flex: 1; min-height: 0; display: flex; gap: 32px; }
  .col { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 12px; padding: 8px 34px; margin: 0 -20px; }
  .col > * { flex: none; }
  .side { width: 680px; flex: none; }
  .chips { display: flex; flex-wrap: wrap; gap: 12px; }
  .wide { justify-content: center; }
  .on:not(:focus) { background: rgba(255, 255, 255, 0.18); }
  .sp { flex: 1 !important; }
  .note { color: var(--dim); font-size: 1.0625rem; line-height: 1.45; padding: 0 6px; }
  .list { list-style: none; display: flex; flex-direction: column; gap: 8px; margin: 8px 0 0; padding: 0; }
  .list li { display: flex; align-items: center; gap: 16px; min-height: 52px; padding: 0 6px; font-size: 1.25rem; }
  .n { width: 30px; color: var(--dim); font-variant-numeric: tabular-nums; }
  .nm { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .mt { display: grid; grid-template-columns: 1fr 90px 1fr; align-items: center; min-height: 68px; padding: 0 28px; border-radius: 24px; font-size: 1.25rem; text-align: left; color: var(--ink); }
  .mt.cur:not(:focus) { background: rgba(255, 255, 255, 0.14); }
  .mt:disabled { opacity: 0.45; }
  .p { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: inherit; opacity: 0.8; }
  .p.r { text-align: right; }
  .p.won { opacity: 1; font-weight: 760; }
  .vs { text-align: center; opacity: 0.55; font-size: 1rem; }
  .now, .champ { display: flex; flex-direction: column; gap: 12px; padding: 24px 28px; border-radius: 30px; }
  .pair { display: flex; align-items: baseline; justify-content: center; flex-wrap: wrap; gap: 16px; font-size: 1.75rem; margin-bottom: 6px; }
  .pair span { font-size: 1rem; color: var(--dim); }
  .champ { align-items: center; text-align: center; }
  .champ b { font-size: 2.5rem; font-weight: 780; }
  table { width: 100%; border-collapse: collapse; font-size: 1.0625rem; font-variant-numeric: tabular-nums; }
  th { font-size: 0.875rem; font-weight: 600; color: var(--dim); }
  th, td { padding: 9px 6px; text-align: center; border-bottom: 1px solid rgba(255, 255, 255, 0.08); }
  .l { text-align: left; }
  .games { flex: 1; min-height: 0; display: grid; grid-template-columns: repeat(6, 1fr); gap: 18px; align-content: start; padding: 12px 16px; }
  .gm { display: flex; flex-direction: column; gap: 10px; padding: 10px; border-radius: 24px; color: var(--ink); }
  .cv, .none { position: relative; display: grid; place-items: center; aspect-ratio: 2 / 3; border-radius: 16px; overflow: hidden; }
  .gm b { font-size: 1rem; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
</style>
