<script lang="ts">
  // Obsydyn Wrapped: your year in games as a full-screen story. Right or A for the next card, Left or B for the
  // one before, and the cards move on by themselves with a progress bar on top, like stories do. Hold to pause.
  // Every card has one big idea (a number, a word, a game) over the real art of a game from your year. The last
  // card is a picture to keep: saved in Pictures/Obsydyn, or sent to a phone with a QR code.
  import { onMount, tick } from 'svelte'
  import { fade } from 'svelte/transition'
  import { cubicOut } from 'svelte/easing'
  import Icon from './Icon.svelte'
  import Art from './Art.svelte'
  import CountUp from './CountUp.svelte'
  import TrophyArt from './TrophyArt.svelte'
  import { app, byId, closeOv, pv, toast } from './state.svelte'
  import { backHandlers, focusFirst } from './nav'
  import { tr, tf, locale } from './lang.svelte'
  import { hrs } from './stats.svelte'
  import { fxLow } from './fxlevel.svelte'
  import { wrapped, buildWrapped, accentOf, hm, loadWrappedData, PARTS, type CardId } from './wrapdata.svelte'
  import { renderCard } from './wrappedcard'
  import { api, type ShareInfo } from './api'
  import { sfx } from './sfx'

  let share = $state<ShareInfo | null>(null), left = $state(0)
  let ready = $state(false)
  onMount(() => { loadWrappedData().finally(() => (ready = true)) })
  const year = $derived(wrapped.year)
  const w = $derived(ready ? buildWrapped(year) : null)

  // ---- motion preferences: the app's Reduce motion, the system's, and Reduce effects (blur and glass) ----
  const reduced = typeof document !== 'undefined' && (pv('reduce_motion', 'false') === 'true' || matchMedia('(prefers-reduced-motion: reduce)').matches)
  const lowFx = $derived(reduced || fxLow())

  // ---- the story ----
  let idx = $state(0), dir = $state(1)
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
    dir = n > idx ? 1 : -1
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

  // ---- the art behind each card ----
  const topG = $derived((w?.top ?? []).map(t => ({ ...t, g: byId(t.id)! })).filter(t => t.g))
  const lead = $derived(topG[0]?.g)
  /** The game whose art stands behind a card: the card's own game, or one of the year's top games in turn. */
  function gameFor(c: CardId) {
    if (!w) return lead
    const turn = (n: number) => topG[n % Math.max(1, topG.length)]?.g ?? lead
    if (c === 'longest') return byId(w.longest?.game ?? '') ?? lead
    if (c === 'library') return byId(w.newGames[0] ?? w.finished[0] ?? '') ?? lead
    if (c === 'trophies') return byId(w.tro.rarest?.game ?? '') ?? lead
    if (c === 'month') return turn(1)
    if (c === 'rhythm') return turn(2)
    if (c === 'streak') return turn(3)
    if (c === 'style') return turn(4)
    return lead
  }
  /** Cards with a game as the idea show its art openly; the ones with numbers to read keep it quieter. */
  const OPEN: CardId[] = ['intro', 'top', 'longest', 'library', 'final']
  const bgGames = $derived.by(() => { const m = new Map<string, NonNullable<typeof lead>>(); for (const c of cards) { const g = gameFor(c); if (g) m.set(g.id, g) } return [...m.values()] })
  const cur = $derived(gameFor(card))
  const acc = $derived(accentOf(cur))
  const open = $derived(OPEN.includes(card))
  let mx = $state(0), my = $state(0)
  function moved(e: PointerEvent) { if (reduced || e.pointerType === 'touch') return; mx = (e.clientX / window.innerWidth - 0.5) * 2; my = (e.clientY / window.innerHeight - 0.5) * 2 }

  // ---- words and numbers ----
  const mName = (m: number, f: 'long' | 'short' = 'long') => new Date(year, m, 1).toLocaleDateString(locale(), { month: f })
  const dName = (d: number, f: 'long' | 'short' | 'narrow' = 'long') => new Date(2024, 0, 1 + d).toLocaleDateString(locale(), { weekday: f })
  const day = (t: number) => new Date(t * 1000).toLocaleDateString(locale(), { day: 'numeric', month: 'long' })
  const dayLong = (t: number) => new Date(t * 1000).toLocaleDateString(locale(), { weekday: 'long', day: 'numeric', month: 'long' })
  const pct = (x: number) => Math.round(x * 100)
  const pad2 = (n: number) => String(n).padStart(2, '0')
  const bigSecs = $derived(w ? (w.dated ? w.secs : w.allTime) : 0)
  const inHours = $derived(bigSecs >= 7200)
  const days1 = $derived(Math.round((bigSecs / 86400) * 10) / 10)
  const maxMonth = $derived(Math.max(1, ...(w?.months ?? [1])))
  const maxDay = $derived(Math.max(1, ...(w?.weekdays ?? [1])))
  const maxPart = $derived(Math.max(1, ...(w?.parts.map(p => p.secs) ?? [1])))
  const MORE: Record<string, string> = { platinum: 'Platinum', gold: 'Gold', silver: 'Silver', bronze: 'Bronze' }

  /** A word or title that is set on one line shrinks until it fits its box, so a long German word never runs out of the card. */
  function fitText(node: HTMLElement, _dep?: unknown) {
    let alive = true
    const run = () => {
      if (!alive) return
      node.style.fontSize = ''
      let px = parseFloat(getComputedStyle(node).fontSize) || 0
      const min = px * 0.4
      for (let n = 0; node.scrollWidth > node.clientWidth + 1 && px > min && n < 40; n++) { px *= 0.94; node.style.fontSize = px + 'px' }
    }
    run()
    document.fonts?.ready.then(run)
    return { update: run, destroy() { alive = false } }
  }

  /** The card change: the old card drifts out, the new one drifts in, from the side the story is moving to. */
  function swap(_: Element, o: { out?: boolean }) {
    if (reduced) return { duration: o.out ? 80 : 140, css: (t: number) => `opacity:${t}` }
    const s = o.out ? -1 : 1
    return {
      duration: o.out ? 380 : 900, delay: o.out ? 0 : 260, easing: cubicOut,
      css: (t: number, u: number) => `opacity:${o.out ? t : Math.min(1, t * 1.6)}; transform: translate3d(${s * dir * u * 70}px, 0, 0);${lowFx ? '' : ` filter: blur(${u * 12}px);`}`,
    }
  }

  // the year as a calendar: one cell a day, weeks as columns
  const CELL = 17, GAP = 4, PITCH = CELL + GAP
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
    const key = w.year + ':' + w.secs + ':' + w.tro.n + ':' + acc + ':' + locale()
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

<div class="wr" class:low={lowFx} class:calm={reduced} class:open data-ov style:--wa={acc} style:--ac={acc} style:--ac2="color-mix(in srgb, {acc} 55%, #fff)" role="dialog" aria-label={tf('Your {0} in games', year)}>
  <!-- the art of the games: a blurred wash of its colour, and the picture itself, full-bleed, drifting slowly -->
  <div class="bgs" aria-hidden="true">
    {#each bgGames as g (g.id)}
      <div class="bgl" class:on={cur?.id === g.id}>
        {#if !lowFx}<div class="amb" style:transform="translate3d({reduced ? 0 : -mx * 20}px, {reduced ? 0 : -my * 12}px, 0) scale(1.3)"><Art {g} full /></div>{/if}
        <div class="pic0" style:transform="translate3d({reduced ? 0 : (dir > 0 ? -1 : 1) * Math.min(idx, 6) * 14 - mx * 26}px, {reduced ? 0 : -my * 14}px, 0) scale({lowFx ? 1.02 : 1.14})"><div class="kb"><Art {g} full /></div></div>
      </div>
    {/each}
    <div class="tint"></div>
    <div class="shade"></div>
    <div class="grain"></div>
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
          <i class="seg" class:done={i < idx} class:now={i === idx}><b style:transform="scaleX({(i < idx ? 100 : i === idx ? (reduced || last || !dur ? 100 : Math.min(100, (elapsed / dur) * 100)) : 0) / 100})"></b></i>
        {/each}
      </div>
      <div class="bar2">
        <span class="mark"><i class="dot"></i>{tr('Obsydyn Wrapped')} {year}</span>
        <span class="count lg-num" aria-hidden="true">{pad2(idx + 1)}<em>/{pad2(cards.length)}</em></span>
        {#if (held || paused) && !last}<span class="ps" transition:fade={{ duration: 200 }} aria-hidden="true"><Icon name="pause" size={22} /></span>{/if}
        <span class="sp"></span>
        {#if !reduced && !last}<button class="lg-pill lg-float round" data-f onclick={() => (paused = !paused)} aria-label={paused ? tr('Play') : tr('Pause')}><Icon name={paused ? 'play' : 'pause'} size={22} /></button>{/if}
        <button class="lg-pill lg-float round" data-f onclick={leave} aria-label={tr('Close')}><Icon name="x" size={22} /></button>
      </div>
    </header>

    <div class="sr" role="status" aria-live="polite">{sr}</div>

    <div class="fg" style:transform="translate3d({reduced ? 0 : mx * 8}px, {reduced ? 0 : my * 5}px, 0)">
      {#key card}
        <section class="card c-{card}" in:swap={{}} out:swap={{ out: true }}>
          {#if card === 'intro'}
            <div class="yr" aria-hidden="true">{year}</div>
            <p class="lead rise" style:--i="0">{tf('A look back, {0}.', w.name)}</p>
            <h1 class="giant rise" style:--i="1">{tf('Your {0}', year)}<br />{tr('in games.')}</h1>
            <p class="small rise" style:--i="3">{w.dated ? tf('Counted from {0} plays Obsydyn saw and {1} trophies.', w.sessions, w.tro.n) : tr('Obsydyn has no dated plays for this year, so this uses your launchers\' totals and your trophies.')}</p>

          {:else if card === 'hours'}
            <p class="lead rise" style:--i="0">{w.dated ? tf('In {0} you played', year) : tr('In total you have played')}</p>
            <div class="num rise" style:--i="1"><span class="n lg-num"><CountUp value={inHours ? Math.round(bigSecs / 3600) : Math.max(1, Math.round(bigSecs / 60))} ms={1900} /></span><span class="u">{inHours ? tr('hours') : tr('minutes')}</span></div>
            {#if bigSecs >= 86400}<p class="line rise" style:--i="3">{tf('That is {0} days without a break.', days1)}</p>{/if}
            {#if w.dated}
              <p class="line dim rise" style:--i="4">{tf('{0} plays on {1} days, {2} on average.', w.sessions, w.days, hrs(w.secs / Math.max(1, w.sessions)))}</p>
            {:else}
              <p class="line dim rise" style:--i="4">{tf('This is not only {0}: launchers do not say when you played.', year)}</p>
            {/if}

          {:else if card === 'top'}
            <div class="podium" class:solo={topG.length < 2}>
              <div class="first">
                <p class="lead rise" style:--i="0">{w.dated ? tf('These {0} took most of your {1}.', topG.length, year) : tf('These {0} have the most hours overall.', topG.length)}</p>
                {#if topG[0]}
                  <h2 class="title rise" style:--i="1">{topG[0].g.title}</h2>
                  <div class="hrs rise lg-num" style:--i="2">{hrs(topG[0].secs)}</div>
                {/if}
              </div>
              {#if topG.length > 1}
                <ol class="rest lg">
                  {#each topG.slice(1) as t, i (t.id)}
                    <li class="rise" style:--i={3 + i}>
                      <span class="rk lg-num">{i + 2}</span>
                      <span class="cov"><Art g={t.g} /></span>
                      <span class="nm"><b>{t.g.title}</b><span class="lg-num">{hrs(t.secs)}</span><span class="meter" aria-hidden="true"><i style:--w="{(t.secs / topG[0].secs) * 100}%"></i></span></span>
                    </li>
                  {/each}
                </ol>
              {/if}
            </div>

          {:else if card === 'month'}
            <p class="lead rise" style:--i="0">{tr('Your biggest month was')}</p>
            <h2 class="giant word rise" style:--i="1" use:fitText={mName(w.bestMonth)}>{mName(w.bestMonth)}</h2>
            <p class="line rise" style:--i="2">{tf('{0}, {1}% of your year.', hrs(w.months[w.bestMonth]), pct(w.months[w.bestMonth] / Math.max(1, w.secs)))}</p>
            <svg class="chart rise" style:--i="3" viewBox="0 0 1640 300" role="img" aria-label={tr('Play time in each month of the year')}>
              <line x1="0" x2="1640" y1="250" y2="250" class="base" />
              {#each w.months as v, m}
                {@const h = v >= 60 ? Math.max(6, (v / maxMonth) * 190) : 0}
                {@const x = m * 137 + 14}
                {#if h}<path class="bar" class:hit={m === w.bestMonth} style:--i={m} d="M{x},250 V{250 - h + 9} Q{x},{250 - h} {x + 9},{250 - h} H{x + 100} Q{x + 109},{250 - h} {x + 109},{250 - h + 9} V250 Z" />{/if}
                {#if m === w.bestMonth}<text class="val" x={x + 54} y={250 - h - 16} text-anchor="middle">{hrs(v)}</text>{/if}
                <text class="tick" class:hit={m === w.bestMonth} x={x + 54} y="284" text-anchor="middle">{mName(m, 'short')}</text>
              {/each}
            </svg>

          {:else if card === 'rhythm'}
            <div class="two">
              <div class="half">
                <p class="lead rise" style:--i="0">{tr('You play most in the')}</p>
                <h2 class="giant word rise" style:--i="1" use:fitText={tr(PARTS[w.bestPart].label)}>{tr(PARTS[w.bestPart].label)}</h2>
                <p class="line rise" style:--i="2">{tf('{0}% of your hours, {1}.', pct(w.parts[w.bestPart].secs / Math.max(1, w.secs)), tr(PARTS[w.bestPart].hours))}</p>
                <ul class="hbars lg">
                  {#each w.parts as p, i}
                    <li class="rise" class:hit={i === w.bestPart} style:--i={3 + i}><span class="l">{tr(PARTS[i].label)}</span><span class="meter" aria-hidden="true"><i style:--w="{(p.secs / maxPart) * 100}%"></i></span><span class="v lg-num">{pct(p.secs / Math.max(1, w.secs))}%</span></li>
                  {/each}
                </ul>
              </div>
              <div class="half">
                <p class="lead rise" style:--i="1">{tr('and your day is')}</p>
                <h2 class="giant word rise" style:--i="2" use:fitText={dName(w.bestDay)}>{dName(w.bestDay)}</h2>
                <p class="line rise" style:--i="3">{tf('{0}% of your hours.', pct(w.weekdays[w.bestDay] / Math.max(1, w.secs)))}</p>
                <svg class="week rise" style:--i="4" viewBox="0 0 560 190" role="img" aria-label={tr('Play time on each day of the week')}>
                  <line x1="0" x2="560" y1="150" y2="150" class="base" />
                  {#each w.weekdays as v, d}
                    {@const h = v >= 60 ? Math.max(5, (v / maxDay) * 120) : 0}
                    {@const x = d * 80 + 10}
                    {#if h}<path class="bar" class:hit={d === w.bestDay} style:--i={d} d="M{x},150 V{150 - h + 7} Q{x},{150 - h} {x + 7},{150 - h} H{x + 47} Q{x + 54},{150 - h} {x + 54},{150 - h + 7} V150 Z" />{/if}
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
              {#if t.h}<span class="n lg-num"><CountUp value={t.h} ms={1700} /></span><span class="u">{tr('h')}</span>{/if}
              <span class="n lg-num"><CountUp value={t.m} ms={1700} /></span><span class="u">{tr('min')}</span>
            </div>
            {#if g}
              <div class="who lg rise" style:--i="3">
                <span class="cov big"><Art {g} /></span>
                <span class="nm"><b>{g.title}</b><span>{dayLong(w.longest.at)}</span></span>
              </div>
            {/if}

          {:else if card === 'library'}
            <div class="two">
              {#if w.newGames.length}
                <div class="half">
                  <div class="num rise" style:--i="0"><span class="n lg-num"><CountUp value={w.newGames.length} ms={1500} /></span></div>
                  <p class="lead rise" style:--i="1">{w.newGames.length === 1 ? tr('new game joined your library') : tr('new games joined your library')}</p>
                  <div class="shelf rise" style:--i="2">{#each w.newGames.slice(0, 5) as id (id)}{@const g = byId(id)}{#if g}<span class="cov tall" title={g.title}><Art {g} /></span>{/if}{/each}</div>
                </div>
              {/if}
              {#if w.finished.length}
                <div class="half">
                  <div class="num rise" style:--i="1"><span class="n lg-num"><CountUp value={w.finished.length} ms={1500} /></span></div>
                  <p class="lead rise" style:--i="2">{w.finished.length === 1 ? tr('game finished, every trophy earned') : tr('games finished, every trophy earned')}</p>
                  <div class="shelf rise" style:--i="3">{#each w.finished.slice(0, 5) as id (id)}{@const g = byId(id)}{#if g}<span class="cov tall" title={g.title}><Art {g} /></span>{/if}{/each}</div>
                </div>
              {/if}
            </div>

          {:else if card === 'trophies'}
            <div class="two">
              <div class="half">
                <p class="lead rise" style:--i="0">{tr('You earned')}</p>
                <div class="num rise" style:--i="1"><span class="n lg-num"><CountUp value={w.tro.n} ms={1900} /></span><span class="u">{w.tro.n === 1 ? tr('trophy') : tr('trophies')}</span></div>
                <ul class="tiers rise" style:--i="3">
                  {#each ['platinum', 'gold', 'silver', 'bronze'] as k}
                    {#if w.tro.tiers[k as 'gold']}<li class="lg-inset"><span class="medal"><TrophyArt tier={k as 'gold'} glyph="star" /></span><b class="lg-num">{w.tro.tiers[k as 'gold']}</b><span>{tr(MORE[k])}</span></li>{/if}
                  {/each}
                </ul>
              </div>
              {#if w.tro.rarest && w.tro.rarest.pct !== null}
                {@const r = w.tro.rarest}
                {@const rp = r.pct ?? 100}
                <div class="half">
                  <p class="lead rise" style:--i="2">{tr('Your rarest one')}</p>
                  <div class="rare lg rise" style:--i="3">
                    <span class="ico">{#if r.icon}<img src={r.icon} alt="" />{:else}<TrophyArt tier={r.tier} glyph="star" />{/if}</span>
                    <span class="nm"><b>{r.name}</b><span>{byId(r.game)?.title ?? ''}</span><em class="lg-num">{tf('Only {0}% of players have it.', rp < 10 ? Math.round(rp * 10) / 10 : Math.round(rp))}</em></span>
                  </div>
                </div>
              {/if}
            </div>

          {:else if card === 'streak'}
            <p class="lead rise" style:--i="0">{tr('Your longest streak')}</p>
            <div class="num rise" style:--i="1"><span class="n lg-num"><CountUp value={w.streak.best} ms={1700} /></span><span class="u">{w.streak.best === 1 ? tr('day') : tr('days')}</span></div>
            <p class="line rise" style:--i="2">{tf('in a row, from {0} to {1}.', day(w.streak.from), day(w.streak.to))}</p>
            <div class="cal rise" style:--i="3" role="img" aria-label={tf('Your {0} as a calendar: {1} days with play', year, w.days)}>
              <svg viewBox="0 -28 {cal.cols * PITCH} {7 * PITCH + 28}" width={cal.cols * PITCH} height={7 * PITCH + 28}>
                {#each cal.months as m}<text class="tick" x={m.x} y="-10">{mName(m.m, 'short')}</text>{/each}
                {#each cal.cells as c (c.i)}
                  <rect class="cell" class:run={c.run} x={c.x} y={c.y} width={CELL} height={CELL} rx="5" style:--d="{Math.floor(c.x / PITCH) * 12}ms" fill={c.lv ? acc : '#ffffff'} fill-opacity={[0.08, 0.3, 0.52, 0.76, 1][c.lv]} />
                {/each}
              </svg>
            </div>
            <p class="line dim rise" style:--i="4">{tf('{0} days with play in {1}.', w.days, year)}</p>

          {:else if card === 'style' && w.style}
            <p class="lead rise" style:--i="0">{tr('Your play style')}</p>
            <div class="styl rise" style:--i="1"><span class="orb"><Icon name={w.style.icon} size={76} sw={1.3} /></span><h2 class="giant word" use:fitText={w.style.title}>{w.style.title}</h2></div>
            <p class="line rise" style:--i="3">{w.style.why}</p>

          {:else if card === 'final'}
            <div class="fin">
              <div class="pic rise" style:--i="0">{#if cardUrl}<img src={cardUrl} alt={tf('Your {0} Wrapped card', year)} /><i class="sheen"></i>{:else}<div class="ghost"><span class="spin"></span></div>{/if}</div>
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

  /* the art: colour wash underneath, the picture on top; text sits on the dark side of the gradient */
  .bgs { position: absolute; inset: 0; overflow: hidden; }
  .bgl { position: absolute; inset: 0; opacity: 0; transition: opacity 1.5s var(--ease); }
  .bgl.on { opacity: 1; }
  .amb { position: absolute; inset: -8%; filter: blur(70px) saturate(1.5) brightness(0.62); transition: transform 1.8s var(--ease); will-change: transform; }
  .pic0 { position: absolute; inset: 0; transition: transform 2.2s var(--ease), opacity 1.4s var(--ease); will-change: transform; opacity: 0.66; }
  .open .pic0 { opacity: 1; }
  .kb { position: absolute; inset: 0; animation: wr-kb 36s ease-in-out infinite alternate; filter: saturate(1.08) contrast(1.04); }
  @keyframes wr-kb { from { transform: scale(1) translate3d(0, 0, 0); } to { transform: scale(1.1) translate3d(-1.5%, -1%, 0); } }
  .amb :global(.art), .pic0 :global(.art), .kb :global(.art) { position: absolute; inset: 0; }
  .tint { position: absolute; inset: 0; background: radial-gradient(90% 80% at 85% 10%, color-mix(in srgb, var(--wa) 30%, transparent), transparent 62%); transition: background 1.4s; mix-blend-mode: screen; opacity: 0.8; }
  .shade { position: absolute; inset: 0; transition: opacity 1s; background:
    linear-gradient(90deg, rgba(5, 6, 11, 0.9) 0%, rgba(5, 6, 11, 0.62) 38%, rgba(5, 6, 11, 0.18) 74%, rgba(5, 6, 11, 0.38) 100%),
    linear-gradient(0deg, rgba(5, 6, 11, 0.94) 0%, rgba(5, 6, 11, 0.4) 26%, transparent 52%),
    linear-gradient(180deg, rgba(5, 6, 11, 0.7), transparent 24%); }
  .wr:not(.open) .shade { background:
    linear-gradient(90deg, rgba(5, 6, 11, 0.88) 0%, rgba(5, 6, 11, 0.66) 50%, rgba(5, 6, 11, 0.5) 100%),
    linear-gradient(0deg, rgba(5, 6, 11, 0.94) 0%, rgba(5, 6, 11, 0.3) 40%, transparent 60%),
    linear-gradient(180deg, rgba(5, 6, 11, 0.7), transparent 24%); }
  .grain { position: absolute; inset: 0; opacity: 0.05; mix-blend-mode: overlay; background-image: url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='200' height='200'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='.9' numOctaves='2' stitchTiles='stitch'/></filter><rect width='200' height='200' filter='url(%23n)'/></svg>"); }
  /* Reduce effects: no blur at all, a plain darkened picture */
  .low .pic0 { filter: brightness(0.7); }
  .low .kb { animation: none; filter: none; }
  .low .tint, .low .grain { display: none; }

  .top { position: absolute; left: 96px; right: 96px; top: 36px; z-index: 6; display: flex; flex-direction: column; gap: 20px; }
  .bars { display: flex; gap: 8px; }
  .seg { flex: 1; height: 4px; border-radius: 2px; background: rgba(255, 255, 255, 0.2); overflow: hidden; transition: background 0.4s; }
  .seg.now { background: rgba(255, 255, 255, 0.3); }
  .seg b { display: block; height: 100%; width: 100%; border-radius: 2px; background: #fff; transform-origin: left; transition: transform 0.08s linear; box-shadow: 0 0 14px rgba(255, 255, 255, 0.5); }
  .bar2 { display: flex; align-items: center; gap: 18px; }
  .mark { display: inline-flex; align-items: center; gap: 12px; font-size: 1.125rem; font-weight: 650; color: rgba(244, 246, 251, 0.86); letter-spacing: 0.01em; }
  .dot { width: 10px; height: 10px; border-radius: 50%; background: var(--wa); box-shadow: 0 0 16px var(--wa); }
  .count { font-size: 1.125rem; font-weight: 700; color: rgba(244, 246, 251, 0.86); letter-spacing: 0.04em; }
  .count em { font-style: normal; font-weight: 520; color: rgba(244, 246, 251, 0.55); margin-left: 6px; }
  .ps { display: inline-flex; color: rgba(244, 246, 251, 0.9); }
  .sp { flex: 1; }
  .lg-pill.round { width: 56px; height: 56px; padding: 0; justify-content: center; }

  .fg { position: absolute; inset: 0; z-index: 3; transition: transform 1.2s var(--ease); }
  .card { position: absolute; left: 140px; right: 140px; top: 140px; bottom: 120px; display: flex; flex-direction: column; justify-content: center; gap: 14px; text-shadow: 0 2px 30px rgba(0, 0, 0, 0.45); }
  .rise { animation: wr-rise 1.1s calc(var(--i, 0) * 110ms + 420ms) var(--ease) both; }
  @keyframes wr-rise { from { opacity: 0; transform: translateY(40px); filter: blur(10px); } to { opacity: 1; transform: none; filter: none; } }
  .low .rise { animation-name: wr-rise-low; }
  @keyframes wr-rise-low { from { opacity: 0; transform: translateY(24px); } to { opacity: 1; transform: none; } }

  .lead { font-size: 2.5rem; font-weight: 520; color: rgba(244, 246, 251, 0.9); letter-spacing: -0.015em; line-height: 1.15; max-width: 1300px; text-wrap: balance; }
  .giant { font-size: 8.6rem; font-weight: 800; letter-spacing: -0.045em; line-height: 0.98; text-wrap: balance; }
  .giant.word { font-size: 11rem; display: block; max-width: 100%; white-space: nowrap; line-height: 1.04; text-wrap: nowrap; }
  .num { display: flex; align-items: baseline; gap: 24px; line-height: 0.8; flex-wrap: nowrap; }
  .num .n { font-size: 24rem; font-weight: 800; letter-spacing: -0.06em; line-height: 0.8; padding-right: 0.04em;
    background: linear-gradient(180deg, #fff 18%, color-mix(in srgb, var(--wa) 42%, #fff) 100%); -webkit-background-clip: text; background-clip: text; color: transparent; text-shadow: none;
    filter: drop-shadow(0 18px 60px color-mix(in srgb, var(--wa) 42%, transparent)) drop-shadow(0 2px 24px rgba(0, 0, 0, 0.5)); }
  .low .num .n { filter: none; }
  .num .u { font-size: 3.6rem; font-weight: 650; color: var(--wa); letter-spacing: -0.02em; margin-right: 22px; }
  .head { font-size: 3.6rem; font-weight: 760; letter-spacing: -0.03em; line-height: 1.08; max-width: 1200px; text-wrap: balance; }
  .line { font-size: 1.9rem; font-weight: 480; color: rgba(244, 246, 251, 0.92); max-width: 1100px; line-height: 1.35; }
  .dim { color: rgba(244, 246, 251, 0.74); }
  .small { font-size: 1.375rem; color: rgba(244, 246, 251, 0.78); max-width: 900px; margin-top: 18px; line-height: 1.4; }
  .note { position: absolute; left: 0; bottom: -58px; font-size: 1.25rem; line-height: 1.3; color: rgba(244, 246, 251, 0.82); max-width: 1020px; text-shadow: 0 1px 14px rgba(0, 0, 0, 0.8); }

  /* intro: the year, outlined, huge and quiet behind the words */
  .yr { position: absolute; right: -10px; bottom: -40px; font-size: 28rem; font-weight: 800; letter-spacing: -0.07em; line-height: 0.8; color: transparent; -webkit-text-stroke: 2px rgba(255, 255, 255, 0.22); pointer-events: none; animation: wr-yr 2.4s 0.5s var(--ease) both; }
  @keyframes wr-yr { from { opacity: 0; transform: translateX(80px); } to { opacity: 1; transform: none; } }
  .c-intro .giant { margin-top: 6px; }
  .c-intro .small { max-width: 640px; }

  /* top: the first game is the card, the rest sit in one glass panel */
  .podium { display: grid; grid-template-columns: minmax(0, 1fr) 640px; gap: 90px; align-items: center; }
  .podium.solo { grid-template-columns: minmax(0, 1fr); }
  .first { display: flex; flex-direction: column; gap: 22px; min-width: 0; }
  .title { font-size: 7.2rem; font-weight: 800; letter-spacing: -0.045em; line-height: 1.02; overflow-wrap: anywhere; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 3; line-clamp: 3; overflow: hidden; padding-bottom: 0.06em; }
  .hrs { font-size: 3.4rem; font-weight: 700; color: var(--wa); letter-spacing: -0.025em; }
  .rest { list-style: none; display: flex; flex-direction: column; gap: 6px; padding: 30px 34px; --lg-r: 44px; }
  .rest li { display: grid; grid-template-columns: 44px 100px minmax(0, 1fr); gap: 22px; align-items: center; padding: 8px 0; }
  .rk { font-size: 2.2rem; font-weight: 800; color: rgba(244, 246, 251, 0.5); text-align: center; }
  .cov { position: relative; display: block; width: 100px; height: 100px; border-radius: 28px; overflow: hidden; box-shadow: 0 18px 44px rgba(0, 0, 0, 0.55), inset 0 0 0 1.5px rgba(255, 255, 255, 0.24); flex: none; }
  .cov.big { width: 128px; height: 128px; border-radius: 34px; }
  .cov.tall { width: 150px; height: 225px; border-radius: 26px; }
  .nm { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
  .nm b { font-size: 1.75rem; font-weight: 700; letter-spacing: -0.015em; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .nm span { font-size: 1.375rem; color: rgba(244, 246, 251, 0.78); font-weight: 520; }
  .meter { display: block; height: 8px; border-radius: 4px; background: rgba(255, 255, 255, 0.14); overflow: hidden; margin-top: 4px; }
  .nm span.meter { margin-top: 6px; }
  .meter i { display: block; height: 100%; width: var(--w); border-radius: 4px; background: rgba(255, 255, 255, 0.72); transform-origin: left; animation: wr-grow 1.3s calc(var(--i, 0) * 110ms + 900ms) var(--ease) both; }
  .hit .meter i { background: var(--wa); box-shadow: 0 0 18px color-mix(in srgb, var(--wa) 60%, transparent); }
  @keyframes wr-grow { from { transform: scaleX(0); } to { transform: none; } }

  /* charts: thin, flat on the baseline, the one that matters in the accent */
  .chart { width: 1640px; height: 300px; margin-top: 30px; overflow: visible; }
  .week { width: 100%; max-width: 700px; height: auto; aspect-ratio: 560 / 190; margin-top: 22px; overflow: visible; }
  .base { stroke: rgba(255, 255, 255, 0.24); stroke-width: 1.5; }
  .bar { fill: rgba(255, 255, 255, 0.3); transform-box: fill-box; transform-origin: bottom; animation: wr-up 1s calc(var(--i, 0) * 60ms + 1000ms) var(--ease) both; }
  .bar.hit { fill: var(--wa); filter: drop-shadow(0 0 22px color-mix(in srgb, var(--wa) 60%, transparent)); }
  .low .bar.hit { filter: none; }
  @keyframes wr-up { from { transform: scaleY(0); } to { transform: none; } }
  .tick { fill: rgba(244, 246, 251, 0.74); font-size: 23px; font-weight: 560; }
  .tick.hit { fill: #fff; font-weight: 750; }
  .val { fill: #fff; font-size: 32px; font-weight: 750; }

  .two { display: grid; grid-template-columns: 1fr 1fr; gap: 90px; align-items: start; }
  .half { display: flex; flex-direction: column; gap: 14px; min-width: 0; }
  .half .giant.word { font-size: 8.6rem; }
  .half .num .n { font-size: 17rem; }
  .hbars { list-style: none; display: flex; flex-direction: column; gap: 4px; margin-top: 18px; max-width: 640px; padding: 22px 30px; --lg-r: 38px; }
  .hbars li { display: grid; grid-template-columns: 190px 1fr 80px; gap: 18px; align-items: center; font-size: 1.5rem; color: rgba(244, 246, 251, 0.8); padding: 8px 0; }
  .hbars li > .l { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .hbars .meter { margin-top: 0; }
  .hbars li.hit { color: #fff; font-weight: 700; }
  .hbars .v { text-align: right; }

  .who { display: inline-flex; align-self: flex-start; align-items: center; gap: 28px; margin-top: 34px; padding: 20px 40px 20px 20px; --lg-r: 52px; max-width: 100%; }
  .who .nm { min-width: 0; }
  .who .nm b { font-size: 2.2rem; }
  .shelf { display: flex; gap: 16px; margin-top: 24px; flex-wrap: nowrap; }
  .shelf .cov { box-shadow: 0 24px 50px rgba(0, 0, 0, 0.6), inset 0 0 0 1.5px rgba(255, 255, 255, 0.24); }
  .shelf .cov:nth-child(odd) { transform: translateY(14px); }
  .tiers { list-style: none; display: flex; gap: 10px; margin-top: 30px; flex-wrap: wrap; }
  .tiers li { display: flex; align-items: center; gap: 10px; font-size: 1.2rem; color: rgba(244, 246, 251, 0.84); padding: 8px 18px 8px 8px; --lg-r: 34px; }
  .tiers b { font-size: 2.1rem; font-weight: 800; color: #fff; }
  .medal { width: 44px; height: 44px; border-radius: 18px; overflow: hidden; display: block; box-shadow: 0 10px 26px rgba(0, 0, 0, 0.5); }
  .rare { display: flex; gap: 30px; align-items: center; margin-top: 14px; padding: 28px 40px 28px 28px; --lg-r: 52px; }
  .rare .ico { width: 150px; height: 150px; border-radius: 40px; overflow: hidden; flex: none; box-shadow: 0 24px 60px rgba(0, 0, 0, 0.55), inset 0 0 0 1.5px rgba(255, 255, 255, 0.26); background: rgba(0, 0, 0, 0.3); display: block; }
  .rare .ico img { width: 100%; height: 100%; object-fit: cover; display: block; }
  .rare .nm b { font-size: 2.2rem; white-space: normal; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; line-clamp: 2; overflow: hidden; line-height: 1.12; }
  .rare .nm > span { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .rare em { font-style: normal; color: var(--wa); font-size: 1.375rem; font-weight: 650; margin-top: 6px; }

  .cal { margin-top: 26px; }
  .cal svg { display: block; overflow: visible; max-width: 100%; }
  .cell { animation: wr-cell 0.7s calc(var(--d) + 1000ms) var(--ease) both; }
  .cell.run { stroke: rgba(255, 255, 255, 0.95); stroke-width: 1.8; }
  @keyframes wr-cell { from { opacity: 0; } to { opacity: 1; } }

  .styl { display: flex; align-items: center; gap: 52px; min-width: 0; }
  .styl .giant { min-width: 0; flex: 1; font-size: 11rem; }
  .orb { width: 200px; height: 200px; border-radius: 50%; display: grid; place-items: center; flex: none; background: radial-gradient(120% 120% at 30% 15%, rgba(255, 255, 255, 0.3), rgba(255, 255, 255, 0.04)); box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.5), 0 0 120px color-mix(in srgb, var(--wa) 50%, transparent), 0 24px 60px rgba(0, 0, 0, 0.45); }

  .fin { display: grid; grid-template-columns: auto 1fr; gap: 110px; align-items: center; height: 100%; }
  .pic { position: relative; height: 800px; aspect-ratio: 4 / 5; border-radius: 48px; overflow: hidden; box-shadow: 0 50px 120px -20px rgba(0, 0, 0, 0.8), 0 0 150px color-mix(in srgb, var(--wa) 34%, transparent), inset 0 0 0 1.5px rgba(255, 255, 255, 0.25); background: rgba(0, 0, 0, 0.35); }
  .pic img { width: 100%; height: 100%; display: block; }
  .sheen { position: absolute; inset: 0; background: linear-gradient(105deg, transparent 38%, rgba(255, 255, 255, 0.16) 50%, transparent 62%); transform: translateX(-120%); animation: wr-sheen 2.2s 1.4s var(--ease) both; pointer-events: none; }
  @keyframes wr-sheen { to { transform: translateX(120%); } }
  .ghost { width: 100%; height: 100%; display: grid; place-items: center; }
  .side { display: flex; flex-direction: column; gap: 22px; max-width: 640px; }
  .acts { display: flex; flex-wrap: wrap; gap: 14px; margin-top: 14px; }
  .qrbox { width: 330px; height: 330px; border-radius: 34px; background: #fff; padding: 20px; box-shadow: 0 0 0 10px rgba(255, 255, 255, 0.07), 0 0 90px color-mix(in srgb, var(--wa) 35%, transparent); }
  .qrbox :global(svg) { width: 100%; height: 100%; display: block; }
  .lg-pill[disabled] { opacity: 0.5; pointer-events: none; }

  .stage { position: absolute; inset: 0; z-index: 2; background: transparent; cursor: pointer; }
  .stage:focus { box-shadow: none; }
  .hint { position: absolute; right: 96px; bottom: 34px; max-width: 700px; text-align: right; z-index: 5; font-size: 1.1875rem; line-height: 1.3; color: rgba(244, 246, 251, 0.78); pointer-events: none; text-shadow: 0 1px 14px rgba(0, 0, 0, 0.8); }
  .sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }

  .wait, .empty { position: absolute; inset: 0; z-index: 4; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 22px; text-align: center; font-size: 1.5rem; color: rgba(244, 246, 251, 0.85); }
  .empty p { max-width: 720px; line-height: 1.45; }
  .empty .word { font-size: 4.2rem; font-weight: 780; letter-spacing: -0.03em; color: #fff; max-width: 1100px; }
  .spin { width: 40px; height: 40px; border-radius: 50%; border: 3px solid rgba(255, 255, 255, 0.2); border-top-color: #fff; animation: wr-spin 0.9s linear infinite; display: inline-block; }
  @keyframes wr-spin { to { transform: rotate(360deg); } }

  /* calm motion: everything stands still, cards just change */
  .calm .rise, .calm .meter i, .calm .bar, .calm .cell, .calm .yr, .calm .sheen, .calm .kb { animation: none; }
  .calm .sheen { display: none; }
  .calm .bgl, .calm .fg, .calm .pic0, .calm .amb { transition: opacity 0.2s; }
  .calm .spin { animation-duration: 3s; }
  :global([data-motion='reduced']) .wr .rise, :global([data-motion='reduced']) .wr .meter i, :global([data-motion='reduced']) .wr .bar, :global([data-motion='reduced']) .wr .cell, :global([data-motion='reduced']) .wr .yr, :global([data-motion='reduced']) .wr .kb { animation: none; }
  :global([data-motion='reduced']) .wr .sheen { display: none; }
  :global([data-motion='reduced']) .wr .bgl, :global([data-motion='reduced']) .wr .fg, :global([data-motion='reduced']) .wr .pic0, :global([data-motion='reduced']) .wr .amb { transition: opacity 0.2s; }
  @media (prefers-reduced-motion: reduce) { .rise, .meter i, .bar, .cell, .yr, .kb { animation: none; } .sheen { display: none; } .bgl, .fg, .pic0, .amb { transition: opacity 0.2s; } }
</style>
