<script lang="ts">
  // Obsydyn Wrapped: your year in games as a full-screen story. Right or A for the next card, Left or B for the
  // one before, and the cards move on by themselves with a progress bar on top, like stories do. The last card is
  // a picture to keep: saved in Pictures/Obsydyn, or sent to a phone with a QR code.
  import { onMount, tick } from 'svelte'
  import { fade } from 'svelte/transition'
  import Icon from './Icon.svelte'
  import Art from './Art.svelte'
  import CountUp from './CountUp.svelte'
  import TrophyArt from './TrophyArt.svelte'
  import { app, byId, closeOv, pv, toast } from './state.svelte'
  import { backHandlers, focusFirst } from './nav'
  import { tr, tf, locale } from './lang.svelte'
  import { hrs } from './stats.svelte'
  import { wrapped, buildWrapped, accentOf, hm, loadWrappedData, PARTS, type CardId } from './wrapdata.svelte'
  import { renderCard } from './wrappedcard'
  import { api, type ShareInfo } from './api'
  import { sfx } from './sfx'

  let share = $state<ShareInfo | null>(null), left = $state(0)
  let ready = $state(false)
  onMount(() => { loadWrappedData().finally(() => (ready = true)) })
  const year = $derived(wrapped.year)
  const w = $derived(ready ? buildWrapped(year) : null)

  // ---- motion preferences ----
  const reduced = typeof document !== 'undefined' && (pv('reduce_motion', 'false') === 'true' || matchMedia('(prefers-reduced-motion: reduce)').matches)
  const lowFx = typeof document !== 'undefined' && (reduced || !!document.querySelector("[data-fx='low']"))

  // ---- the story ----
  let idx = $state(0)
  const cards = $derived(w?.cards ?? [])
  const card = $derived<CardId>(cards[Math.min(idx, Math.max(0, cards.length - 1))] ?? 'intro')
  const last = $derived(!!w && idx >= cards.length - 1)
  const LEN: Record<CardId, number> = { intro: 5200, hours: 7000, top: 9500, month: 7500, rhythm: 8500, longest: 7000, library: 7500, trophies: 8200, streak: 8500, style: 7500, final: 0 }
  let elapsed = $state(0)
  let held = $state(false), paused = $state(false), hint = $state(true)
  const hiddenTab = $state({ v: false })
  const auto = $derived(!reduced && !paused && !held && !last && !share && !hiddenTab.v)
  const dur = $derived(LEN[card])

  function go(to: number) {
    if (!w) return
    const n = Math.max(0, Math.min(cards.length - 1, to))
    if (n === idx) return
    idx = n; elapsed = 0
  }
  const next = () => { if (last) return; sfx('move'); hint = false; go(idx + 1) }
  const prev = () => { if (idx === 0) return; sfx('move'); hint = false; go(idx - 1) }
  function leave() { closeOv('wrapped') }
  function back() {
    if (share) { share = null; return }
    if (idx > 0) { prev(); return }
    leave()
  }
  onMount(() => {
    const t = setInterval(() => { if (auto) { elapsed += 60; if (elapsed >= dur) { go(idx + 1) } } }, 60)
    const vis = () => (hiddenTab.v = document.hidden)
    document.addEventListener('visibilitychange', vis)
    const h = setTimeout(() => (hint = false), 7000)
    backHandlers.wrapped = back
    return () => { clearInterval(t); clearTimeout(h); document.removeEventListener('visibilitychange', vis); delete backHandlers.wrapped }
  })
  $effect(() => { backHandlers.wrapped = back })

  // the stage is the one thing the pad steps with: A is a click, Left and Right arrive as "adjust"
  let stage = $state<HTMLButtonElement | undefined>()
  $effect(() => { const s = stage; if (!s) return; const f = (e: Event) => ((e as CustomEvent).detail > 0 ? next() : prev()); s.addEventListener('adjust', f); return () => s.removeEventListener('adjust', f) })
  function stageClick(e: MouseEvent) {
    // a real click on the left edge goes back, like stories; Enter, Space and the pad's A (no position) go on
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
    if (e.detail > 0 && e.clientX < r.left + r.width * 0.26) prev(); else next()
  }
  // focus: the stage, or the buttons of the last card
  $effect(() => { ready; w; last; tick().then(() => setTimeout(() => focusFirst(last ? '[data-default]' : '.stage'), 60)) })

  // ---- the look of each card ----
  const topG = $derived((w?.top ?? []).map(t => ({ ...t, g: byId(t.id)! })).filter(t => t.g))
  const lead = $derived(topG[0]?.g)
  function gameFor(c: CardId) {
    if (!w) return lead
    if (c === 'longest') return byId(w.longest?.game ?? '') ?? lead
    if (c === 'library') return byId(w.newGames[0] ?? w.finished[0] ?? '') ?? lead
    if (c === 'trophies') return byId(w.tro.rarest?.game ?? '') ?? lead
    return lead
  }
  const bgGames = $derived.by(() => { const m = new Map<string, NonNullable<typeof lead>>(); for (const c of cards) { const g = gameFor(c); if (g) m.set(g.id, g) } return [...m.values()] })
  const cur = $derived(gameFor(card))
  const acc = $derived(accentOf(cur))
  let mx = $state(0), my = $state(0)
  function moved(e: PointerEvent) { if (reduced || e.pointerType === 'touch') return; mx = (e.clientX / window.innerWidth - 0.5) * 2; my = (e.clientY / window.innerHeight - 0.5) * 2 }

  // ---- words and numbers ----
  const mName = (m: number, f: 'long' | 'short' = 'long') => new Date(year, m, 1).toLocaleDateString(locale(), { month: f })
  const dName = (d: number, f: 'long' | 'short' | 'narrow' = 'long') => new Date(2024, 0, 1 + d).toLocaleDateString(locale(), { weekday: f })
  const day = (t: number) => new Date(t * 1000).toLocaleDateString(locale(), { day: 'numeric', month: 'long' })
  const dayLong = (t: number) => new Date(t * 1000).toLocaleDateString(locale(), { weekday: 'long', day: 'numeric', month: 'long' })
  const pct = (x: number) => Math.round(x * 100)
  const bigSecs = $derived(w ? (w.dated ? w.secs : w.allTime) : 0)
  const inHours = $derived(bigSecs >= 7200)
  const days1 = $derived(Math.round((bigSecs / 86400) * 10) / 10)
  const maxMonth = $derived(Math.max(1, ...(w?.months ?? [1])))
  const maxDay = $derived(Math.max(1, ...(w?.weekdays ?? [1])))
  const maxPart = $derived(Math.max(1, ...(w?.parts.map(p => p.secs) ?? [1])))
  const MORE: Record<string, string> = { platinum: 'Platinum', gold: 'Gold', silver: 'Silver', bronze: 'Bronze' }

  // the year as a calendar: one cell a day, weeks as columns
  const CELL = 15, GAP = 4, PITCH = CELL + GAP
  const cal = $derived.by(() => {
    if (!w) return { cells: [] as { x: number; y: number; lv: number; run: boolean; i: number }[], cols: 0, months: [] as { x: number; m: number }[] }
    const off = (new Date(year, 0, 1).getDay() + 6) % 7
    const used = w.grid.filter(v => v >= 60).sort((a, b) => a - b)
    const q = (p: number) => used[Math.min(used.length - 1, Math.floor(used.length * p))] ?? 0
    const [q1, q2, q3] = [q(0.25), q(0.5), q(0.75)]
    const runFrom = w.streak.best ? Math.round((w.streak.from - w.gridStart) / 86400) : -1, runTo = w.streak.best ? runFrom + w.streak.best - 1 : -2
    const cells = w.grid.map((v, i) => ({ x: Math.floor((i + off) / 7) * PITCH, y: ((i + off) % 7) * PITCH, lv: v < 60 ? 0 : v <= q1 ? 1 : v <= q2 ? 2 : v <= q3 ? 3 : 4, run: i >= runFrom && i <= runTo, i }))
    const months = Array.from({ length: 12 }, (_, m) => ({ x: Math.floor((Math.round((new Date(year, m, 1).getTime() - new Date(year, 0, 1).getTime()) / 86400000) + off) / 7) * PITCH, m }))
    return { cells, cols: Math.floor((w.grid.length - 1 + off) / 7) + 1, months }
  })

  /** What each card counted: said plainly so no number looks more certain than it is. */
  function note(c: CardId): string {
    if (!w) return ''
    const dated = tf('Counted from the {0} plays Obsydyn saw in {1}.', w.sessions, year)
    switch (c) {
      case 'hours': return w.dated ? dated : tr('Your launchers keep a total, not dates, so this is all-time.')
      case 'top': return w.dated ? dated : tr('Your launchers keep a total, not dates, so this is all-time.')
      case 'month': case 'rhythm': case 'longest': return dated
      case 'library': return tf('New: first seen by Obsydyn in {0}. Finished: every trophy earned, the last one in {0}.', year)
      case 'trophies': return tr('Trophy dates come from Steam, your other stores and Obsydyn.')
      case 'streak': return tr('A day counts when you played at least a minute.')
      case 'style': return tr('Simple rules on your own numbers. Nothing is guessed.')
      default: return ''
    }
  }
  const sr = $derived(
    !w ? '' : card === 'intro' ? tf('Your {0} in games', year)
    : card === 'hours' ? tf('{0} played', hrs(bigSecs))
    : card === 'top' ? tr('Your top games') + ': ' + topG.map(t => t.g.title).join(', ')
    : card === 'month' ? tf('Most played month: {0}', mName(w.bestMonth))
    : card === 'rhythm' ? tf('You play most in the {0}, and on {1}', tr(PARTS[w.bestPart]?.label ?? '').toLowerCase(), dName(w.bestDay))
    : card === 'longest' ? tf('Longest session: {0}', hrs(w.longest?.secs ?? 0))
    : card === 'library' ? tf('{0} new games, {1} finished', w.newGames.length, w.finished.length)
    : card === 'trophies' ? tf('{0} trophies', w.tro.n)
    : card === 'streak' ? tf('Longest streak: {0} days', w.streak.best)
    : card === 'style' ? (w.style?.title ?? '')
    : tr('Your Wrapped card'))

  // ---- the last card ----
  let cardUrl = $state(''), saved = $state(''), saving = $state(false)
  // drawn once the numbers are there, so it is ready when the story gets to it
  let drawn = ''
  $effect(() => {
    if (!w) return
    const key = w.year + ':' + w.secs + ':' + w.tro.n + ':' + acc
    if (drawn === key) return
    drawn = key
    renderCard(w, acc).then(u => { if (drawn === key) cardUrl = u }).catch(() => { drawn = ''; cardUrl = '' })
  })
  async function save(): Promise<string> {
    if (saved) { toast(tr('Already saved in Pictures/Obsydyn')); return saved }
    if (!cardUrl || saving) return ''
    saving = true
    try { saved = await api.saveWrapped(year, cardUrl); toast(tr('Saved in Pictures/Obsydyn')) } catch (e) { toast(String(e)) }
    saving = false
    return saved
  }
  async function qr() {
    const p = saved || (await save())
    if (!p) return
    try { share = await api.shareCapture(p); sfx('open') } catch (e) { toast(String(e)) }
  }
  $effect(() => {
    if (!share) return
    const end = Date.now() + share.secs * 1000
    left = share.secs
    const i = setInterval(() => { left = Math.max(0, Math.round((end - Date.now()) / 1000)); if (!left) share = null }, 1000)
    return () => clearInterval(i)
  })
  function replay() { sfx('open'); share = null; go(0) }
  const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
  const hintText = $derived(app.input === 'pad' ? tr('A next. B back. Hold the screen to pause.') : app.input === 'mouse' ? tr('Click for next, click the left edge for back. Hold to pause.') : tr('Right arrow next. Left arrow back.'))
</script>

<svelte:window onpointermove={moved} />

<div class="wr" class:low={lowFx} class:calm={reduced} data-ov style:--wa={acc} style:--ac={acc} style:--ac2="color-mix(in srgb, {acc} 55%, #fff)" role="dialog" aria-label={tf('Your {0} in games', year)}>
  <!-- the art of the games, blurred, drifting slowly and fading into each other -->
  <div class="bgs" aria-hidden="true">
    {#each bgGames as g (g.id)}
      <div class="bgl" class:on={cur?.id === g.id} style:transform="translate3d({reduced ? 0 : -idx * 22 - mx * 16}px, {reduced ? 0 : -my * 10}px, 0) scale({lowFx ? 1.04 : 1.16})"><Art {g} full /></div>
    {/each}
    <div class="tint"></div>
    <div class="shade"></div>
  </div>

  {#if !ready}
    <div class="wait" role="status"><span class="spin"></span>{tr('Looking back at your year')}</div>
  {:else if !w}
    <div class="empty">
      <div class="big word">{tf('Nothing to show for {0} yet', year)}</div>
      <p>{tr('Obsydyn has no plays or trophies with dates in this year. Play through Obsydyn and your year fills in.')}</p>
      <button class="lg-pill pri" data-f data-default onclick={leave}>{tr('Done')}</button>
    </div>
  {:else}
    <!-- the top: progress, and the controls -->
    <header class="top">
      <div class="bars" aria-hidden="true">
        {#each cards as _, i}
          <i class="seg"><b style:width="{i < idx ? 100 : i === idx ? (reduced || last || !dur ? 100 : Math.min(100, (elapsed / dur) * 100)) : 0}%"></b></i>
        {/each}
      </div>
      <div class="bar2">
        <span class="mark">{tr('Obsydyn Wrapped')} {year}</span>
        <span class="sp"></span>
        {#if !reduced && !last}<button class="lg-pill round" data-f onclick={() => (paused = !paused)} aria-label={paused ? tr('Play') : tr('Pause')}><Icon name={paused ? 'play' : 'pause'} size={22} /></button>{/if}
        <button class="lg-pill round" data-f onclick={leave} aria-label={tr('Close')}><Icon name="x" size={22} /></button>
      </div>
    </header>

    <div class="sr" role="status" aria-live="polite">{sr}</div>

    <div class="fg" style:transform="translate3d({reduced ? 0 : mx * 8}px, {reduced ? 0 : my * 5}px, 0)">
      {#key card}
        <section class="card c-{card}" in:fade={{ duration: reduced ? 120 : 620, delay: reduced ? 0 : 260 }} out:fade={{ duration: reduced ? 80 : 300 }}>
          {#if card === 'intro'}
            <p class="lead rise" style:--i="0">{tf('A look back, {0}.', w.name)}</p>
            <h1 class="giant rise" style:--i="1">{tf('Your {0}', year)}<br />{tr('in games.')}</h1>
            <p class="small rise" style:--i="3">{w.dated ? tf('Counted from {0} plays Obsydyn saw and {1} trophies.', w.sessions, w.tro.n) : tr('Obsydyn has no dated plays for this year, so this uses your launchers\' totals and your trophies.')}</p>

          {:else if card === 'hours'}
            <p class="lead rise" style:--i="0">{w.dated ? tf('In {0} you played', year) : tr('In total you have played')}</p>
            <div class="num rise" style:--i="1"><span class="n lg-num"><CountUp value={inHours ? Math.round(bigSecs / 3600) : Math.max(1, Math.round(bigSecs / 60))} ms={1700} /></span><span class="u">{inHours ? tr('hours') : tr('minutes')}</span></div>
            {#if bigSecs >= 86400}<p class="line rise" style:--i="3">{tf('That is {0} days without a break.', days1)}</p>{/if}
            {#if w.dated}
              <p class="line dim rise" style:--i="4">{tf('{0} plays on {1} days, {2} on average.', w.sessions, w.days, hrs(w.secs / Math.max(1, w.sessions)))}</p>
            {:else}
              <p class="line dim rise" style:--i="4">{tf('This is not only {0}: launchers do not say when you played.', year)}</p>
            {/if}

          {:else if card === 'top'}
            <h2 class="head rise" style:--i="0">{w.dated ? tf('These {0} took most of your {1}.', topG.length, year) : tf('These {0} have the most hours overall.', topG.length)}</h2>
            <div class="podium">
              {#if topG[0]}
                <div class="first rise" style:--i="1">
                  <div class="cover"><Art g={topG[0].g} /></div>
                  <div class="ft"><b>{topG[0].g.title}</b><span class="lg-num">{hrs(topG[0].secs)}</span></div>
                </div>
              {/if}
              <ol class="rest">
                {#each topG.slice(1) as t, i (t.id)}
                  <li class="rise" style:--i={2 + i}>
                    <span class="rk lg-num">{i + 2}</span>
                    <span class="cov"><Art g={t.g} /></span>
                    <span class="nm"><b>{t.g.title}</b><span class="lg-num">{hrs(t.secs)}</span></span>
                    <span class="meter" aria-hidden="true"><i style:--w="{(t.secs / topG[0].secs) * 100}%"></i></span>
                  </li>
                {/each}
              </ol>
            </div>

          {:else if card === 'month'}
            <p class="lead rise" style:--i="0">{tr('Your biggest month was')}</p>
            <h2 class="giant word rise" style:--i="1">{mName(w.bestMonth)}</h2>
            <p class="line rise" style:--i="2">{tf('{0}, {1}% of your year.', hrs(w.months[w.bestMonth]), pct(w.months[w.bestMonth] / Math.max(1, w.secs)))}</p>
            <svg class="chart rise" style:--i="3" viewBox="0 0 1240 300" role="img" aria-label={tr('Play time in each month of the year')}>
              <line x1="0" x2="1240" y1="250" y2="250" class="base" />
              {#each w.months as v, m}
                {@const h = v >= 60 ? Math.max(6, (v / maxMonth) * 200) : 0}
                {@const x = m * 103 + 12}
                {#if h}<path class="bar" class:hit={m === w.bestMonth} style:--i={m} d="M{x},250 V{250 - h + 5} Q{x},{250 - h} {x + 5},{250 - h} H{x + 73} Q{x + 78},{250 - h} {x + 78},{250 - h + 5} V250 Z" />{/if}
                {#if m === w.bestMonth}<text class="val" x={x + 39} y={250 - h - 14} text-anchor="middle">{hrs(v)}</text>{/if}
                <text class="tick" class:hit={m === w.bestMonth} x={x + 39} y="282" text-anchor="middle">{mName(m, 'short')}</text>
              {/each}
            </svg>

          {:else if card === 'rhythm'}
            <div class="two">
              <div class="half">
                <p class="lead rise" style:--i="0">{tr('You play most in the')}</p>
                <h2 class="giant word rise" style:--i="1">{tr(PARTS[w.bestPart].label)}</h2>
                <p class="line rise" style:--i="2">{tf('{0}% of your hours, {1}.', pct(w.parts[w.bestPart].secs / Math.max(1, w.secs)), tr(PARTS[w.bestPart].hours))}</p>
                <ul class="hbars">
                  {#each w.parts as p, i}
                    <li class="rise" class:hit={i === w.bestPart} style:--i={3 + i}><span class="l">{tr(PARTS[i].label)}</span><span class="meter" aria-hidden="true"><i style:--w="{(p.secs / maxPart) * 100}%"></i></span><span class="v lg-num">{pct(p.secs / Math.max(1, w.secs))}%</span></li>
                  {/each}
                </ul>
              </div>
              <div class="half">
                <p class="lead rise" style:--i="1">{tr('and your day is')}</p>
                <h2 class="giant word rise" style:--i="2">{dName(w.bestDay)}</h2>
                <p class="line rise" style:--i="3">{tf('{0}% of your hours.', pct(w.weekdays[w.bestDay] / Math.max(1, w.secs)))}</p>
                <svg class="week rise" style:--i="4" viewBox="0 0 560 190" role="img" aria-label={tr('Play time on each day of the week')}>
                  <line x1="0" x2="560" y1="150" y2="150" class="base" />
                  {#each w.weekdays as v, d}
                    {@const h = v >= 60 ? Math.max(5, (v / maxDay) * 120) : 0}
                    {@const x = d * 80 + 10}
                    {#if h}<path class="bar" class:hit={d === w.bestDay} style:--i={d} d="M{x},150 V{150 - h + 5} Q{x},{150 - h} {x + 5},{150 - h} H{x + 49} Q{x + 54},{150 - h} {x + 54},{150 - h + 5} V150 Z" />{/if}
                    <text class="tick" class:hit={d === w.bestDay} x={x + 27} y="182" text-anchor="middle">{dName(d, 'short')}</text>
                  {/each}
                </svg>
              </div>
            </div>

          {:else if card === 'longest' && w.longest}
            {@const t = hm(w.longest.secs)}
            {@const g = byId(w.longest.game)}
            <p class="lead rise" style:--i="0">{tr('Your longest session lasted')}</p>
            <div class="num rise" style:--i="1">
              {#if t.h}<span class="n lg-num"><CountUp value={t.h} ms={1500} /></span><span class="u">{tr('h')}</span>{/if}
              <span class="n lg-num"><CountUp value={t.m} ms={1500} /></span><span class="u">{tr('min')}</span>
            </div>
            {#if g}
              <div class="who rise" style:--i="3">
                <span class="cov big"><Art {g} /></span>
                <span class="nm"><b>{g.title}</b><span>{dayLong(w.longest.at)}</span></span>
              </div>
            {/if}

          {:else if card === 'library'}
            <div class="two">
              {#if w.newGames.length}
                <div class="half">
                  <div class="num rise" style:--i="0"><span class="n lg-num"><CountUp value={w.newGames.length} ms={1400} /></span></div>
                  <p class="lead rise" style:--i="1">{w.newGames.length === 1 ? tr('new game joined your library') : tr('new games joined your library')}</p>
                  <div class="shelf rise" style:--i="2">{#each w.newGames.slice(0, 6) as id (id)}{@const g = byId(id)}{#if g}<span class="cov" title={g.title}><Art {g} /></span>{/if}{/each}</div>
                </div>
              {/if}
              {#if w.finished.length}
                <div class="half">
                  <div class="num rise" style:--i="1"><span class="n lg-num"><CountUp value={w.finished.length} ms={1400} /></span></div>
                  <p class="lead rise" style:--i="2">{w.finished.length === 1 ? tr('game finished, every trophy earned') : tr('games finished, every trophy earned')}</p>
                  <div class="shelf rise" style:--i="3">{#each w.finished.slice(0, 6) as id (id)}{@const g = byId(id)}{#if g}<span class="cov" title={g.title}><Art {g} /></span>{/if}{/each}</div>
                </div>
              {/if}
            </div>

          {:else if card === 'trophies'}
            <div class="two">
              <div class="half">
                <p class="lead rise" style:--i="0">{tr('You earned')}</p>
                <div class="num rise" style:--i="1"><span class="n lg-num"><CountUp value={w.tro.n} ms={1700} /></span><span class="u">{w.tro.n === 1 ? tr('trophy') : tr('trophies')}</span></div>
                <ul class="tiers rise" style:--i="3">
                  {#each ['platinum', 'gold', 'silver', 'bronze'] as k}
                    {#if w.tro.tiers[k as 'gold']}<li><span class="medal"><TrophyArt tier={k as 'gold'} glyph="star" /></span><b class="lg-num">{w.tro.tiers[k as 'gold']}</b><span>{tr(MORE[k])}</span></li>{/if}
                  {/each}
                </ul>
              </div>
              {#if w.tro.rarest && w.tro.rarest.pct !== null}
                {@const r = w.tro.rarest}
                {@const rp = r.pct ?? 100}
                <div class="half">
                  <p class="lead rise" style:--i="2">{tr('Your rarest one')}</p>
                  <div class="rare rise" style:--i="3">
                    <span class="ico">{#if r.icon}<img src={r.icon} alt="" />{:else}<TrophyArt tier={r.tier} glyph="star" />{/if}</span>
                    <span class="nm"><b>{r.name}</b><span>{byId(r.game)?.title ?? ''}</span><em class="lg-num">{tf('Only {0}% of players have it.', rp < 10 ? Math.round(rp * 10) / 10 : Math.round(rp))}</em></span>
                  </div>
                </div>
              {/if}
            </div>

          {:else if card === 'streak'}
            <p class="lead rise" style:--i="0">{tr('Your longest streak')}</p>
            <div class="num rise" style:--i="1"><span class="n lg-num"><CountUp value={w.streak.best} ms={1500} /></span><span class="u">{w.streak.best === 1 ? tr('day') : tr('days')}</span></div>
            <p class="line rise" style:--i="2">{tf('in a row, from {0} to {1}.', day(w.streak.from), day(w.streak.to))}</p>
            <div class="cal rise" style:--i="3" role="img" aria-label={tf('Your {0} as a calendar: {1} days with play', year, w.days)}>
              <svg viewBox="0 -26 {cal.cols * PITCH} {7 * PITCH + 26}" width={cal.cols * PITCH} height={7 * PITCH + 26}>
                {#each cal.months as m}<text class="tick" x={m.x} y="-8">{mName(m.m, 'short')}</text>{/each}
                {#each cal.cells as c (c.i)}
                  <rect class="cell" class:run={c.run} x={c.x} y={c.y} width={CELL} height={CELL} rx="4" style:--d="{Math.floor(c.x / PITCH) * 12}ms" fill={c.lv ? acc : '#ffffff'} fill-opacity={[0.07, 0.3, 0.52, 0.76, 1][c.lv]} />
                {/each}
              </svg>
            </div>
            <p class="line dim rise" style:--i="4">{tf('{0} days with play in {1}.', w.days, year)}</p>

          {:else if card === 'style' && w.style}
            <p class="lead rise" style:--i="0">{tr('Your play style')}</p>
            <div class="styl rise" style:--i="1"><span class="orb"><Icon name={w.style.icon} size={64} sw={1.4} /></span><h2 class="giant word">{w.style.title}</h2></div>
            <p class="line rise" style:--i="3">{w.style.why}</p>

          {:else if card === 'final'}
            <div class="fin">
              <div class="pic rise" style:--i="0">{#if cardUrl}<img src={cardUrl} alt={tf('Your {0} Wrapped card', year)} />{:else}<div class="ghost"><span class="spin"></span></div>{/if}</div>
              <div class="side">
                {#if share}
                  <h2 class="head rise" style:--i="0">{tr('Scan with your phone')}</h2>
                  <div class="qrbox rise" style:--i="1">{@html share.qr}</div>
                  <p class="line dim rise" style:--i="2">{tf('Same Wi-Fi as this PC. One download, {0} left.', mmss(left))}</p>
                  <div class="acts rise" style:--i="3"><button class="lg-pill sm" data-f data-default onclick={() => (share = null)}>{tr('Back')}</button></div>
                {:else}
                  <h2 class="head rise" style:--i="0">{tf('That was your {0}.', year)}</h2>
                  <p class="line dim rise" style:--i="1">{saved ? tr('Saved in Pictures/Obsydyn.') : tr('Keep the card, or send it to your phone.')}</p>
                  <div class="acts rise" style:--i="2">
                    <button class="lg-pill pri" data-f data-default disabled={!cardUrl} onclick={save}><Icon name={saved ? 'check' : 'image'} size={24} />{saved ? tr('Saved') : tr('Save picture')}</button>
                    <button class="lg-pill" data-f disabled={!cardUrl} onclick={qr}><Icon name="phone" size={24} />{tr('Show QR')}</button>
                    <button class="lg-pill quiet" data-f onclick={replay}><Icon name="restart" size={24} />{tr('Watch again')}</button>
                    <button class="lg-pill quiet" data-f onclick={leave}>{tr('Done')}</button>
                  </div>
                {/if}
              </div>
            </div>
          {/if}

          {#if note(card)}<p class="note rise" style:--i="9">{note(card)}</p>{/if}
        </section>
      {/key}
    </div>

    {#if !last}
      <button class="stage" bind:this={stage} data-f data-adj data-default aria-label={tr('Next card')} onclick={stageClick}
        onpointerdown={() => (held = true)} onpointerup={() => (held = false)} onpointerleave={() => (held = false)} onpointercancel={() => (held = false)}></button>
    {/if}
    {#if hint && !last}<p class="hint" transition:fade={{ duration: 500 }}>{hintText}</p>{/if}
  {/if}
</div>

<style>
  @property --wa { syntax: '<color>'; inherits: true; initial-value: #8aa4ff; }
  .wr { position: absolute; inset: 0; z-index: 90; overflow: hidden; background: #05060b; color: #f4f6fb; --wa: #8aa4ff; transition: --wa 1.4s var(--ease); }

  .bgs { position: absolute; inset: 0; overflow: hidden; }
  .bgl { position: absolute; inset: -6%; opacity: 0; transition: opacity 1.4s var(--ease), transform 1.8s var(--ease); filter: blur(46px) saturate(1.35) brightness(0.55); will-change: transform, opacity; }
  .bgl.on { opacity: 1; }
  .bgl :global(.art) { position: absolute; inset: 0; }
  .tint { position: absolute; inset: 0; background: radial-gradient(90% 80% at 12% 0%, color-mix(in srgb, var(--wa) 38%, transparent), transparent 62%); transition: background 1.4s; }
  .shade { position: absolute; inset: 0; background: linear-gradient(90deg, rgba(5, 6, 11, 0.62), rgba(5, 6, 11, 0.18) 60%, rgba(5, 6, 11, 0.5)), linear-gradient(0deg, rgba(5, 6, 11, 0.78), transparent 45%); }
  /* low effects and calm motion: no blur filter (it costs the most), a plain darkened picture instead */
  .low .bgl { filter: brightness(0.42) saturate(1.2); inset: 0; }
  .low .tint { opacity: 0.8; }

  .top { position: absolute; left: 96px; right: 96px; top: 40px; z-index: 6; display: flex; flex-direction: column; gap: 22px; }
  .bars { display: flex; gap: 8px; }
  .seg { flex: 1; height: 5px; border-radius: 3px; background: rgba(255, 255, 255, 0.2); overflow: hidden; }
  .seg b { display: block; height: 100%; border-radius: 3px; background: #fff; transition: width 0.08s linear; }
  .bar2 { display: flex; align-items: center; gap: 14px; }
  .mark { font-size: 1.125rem; font-weight: 650; color: rgba(244, 246, 251, 0.78); letter-spacing: 0.01em; }
  .sp { flex: 1; }
  .lg-pill.round { width: 56px; height: 56px; padding: 0; justify-content: center; }

  .fg { position: absolute; inset: 0; z-index: 3; transition: transform 1.2s var(--ease); }
  .card { position: absolute; left: 140px; right: 140px; top: 150px; bottom: 110px; display: flex; flex-direction: column; justify-content: center; gap: 14px; text-shadow: 0 2px 30px rgba(0, 0, 0, 0.4); }
  .rise { animation: wr-rise 1s calc(var(--i, 0) * 110ms + 240ms) var(--ease) both; }
  @keyframes wr-rise { from { opacity: 0; transform: translateY(34px); filter: blur(8px); } to { opacity: 1; transform: none; filter: none; } }

  .lead { font-size: 2.5rem; font-weight: 520; color: rgba(244, 246, 251, 0.88); letter-spacing: -0.015em; }
  .giant { font-size: 8.4rem; font-weight: 800; letter-spacing: -0.04em; line-height: 0.98; text-wrap: balance; }
  .giant.word { font-size: 9rem; }
  .num { display: flex; align-items: baseline; gap: 26px; line-height: 0.9; }
  .num .n { font-size: 17rem; font-weight: 800; letter-spacing: -0.045em; line-height: 0.86; text-shadow: 0 10px 70px color-mix(in srgb, var(--wa) 45%, transparent), 0 2px 30px rgba(0, 0, 0, 0.45); }
  .num .u { font-size: 3.6rem; font-weight: 650; color: var(--wa); letter-spacing: -0.02em; margin-right: 22px; }
  .head { font-size: 3.6rem; font-weight: 760; letter-spacing: -0.03em; line-height: 1.08; max-width: 1200px; text-wrap: balance; }
  .line { font-size: 1.9rem; font-weight: 480; color: rgba(244, 246, 251, 0.9); max-width: 1100px; line-height: 1.35; }
  .dim { color: rgba(244, 246, 251, 0.7); }
  .small { font-size: 1.375rem; color: rgba(244, 246, 251, 0.72); max-width: 900px; margin-top: 16px; line-height: 1.4; }
  .note { position: absolute; left: 0; bottom: -46px; font-size: 1.375rem; line-height: 1.3; color: rgba(244, 246, 251, 0.84); max-width: 1500px; text-shadow: 0 1px 14px rgba(0, 0, 0, 0.7); }

  /* top five */
  .podium { display: grid; grid-template-columns: 460px 1fr; gap: 72px; align-items: center; margin-top: 18px; }
  .first { display: flex; flex-direction: column; gap: 22px; }
  .cover { position: relative; width: 340px; height: 440px; border-radius: 44px; overflow: hidden; box-shadow: 0 40px 90px -10px rgba(0, 0, 0, 0.7), 0 0 120px color-mix(in srgb, var(--wa) 38%, transparent), inset 0 0 0 1.5px rgba(255, 255, 255, 0.28); }
  .ft { display: flex; flex-direction: column; gap: 4px; font-size: 1.5rem; max-width: 420px; }
  .ft b { font-size: 2.1rem; font-weight: 750; letter-spacing: -0.02em; line-height: 1.12; }
  .ft span { color: var(--wa); font-weight: 650; font-size: 1.75rem; }
  .rest { list-style: none; display: flex; flex-direction: column; gap: 22px; }
  .rest li { display: grid; grid-template-columns: 56px 112px minmax(0, 1fr) 280px; gap: 24px; align-items: center; }
  .rk { font-size: 2.6rem; font-weight: 800; color: rgba(244, 246, 251, 0.5); text-align: center; }
  .cov { position: relative; display: block; width: 112px; height: 112px; border-radius: 30px; overflow: hidden; box-shadow: 0 18px 44px rgba(0, 0, 0, 0.55), inset 0 0 0 1.5px rgba(255, 255, 255, 0.24); flex: none; }
  .cov.big { width: 148px; height: 148px; border-radius: 40px; }
  .nm { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
  .nm b { font-size: 1.9rem; font-weight: 700; letter-spacing: -0.015em; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .nm span { font-size: 1.5rem; color: rgba(244, 246, 251, 0.74); font-weight: 520; }
  .meter { display: block; height: 8px; border-radius: 4px; background: rgba(255, 255, 255, 0.14); overflow: hidden; }
  .meter i { display: block; height: 100%; width: var(--w); border-radius: 4px; background: rgba(255, 255, 255, 0.7); transform-origin: left; animation: wr-grow 1.2s calc(var(--i, 0) * 110ms + 700ms) var(--ease) both; }
  .hit .meter i { background: var(--wa); }
  @keyframes wr-grow { from { transform: scaleX(0); } to { transform: none; } }

  /* charts: thin, flat on the baseline, the one that matters in the accent */
  .chart { width: 1240px; height: 300px; margin-top: 26px; overflow: visible; }
  .week { width: 560px; height: 190px; margin-top: 22px; overflow: visible; }
  .base { stroke: rgba(255, 255, 255, 0.22); stroke-width: 1.5; }
  .bar { fill: rgba(255, 255, 255, 0.34); transform-box: fill-box; transform-origin: bottom; animation: wr-up 0.9s calc(var(--i, 0) * 55ms + 900ms) var(--ease) both; }
  .bar.hit { fill: var(--wa); filter: drop-shadow(0 0 22px color-mix(in srgb, var(--wa) 60%, transparent)); }
  @keyframes wr-up { from { transform: scaleY(0); } to { transform: none; } }
  .tick { fill: rgba(244, 246, 251, 0.7); font-size: 22px; font-weight: 560; }
  .tick.hit { fill: #fff; font-weight: 750; }
  .val { fill: #fff; font-size: 30px; font-weight: 750; }

  .two { display: grid; grid-template-columns: 1fr 1fr; gap: 90px; align-items: start; }
  .half { display: flex; flex-direction: column; gap: 14px; min-width: 0; }
  .half .giant.word { font-size: 7rem; }
  .half .num .n { font-size: 14rem; }
  .hbars { list-style: none; display: flex; flex-direction: column; gap: 14px; margin-top: 18px; max-width: 560px; }
  .hbars li { display: grid; grid-template-columns: 150px 1fr 70px; gap: 18px; align-items: center; font-size: 1.5rem; color: rgba(244, 246, 251, 0.78); }
  .hbars li.hit { color: #fff; font-weight: 700; }
  .hbars .v { text-align: right; }

  .who { display: flex; align-items: center; gap: 30px; margin-top: 30px; }
  .shelf { display: flex; gap: 16px; margin-top: 22px; flex-wrap: wrap; }
  .tiers { list-style: none; display: flex; gap: 34px; margin-top: 26px; }
  .tiers li { display: flex; align-items: center; gap: 14px; font-size: 1.5rem; color: rgba(244, 246, 251, 0.8); }
  .tiers b { font-size: 2.8rem; font-weight: 800; color: #fff; }
  .medal { width: 58px; height: 58px; border-radius: 18px; overflow: hidden; display: block; box-shadow: 0 10px 26px rgba(0, 0, 0, 0.5); }
  .rare { display: flex; gap: 28px; align-items: center; margin-top: 12px; }
  .rare .ico { width: 150px; height: 150px; border-radius: 40px; overflow: hidden; flex: none; box-shadow: 0 24px 60px rgba(0, 0, 0, 0.55), inset 0 0 0 1.5px rgba(255, 255, 255, 0.26); background: rgba(0, 0, 0, 0.3); display: block; }
  .rare .ico img { width: 100%; height: 100%; object-fit: cover; display: block; }
  .rare .nm b { font-size: 2.3rem; white-space: normal; }
  .rare em { font-style: normal; color: var(--wa); font-size: 1.5rem; font-weight: 650; margin-top: 6px; }

  .cal { margin-top: 22px; }
  .cal svg { display: block; overflow: visible; }
  .cell { animation: wr-cell 0.6s calc(var(--d) + 900ms) var(--ease) both; }
  .cell.run { stroke: rgba(255, 255, 255, 0.95); stroke-width: 1.8; }
  @keyframes wr-cell { from { opacity: 0; } to { opacity: 1; } }

  .styl { display: flex; align-items: center; gap: 44px; }
  .orb { width: 168px; height: 168px; border-radius: 50%; display: grid; place-items: center; flex: none; background: radial-gradient(120% 120% at 30% 15%, rgba(255, 255, 255, 0.3), rgba(255, 255, 255, 0.05)); box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.5), 0 0 110px color-mix(in srgb, var(--wa) 50%, transparent), 0 24px 60px rgba(0, 0, 0, 0.45); }

  .fin { display: grid; grid-template-columns: auto 1fr; gap: 100px; align-items: center; height: 100%; }
  .pic { height: 800px; aspect-ratio: 4 / 5; border-radius: 44px; overflow: hidden; box-shadow: 0 50px 120px -20px rgba(0, 0, 0, 0.8), 0 0 140px color-mix(in srgb, var(--wa) 34%, transparent), inset 0 0 0 1.5px rgba(255, 255, 255, 0.25); background: rgba(0, 0, 0, 0.35); }
  .pic img { width: 100%; height: 100%; display: block; }
  .ghost { width: 100%; height: 100%; display: grid; place-items: center; }
  .side { display: flex; flex-direction: column; gap: 22px; max-width: 640px; }
  .acts { display: flex; flex-wrap: wrap; gap: 14px; margin-top: 14px; }
  .qrbox { width: 330px; height: 330px; border-radius: 34px; background: #fff; padding: 20px; box-shadow: 0 0 0 10px rgba(255, 255, 255, 0.07), 0 0 90px color-mix(in srgb, var(--wa) 35%, transparent); }
  .qrbox :global(svg) { width: 100%; height: 100%; display: block; }
  .lg-pill[disabled] { opacity: 0.5; pointer-events: none; }

  .stage { position: absolute; inset: 0; z-index: 2; background: transparent; cursor: pointer; }
  .stage:focus { box-shadow: none; }
  .hint { position: absolute; left: 0; right: 0; bottom: 34px; text-align: center; z-index: 5; font-size: 1.1875rem; color: rgba(244, 246, 251, 0.74); pointer-events: none; }
  .sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }

  .wait, .empty { position: absolute; inset: 0; z-index: 4; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 22px; text-align: center; font-size: 1.5rem; color: rgba(244, 246, 251, 0.85); }
  .empty p { max-width: 720px; line-height: 1.45; }
  .empty .word { font-size: 4.2rem; font-weight: 780; letter-spacing: -0.03em; color: #fff; max-width: 1100px; }
  .spin { width: 40px; height: 40px; border-radius: 50%; border: 3px solid rgba(255, 255, 255, 0.2); border-top-color: #fff; animation: wr-spin 0.9s linear infinite; display: inline-block; }
  @keyframes wr-spin { to { transform: rotate(360deg); } }

  /* calm motion: everything stands still, cards just change */
  .calm .rise, .calm .meter i, .calm .bar, .calm .cell { animation: none; }
  .calm .bgl, .calm .fg { transition: opacity 0.2s; }
  .calm .spin { animation-duration: 3s; }
  :global([data-motion='reduced']) .wr .rise, :global([data-motion='reduced']) .wr .meter i, :global([data-motion='reduced']) .wr .bar, :global([data-motion='reduced']) .wr .cell { animation: none; }
  :global([data-motion='reduced']) .wr .bgl, :global([data-motion='reduced']) .wr .fg { transition: opacity 0.2s; }
  @media (prefers-reduced-motion: reduce) { .rise, .meter i, .bar, .cell { animation: none; } .bgl, .fg { transition: opacity 0.2s; } }
</style>
