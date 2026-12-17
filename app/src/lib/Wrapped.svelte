<script lang="ts">
  // Obsydyn Wrapped: your year in games as a full-screen show. Right or A for the next card, Left or B for the one
  // before, and the show moves on by itself with a progress bar on top, like stories do. Hold to pause. The top
  // bars jump to a card. The covers of your games are one set of objects that move from card to card (the lead cover
  // of the opening shrinks to a tile, then steps onto the podium); each card takes its light from the picture of the
  // game it is about. The last card is a picture to keep: saved in Pictures/Obsydyn, or sent to a phone with a QR code.
  // Everything is laid out in a 1920 wide design space that is scaled to the screen, and only transform and opacity move.
  import { onMount, tick } from 'svelte'
  import { fade } from 'svelte/transition'
  import Icon from './Icon.svelte'
  import Art from './Art.svelte'
  import TrophyArt from './TrophyArt.svelte'
  import WrapOdo from './WrapOdo.svelte'
  import WrapLights from './WrapLights.svelte'
  import WrapRing from './WrapRing.svelte'
  import WrapNight from './WrapNight.svelte'
  import WrapWave from './WrapWave.svelte'
  import { app, byId, closeOv, pv, toast } from './state.svelte'
  import { backHandlers, focusFirst } from './nav'
  import { tr, tf, locale } from './lang.svelte'
  import { fxLow } from './fxlevel.svelte'
  import { wrapped, buildWrapped, accentOf, hm, loadWrappedData, PARTS, type CardId } from './wrapdata.svelte'
  import { hrs, fmt, count, unit, tn, bigTime, clock } from './wrapfmt'
  import { renderCard } from './wrappedcard'
  import { api, type ShareInfo } from './api'
  import { sfx } from './sfx'
  import type { Game } from './types'

  let share = $state<ShareInfo | null>(null), left = $state(0)
  let ready = $state(false)
  onMount(() => { loadWrappedData().finally(() => (ready = true)) })
  const year = $derived(wrapped.year)
  const w = $derived(ready ? buildWrapped(year) : null)

  // ---- motion preferences: the app's Reduce motion, the system's, and Reduce effects (blur and glass) ----
  const reduced = typeof document !== 'undefined' && (pv('reduce_motion', 'false') === 'true' || matchMedia('(prefers-reduced-motion: reduce)').matches)
  const lowFx = $derived(reduced || fxLow())

  // ---- the design space: 1920 wide, as tall as the screen's shape asks (1000 to 1200), scaled to fit ----
  let vw = $state(1920), vh = $state(1080)
  const Hd = $derived(Math.round(Math.min(1200, Math.max(1000, (1920 * vh) / Math.max(1, vw)))))
  const sc = $derived(Math.min(vw / 1920, vh / Hd))

  // ---- the show ----
  let idx = $state(0), dir = $state(1)
  const cards = $derived(w?.cards ?? [])
  const card = $derived<CardId>(cards[Math.min(idx, Math.max(0, cards.length - 1))] ?? 'intro')
  const last = $derived(!!w && idx >= cards.length - 1)
  const LEN: Record<CardId, number> = { intro: 5600, hours: 8200, firsts: 6200, month: 8000, rhythm: 8200, week: 6800, longest: 8200, streak: 8200, library: 7000, trophies: 8200, launchers: 7500, genres: 6800, top: 10500, style: 7500, final: 0 }
  let held = $state(false), paused = $state(false), hint = $state(true)
  const hiddenTab = $state({ v: false })
  const auto = $derived(!reduced && !paused && !held && !last && !share && !hiddenTab.v)
  const dur = $derived(LEN[card])

  function go(to: number) {
    if (!w) return
    const n = Math.max(0, Math.min(cards.length - 1, to))
    if (n === idx) return
    dir = n > idx ? 1 : -1
    idx = n
  }
  const next = () => { if (last) return; sfx('move'); hint = false; go(idx + 1) }
  const prev = () => { if (idx === 0) return; sfx('move'); hint = false; go(idx - 1) }
  const jump = (i: number) => { if (i === idx) return; sfx('move'); hint = false; go(i) }
  function leave() { closeOv('wrapped') }
  function back() {
    if (share) { share = null; return }
    if (idx > 0) { prev(); return }
    leave()
  }
  onMount(() => {
    const vis = () => (hiddenTab.v = document.hidden)
    document.addEventListener('visibilitychange', vis)
    const h = setTimeout(() => (hint = false), 7000)
    backHandlers.wrapped = back
    return () => { clearTimeout(h); document.removeEventListener('visibilitychange', vis); delete backHandlers.wrapped }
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
  $effect(() => { ready; w; last; tick().then(() => setTimeout(() => focusFirst(last ? '[data-default]' : '.wr .stage'), 60)) })

  // ---- the games behind each card ----
  const topG = $derived((w?.top ?? []).map(t => ({ ...t, g: byId(t.id)! })).filter(t => t.g))
  const lead = $derived(topG[0]?.g)
  const turn = (n: number) => topG[n % Math.max(1, topG.length)]?.g ?? lead
  /** The game a card is about: its light and its picture. */
  function gameFor(c: CardId): Game | undefined {
    if (!w) return lead
    const by = (id?: string) => (id ? byId(id) : undefined)
    switch (c) {
      case 'firsts': return by(w.first?.game) ?? lead
      case 'month': return by(w.monthLead[w.bestMonth]) ?? turn(1)
      case 'rhythm': return by(w.partLead) ?? turn(2)
      case 'week': return turn(1)
      case 'longest': return by(w.longest?.game) ?? lead
      case 'streak': return by(w.streak.lead) ?? turn(3)
      case 'library': return by(w.started[0] ?? w.newGames[0]) ?? lead
      case 'trophies': return by(w.tro.rarest?.game ?? w.tro.lead) ?? lead
      case 'launchers': return by(w.launchers[0]?.lead) ?? lead
      case 'genres': return by(w.genres[0]?.lead) ?? lead
      case 'style': return turn(2)
      default: return lead
    }
  }
  /** Cards with a game as the idea show its picture openly; the ones with numbers to read keep it quieter. */
  const OPEN: CardId[] = ['intro', 'firsts', 'longest', 'library', 'top', 'final', 'launchers']
  /** The game behind each card: its own, but never the same one two cards in a row when the year has others. */
  const bgOf = $derived.by(() => {
    const out: Record<string, Game | undefined> = {}
    let prevId = ''
    const subject: CardId[] = ['firsts', 'longest', 'library', 'trophies', 'top', 'intro']
    cards.forEach((c, i) => {
      let g = gameFor(c)
      if (g && g.id === prevId && !subject.includes(c)) {
        const alt = topG.map(t => t.g).filter(x => x.id !== prevId && x.id !== gameFor(cards[i + 1])?.id)
        g = alt[i % Math.max(1, alt.length)] ?? alt[0] ?? g
      }
      out[c] = g; prevId = g?.id ?? ''
    })
    return out
  })
  const bgGames = $derived.by(() => { const m = new Map<string, Game>(); for (const c of cards) { const g = bgOf[c]; if (g) m.set(g.id, g) } return [...m.values()] })
  const cur = $derived(bgOf[card])
  const acc = $derived(accentOf(cur))
  const open = $derived(OPEN.includes(card))
  let mx = $state(0), my = $state(0)
  function moved(e: PointerEvent) { if (reduced || e.pointerType === 'touch') return; mx = (e.clientX / window.innerWidth - 0.5) * 2; my = (e.clientY / window.innerHeight - 0.5) * 2 }

  // ---- the covers: one set of objects that move from card to card (x, y: centre in the design space; w: width; r: turn) ----
  type Pc = { x: number; y: number; w: number; r: number; z: number }
  function layout(c: CardId): Record<string, Pc> {
    const o: Record<string, Pc> = {}
    if (!w) return o
    const cy = Hd / 2
    const g = (n: number) => topG[n]?.g
    switch (c) {
      case 'intro':
        if (g(0)) o[g(0)!.id] = { x: 1400, y: cy + 10, w: 420, r: -3, z: 3 }
        if (g(1)) o[g(1)!.id] = { x: 1090, y: cy + 100, w: 300, r: -9, z: 2 }
        if (g(2)) o[g(2)!.id] = { x: 1730, y: cy + 100, w: 300, r: 8, z: 2 }
        break
      case 'hours': if (g(0)) o[g(0)!.id] = { x: 1700, y: 320, w: 190, r: 0, z: 3 }; break
      case 'firsts': { const f = byId(w.first?.game ?? ''); if (f) o[f.id] = { x: 520, y: cy, w: 400, r: -3, z: 3 } } break
      case 'longest': { const f = byId(w.longest?.game ?? ''); if (f) o[f.id] = { x: 1700, y: 290, w: 200, r: 0, z: 3 } } break
      case 'library': {
        const ids = (w.started.length ? w.started : w.newGames).filter(i => byId(i)).slice(0, 5)
        const n = ids.length
        ids.forEach((id, i) => { const k = i - (n - 1) / 2; o[id] = { x: 1330 + k * 190, y: cy + 20 + Math.abs(k) * 22, w: 270, r: k * 7, z: 9 - Math.round(Math.abs(k) * 2) } })
        break
      }
      case 'top':
        if (g(0)) o[g(0)!.id] = { x: 1330, y: cy - 20, w: 370, r: 0, z: 3 }
        if (g(1)) o[g(1)!.id] = { x: 990, y: cy + 50, w: 270, r: -6, z: 2 }
        if (g(2)) o[g(2)!.id] = { x: 1700, y: cy + 55, w: 270, r: 6, z: 2 }
        break
    }
    return o
  }
  const cardPcs = $derived(layout(card))
  // every game that ever stands on a cover, with the place it first appears (so it does not fly in from nowhere)
  const lastPc = new Map<string, Pc & { o: number }>()
  const pcGames = $derived.by(() => {
    const m = new Map<string, Game>()
    for (const c of cards) for (const id of Object.keys(layout(c))) { const g = byId(id); if (g) m.set(id, g) }
    return [...m.values()]
  })
  const pcStyle = (id: string) => {
    const p = cardPcs[id]
    if (p) { lastPc.set(id, { ...p, o: 1 }); return p && { ...p, o: 1 } }
    let l = lastPc.get(id)
    if (!l) { for (const c of cards) { const q = layout(c)[id]; if (q) { l = { ...q, o: 0 }; break } } }
    l = l ?? { x: 960, y: Hd / 2, w: 300, r: 0, z: 1, o: 0 }
    lastPc.set(id, { ...l, o: 0 })
    return { ...l, o: 0 }
  }

  // the next two cards' pictures are loaded and decoded while the current card shows, so a card change never waits for a decode
  const warm = new Set<HTMLImageElement>()
  $effect(() => {
    if (!w) return
    const ids = new Set<string>()
    for (const c of [cards[idx + 1], cards[idx + 2]]) if (c) { for (const id of Object.keys(layout(c))) ids.add(id); const b = bgOf[c]; if (b) ids.add(b.id) }
    for (const id of ids) {
      const g = byId(id)
      for (const u of [g?.img?.tile, g?.img?.hero]) {
        if (!u) continue
        const im = new Image(); im.decoding = 'async'; im.src = u; warm.add(im)
        im.decode?.().catch(() => {}).finally(() => { if (warm.size > 40) warm.delete(im) })
      }
    }
  })

  // ---- words and numbers ----
  const mName = (m: number, f: 'long' | 'short' = 'long') => new Date(year, m, 1).toLocaleDateString(locale(), { month: f })
  const dName = (d: number, f: 'long' | 'short' | 'narrow' = 'long') => new Date(2024, 0, 1 + d).toLocaleDateString(locale(), { weekday: f })
  const day = (t: number) => new Date(t * 1000).toLocaleDateString(locale(), { day: 'numeric', month: 'long' })
  const dayLong = (t: number) => new Date(t * 1000).toLocaleDateString(locale(), { weekday: 'long', day: 'numeric', month: 'long' })
  const pct = (x: number) => fmt(Math.min(100, Math.round(x * 100)))
  const pad2 = (n: number) => String(n).padStart(2, '0')
  const bigSecs = $derived(w ? (w.dated ? w.secs : w.allTime) : 0)
  const big = $derived(bigTime(bigSecs))
  const days1 = $derived(Math.round((bigSecs / 86400) * 10) / 10)
  const maxMonth = $derived(Math.max(1, ...(w?.months ?? [1])))
  const maxDay = $derived(Math.max(1, ...(w?.weekdays ?? [1])))
  const MORE: Record<string, string> = { platinum: 'Platinum', gold: 'Gold', silver: 'Silver', bronze: 'Bronze' }
  const LAUNCHER: Record<string, string> = { steam: 'Steam', epic: 'Epic Games', gog: 'GOG', xbox: 'Xbox', lutris: 'Lutris', minecraft: 'Minecraft', emulator: 'Emulators', recomp: 'Recompiled games', app: 'Apps', native: 'Other games' }
  const launcherName = (s: string) => (LAUNCHER[s] ? tr(LAUNCHER[s]) : s)
  const avgSes = $derived(w ? w.secs / Math.max(1, w.sessions) : 0)
  const vsPrev = $derived.by(() => {
    if (!w?.prev) return ''
    const d = Math.round(((w.secs - w.prev.secs) / w.prev.secs) * 100)
    return Math.abs(d) < 3 ? tf('About the same as in {0}.', w.prev.year) : tf('{0} compared with {1}.', (d > 0 ? '+' : '−') + fmt(Math.abs(d)) + ' %', w.prev.year)
  })
  const rarePct = (p: number) => fmt(p < 10 ? Math.round(p * 10) / 10 : Math.round(p), p < 10 ? 1 : 0)
  const monthG = $derived(w ? byId(w.monthLead[w.bestMonth] ?? '') : undefined)
  const dayMax = $derived(w ? Math.max(1, ...w.weekdays) : 1)
  const startedN = $derived(w?.started.length ?? 0)
  const joinedN = $derived(w?.newGames.length ?? 0)
  const libN = $derived(startedN || joinedN)
  /** The games of the library card: the number, the sentence, the covers and the names are always these same ones. */
  const libIds = $derived((w ? (startedN ? w.started : w.newGames) : []).filter(i => byId(i)))
  /** A long title cut at a word for the places that only list it. */
  const cut = (s: string, n = 26) => (s.length <= n ? s : s.slice(0, n).replace(/\s+\S*$/, '') + '…')
  const names = (ids: string[], n = 3) => ids.map(i => byId(i)?.title).filter(Boolean).slice(0, n).join(', ')

  /** A word or title that is set on one line shrinks until it fits its box, so a long German word never runs out of the card. */
  function fitText(node: HTMLElement, _dep?: unknown) {
    let alive = true
    const run = () => {
      if (!alive) return
      node.style.fontSize = ''
      let px = parseFloat(getComputedStyle(node).fontSize) || 0
      const min = px * 0.4
      for (let n = 0; (node.scrollWidth > node.clientWidth + 1 || node.scrollHeight > node.clientHeight + 1) && px > min && n < 40; n++) { px *= 0.94; node.style.fontSize = px + 'px' }
    }
    run()
    document.fonts?.ready.then(run)
    return { update: run, destroy() { alive = false } }
  }

  /** The card change: the old card fades, the new one is there a moment later; only opacity moves. */
  function swap(_: Element, o: { out?: boolean }) {
    if (reduced) return { duration: o.out ? 80 : 140, css: (t: number) => `opacity:${t}` }
    return { duration: o.out ? 420 : 700, delay: o.out ? 0 : 300, css: (t: number) => `opacity:${o.out ? t * t : t}` }
  }

  /** What each card counted: said plainly so no number looks more certain than it is. */
  function note(c: CardId): string {
    if (!w) return ''
    const dated = tf('Counted from the {0} plays Obsydyn saw in {1}.', w.sessions, year)
    const launcher = w.basis === 'dated' ? dated
      : w.basis === 'all' ? tr('Your launchers keep a total, not dates, so this is all-time.')
      : w.since && w.until ? tf('Your launchers keep totals, not dates. Counted from {0} to {1}, the days Obsydyn saved their totals.', day(w.since), day(w.until))
      : w.since ? tf('Your launchers keep totals, not dates. Obsydyn saved their totals on {0}, and this is counted since then.', day(w.since))
      : w.until ? tf('Your launchers keep totals, not dates. Counted until {0}, when Obsydyn saved their totals.', day(w.until))
      : tr('Your launchers keep totals, not dates. Obsydyn saved their totals when the year began, and this is the difference.')
    switch (c) {
      case 'hours': case 'top': return launcher
      case 'firsts': case 'month': case 'rhythm': case 'week': case 'longest': case 'launchers': case 'genres': return dated
      case 'library': return tf('New: first seen by Obsydyn in {0}. Played first: no hours from an earlier year.', year)
      case 'trophies': return tr('Trophy dates come from Steam, your other stores and Obsydyn.')
      case 'streak': return tr('A day counts when you played at least a minute.')
      case 'style': return tr('Simple rules on your own numbers. Nothing is guessed.')
      default: return ''
    }
  }
  const sr = $derived(
    !w ? '' : card === 'intro' ? tf('Your {0} in games', year)
    : card === 'hours' ? tf('{0} played', hrs(bigSecs))
    : card === 'firsts' ? tf('Your year began with {0}', byId(w.first?.game ?? '')?.title ?? '')
    : card === 'top' ? tr('Your top games') + ': ' + topG.map(t => t.g.title).join(', ')
    : card === 'month' ? tf('Most played month: {0}', mName(w.bestMonth))
    : card === 'rhythm' ? tr('You play most in the') + ' ' + tr(PARTS[w.bestPart]?.label ?? '')
    : card === 'week' ? tf('Your favourite day: {0}', dName(w.bestDay))
    : card === 'longest' ? tf('Longest session: {0}', hrs(w.longest?.secs ?? 0))
    : card === 'library' ? tf('{0} new games, {1} played first', joinedN, startedN)
    : card === 'trophies' ? tf('{0} trophies', w.tro.n)
    : card === 'streak' ? tf('Longest streak: {0} days', w.streak.best)
    : card === 'launchers' ? w.launchers.map(l => launcherName(l.src) + ' ' + pct(l.share) + '%').join(', ')
    : card === 'genres' ? w.genres.map(g => g.name).join(', ')
    : card === 'style' ? (w.style?.title ?? '')
    : tr('Your Wrapped card'))

  // ---- the last card ----
  let cardUrl = $state(''), saved = $state(''), saving = $state(false)
  // drawn once the numbers are there, so it is ready when the show gets to it
  let drawn = ''
  $effect(() => {
    if (!w) return
    const key = w.year + ':' + w.secs + ':' + w.basis + ':' + w.allTime + ':' + w.since + ':' + w.tro.n + ':' + acc + ':' + locale() + ':' + w.top.map(t => t.id).join(',')
    if (drawn === key) return
    drawn = key
    renderCard(w, accentOf(lead)).then(u => { if (drawn === key) cardUrl = u }).catch(() => { drawn = ''; cardUrl = '' })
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
  const barName = (c: CardId, i: number) => tf('Card {0} of {1}', i + 1, cards.length)
</script>

<svelte:window onpointermove={moved} />

<div class="wr" class:low={lowFx} class:calm={reduced} class:open data-ov bind:clientWidth={vw} bind:clientHeight={vh} style:--wa={acc} style:--ac={acc} style:--ac2="color-mix(in srgb, {acc} 55%, #fff)" role="dialog" aria-label={tf('Your {0} in games', year)}>
  <!-- the art of the games: a soft wash of its colour (a tiny picture, blown up), and the picture itself, full-bleed, drifting slowly -->
  <div class="bgs" aria-hidden="true">
    {#each bgGames as g (g.id)}
      <div class="bgl" class:on={cur?.id === g.id}>
        {#if !lowFx}<div class="amb" style:transform="translate3d({reduced ? 0 : -mx * 20}px, {reduced ? 0 : -my * 12}px, 0) scale(1.3)"><div class="ambin"><Art {g} full /></div></div>{/if}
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
    <div class="world" style:width="1920px" style:height="{Hd}px" style:--cy="{Hd / 2}px" style:transform="translate3d(-50%, -50%, 0) scale({sc})">
      <!-- the top: progress (each bar jumps to its card), and the controls -->
      <header class="top">
        <div class="bars">
          {#each cards as c, i}
            <button class="seg" data-f tabindex="-1" aria-label={barName(c, i)} onclick={() => jump(i)}>
              <i class="trk"><b class:run={i === idx && !last && !reduced && !!dur} class:full={i < idx || (i === idx && (last || reduced || !dur))} style:animation-duration="{dur}ms" style:animation-play-state={auto ? 'running' : 'paused'} onanimationend={() => { if (i === idx && auto) go(idx + 1) }}></b></i>
            </button>
          {/each}
        </div>
        <div class="bar2">
          <span class="mark"><i class="dot"></i>{tr('Obsydyn Wrapped')} {year}</span>
          <span class="count lg-num" aria-hidden="true">{pad2(idx + 1)}<em>/{pad2(cards.length)}</em></span>
          {#if (held || paused) && !last}<span class="ps" transition:fade={{ duration: 200 }}>{tr('Paused')}</span>{/if}
          <span class="sp"></span>
          {#if !reduced && !last}<button class="lg-pill lg-float round" data-f onclick={() => (paused = !paused)} aria-label={paused ? tr('Play') : tr('Pause')}><Icon name={paused ? 'play' : 'pause'} size={26} /></button>{/if}
          <button class="lg-pill lg-float round" data-f onclick={leave} aria-label={tr('Close')}><Icon name="x" size={26} /></button>
        </div>
      </header>

      <div class="sr" role="status" aria-live="polite">{sr}</div>

      <!-- the objects of the show: the year as an outlined number behind, and the covers that move from card to card -->
      <div class="pcs" aria-hidden="true" style:transform="translate3d({reduced ? 0 : mx * 12}px, {reduced ? 0 : my * 8}px, 0)">
        {#if card === 'intro'}<div class="yr" transition:fade={{ duration: reduced ? 80 : 700 }}>{year}</div>{/if}
        {#each pcGames as g (g.id)}
          {@const p = pcStyle(g.id)}
          <div class="pc" style:z-index={p.z} style:opacity={p.o} style:transform="translate3d({p.x - 210}px, {p.y - 315}px, 0) rotate({p.r}deg) scale({p.w / 420})"><Art {g} /><i class="gl"></i></div>
        {/each}
      </div>

      <div class="fg" style:transform="translate3d({reduced ? 0 : mx * 8}px, {reduced ? 0 : my * 5}px, 0)">
        {#key card}
          <section class="card c-{card}" in:swap={{}} out:swap={{ out: true }}>
            {#if card === 'intro'}
              <div class="introtxt">
                {#if w.name}<p class="lead rise" style:--i="0">{tf('A look back, {0}.', w.name)}</p>{/if}
                <h1 class="giant rise" style:--i="1">{tf('Your {0}', year)}<br />{tr('in games.')}</h1>
                <p class="facts rise" style:--i="3">{[w.dated && w.sessions ? count(w.sessions, 'session') : '', w.played ? count(w.played, 'game') : '', w.tro.n ? count(w.tro.n, 'trophy') : ''].filter(Boolean).join(' · ') || tr('Your launchers and your trophies.')}</p>
              </div>

            {:else if card === 'hours'}
              <p class="lead rise" style:--i="0">{w.basis === 'all' ? tr('In total you have played') : w.since ? tf('Since {0} you played', day(w.since)) : tf('In {0} you played', year)}</p>
              <div class="num rise" style:--i="1"><span class="n"><WrapOdo value={big.n} still={reduced} /></span><span class="u">{unit(big.kind, big.n)}</span></div>
              <div class="sub">
                {#if bigSecs >= 86400}<p class="line rise" style:--i="3">{tf('That is {0} without a break.', fmt(days1, 1) + ' ' + tr('days'))}</p>{/if}
                {#if w.dated}
                  <p class="line dim rise" style:--i="4">{tf('{0}, spread across {1}, {2} on average.', count(w.sessions, 'session'), count(w.days, 'day'), hrs(avgSes))}</p>
                  {#if vsPrev}<p class="chip lg-inset rise" style:--i="5">{vsPrev}</p>{/if}
                {:else if w.basis === 'all'}
                  <p class="line dim rise" style:--i="4">{tf('This is not only {0}: launchers do not say when you played.', year)}</p>
                {/if}
              </div>
              {#if w.dated}<div class="lw rise" style:--i="6"><WrapLights {w} {acc} still={reduced} /></div>{/if}
              {#if w.dated && w.lifetime - w.secs > 5 * 3600 && w.lifetime > w.secs * 1.2}<p class="small rise" style:--i="8">{tf('In total, over all the years, your launchers count {0}.', hrs(w.lifetime))}</p>{/if}

            {:else if card === 'firsts'}
              {@const g = byId(w.first?.game ?? '')}
              <div class="side">
                <p class="lead rise" style:--i="0">{tr('Your year began with')}</p>
                <h2 class="title rise" style:--i="1" use:fitText={g?.title}>{g?.title ?? ''}</h2>
                {#if w.first}<p class="line rise" style:--i="2">{tf('On {0}, at {1}.', dayLong(w.first.at), clock(w.first.at))}</p>{/if}
                <p class="line dim rise" style:--i="3">{tf('{0} followed.', count(Math.max(0, w.sessions - 1), 'session'))}</p>
              </div>

            {:else if card === 'month'}
              <p class="lead rise" style:--i="0">{tr('Your biggest month was')}</p>
              <h2 class="giant word rise" style:--i="1" use:fitText={mName(w.bestMonth)}>{mName(w.bestMonth)}</h2>
              <p class="line rise" style:--i="2">{tf('{0}, {1}% of your year.', hrs(w.months[w.bestMonth]), pct(w.months[w.bestMonth] / Math.max(1, w.secs)))}{#if monthG}<span class="led">{tf('Led by {0}.', monthG.title)}</span>{/if}</p>
              <div class="pils" role="img" aria-label={tr('Play time in each month of the year')}>
                {#each w.months as v, m}
                  {@const g = byId(w.monthLead[m] ?? '')}
                  {@const h = v >= 60 && g ? Math.max(70, (v / maxMonth) * 330) : 0}
                  <div class="pil" class:hit={m === w.bestMonth} style:--i={m}>
                    <div class="stack">
                      {#if m === w.bestMonth}<span class="pv lg-num">{hrs(v)}</span>{/if}
                      {#if h}<div class="bar" style:height="{h}px"><div class="barin"><Art {g} /></div></div>{:else}<i class="nub"></i>{/if}
                    </div>
                    <span class="pm">{mName(m, 'short')}</span>
                  </div>
                {/each}
              </div>

            {:else if card === 'rhythm'}
              <div class="two">
                <div class="ringbox rise" style:--i="0"><WrapRing hours={w.hourOfDay} best={w.bestPart} share={w.parts[w.bestPart].secs / Math.max(1, w.secs)} label={tr(PARTS[w.bestPart].hours)} {acc} still={reduced} /></div>
                <div class="half">
                  <p class="lead rise" style:--i="0">{tr('You play most in the')}</p>
                  <h2 class="giant word rise" style:--i="1" use:fitText={tr(PARTS[w.bestPart].label)}>{tr(PARTS[w.bestPart].label)}</h2>
                  <p class="line rise" style:--i="2">{tf('{0}% of your hours, {1}.', pct(w.parts[w.bestPart].secs / Math.max(1, w.secs)), tr(PARTS[w.bestPart].hours))}</p>
                  <ul class="chips">
                    {#each w.parts as p, i}
                      <li class="lg-inset rise" class:hit={i === w.bestPart} style:--i={3 + i}><span>{tr(PARTS[i].label)}</span><b class="lg-num">{pct(p.secs / Math.max(1, w.secs))}%</b></li>
                    {/each}
                  </ul>
                </div>
              </div>

            {:else if card === 'week'}
              <p class="lead rise" style:--i="0">{tr('Your favourite day is')}</p>
              <h2 class="giant word rise" style:--i="1" use:fitText={dName(w.bestDay)}>{dName(w.bestDay)}</h2>
              <p class="line rise" style:--i="2">{tf('{0}% of your hours.', pct(w.weekdays[w.bestDay] / Math.max(1, w.secs)))}{#if w.weekendShare >= 0.4}<span class="led">{tf('{0}% of your hours were on a Saturday or Sunday.', pct(w.weekendShare))}</span>{/if}</p>
              <div class="bubs" role="img" aria-label={tr('Play time on each day of the week')}>
                {#each w.weekdays as v, d}
                  <div class="bub" class:hit={d === w.bestDay} style:--i={d}>
                    <div class="slot"><i class="orb2" style:--s={Math.max(0.16, Math.sqrt(v / dayMax))}></i></div>
                    <span class="bl">{dName(d, 'short')}</span>
                    <span class="bp lg-num">{pct(v / Math.max(1, w.secs))}%</span>
                  </div>
                {/each}
              </div>

            {:else if card === 'longest' && w.longest}
              {@const t = hm(w.longest.secs)}
              {@const g = byId(w.longest.game)}
              <p class="lead rise" style:--i="0">{tr('Your longest session lasted')}</p>
              <div class="num mid rise" style:--i="1">
                {#if t.h}<span class="n"><WrapOdo value={t.h} still={reduced} /></span><span class="u">{tr('h')}</span>{/if}
                <span class="n"><WrapOdo value={t.m} still={reduced} /></span><span class="u">{tr('min')}</span>
              </div>
              {#if g}<p class="line rise" style:--i="3"><b>{g.title}</b> · {dayLong(w.longest.at)}</p>{/if}
              <div class="rise nw" style:--i="4"><WrapNight start={w.longest.at} end={w.longest.end} still={reduced} /></div>
              {#if w.bestDayOfYear && w.bestDayOfYear.secs >= 3 * 3600}<p class="small rise" style:--i="6">{tf('Your biggest day was {0}, with {1} of play.', day(w.bestDayOfYear.at), hrs(w.bestDayOfYear.secs))}</p>{/if}

            {:else if card === 'streak'}
              <p class="lead rise" style:--i="0">{tr('Your longest streak')}</p>
              <div class="num rise" style:--i="1"><span class="n"><WrapOdo value={w.streak.best} still={reduced} /></span><span class="u">{unit('day', w.streak.best)}</span></div>
              <p class="line rise" style:--i="3">{tf('in a row, from {0} to {1}.', day(w.streak.from), day(w.streak.to))}</p>
              <div class="rise wv" style:--i="4"><WrapWave {w} still={reduced} /></div>
              <p class="line dim rise" style:--i="6">{tf('{0} with play in {1}.', count(w.days, 'day'), year)}</p>

            {:else if card === 'library'}
              <div class="side left">
                <div class="num rise" style:--i="0"><span class="n"><WrapOdo value={libN} still={reduced} /></span></div>
                {#if startedN}
                  <p class="lead rise" style:--i="1">{tn(startedN, 'game you played for the first time', 'games you played for the first time', 'games you played for the first time (few)')}</p>
                  
                {:else}
                  <p class="lead rise" style:--i="1">{joinedN === 1 ? tr('new game joined your library') : tr('new games joined your library')}</p>
                {/if}
                <p class="line dim rise" style:--i="3">{names(libIds, 5)}</p>
              </div>

            {:else if card === 'trophies'}
              <div class="two tro">
                <div class="half">
                  <p class="lead rise" style:--i="0">{tr('You earned')}</p>
                  <div class="num rise" style:--i="1"><span class="n"><WrapOdo value={w.tro.n} still={reduced} /></span><span class="u">{unit('trophy', w.tro.n)}</span></div>
                  <ul class="tiers rise" style:--i="3">
                    {#each ['platinum', 'gold', 'silver', 'bronze'] as k}
                      {#if w.tro.tiers[k as 'gold']}<li><span class="medal"><TrophyArt tier={k as 'gold'} glyph="star" /></span><b class="lg-num">{w.tro.tiers[k as 'gold']}</b><span>{tr(MORE[k])}</span></li>{/if}
                    {/each}
                  </ul>
                  {#if w.tro.bestDay}<p class="line dim rise" style:--i="5">{tf('Your best day: {0}, with {1}.', day(w.tro.bestDay.at), count(w.tro.bestDay.n, 'trophy'))}</p>{/if}
                  {#if w.finished.length}<p class="line dim rise" style:--i="6">{tf('Every trophy earned in {0}.', names(w.finished, 3))}</p>{/if}
                </div>
                {#if w.tro.rarest && w.tro.rarest.pct !== null}
                  {@const r = w.tro.rarest}
                  <div class="half rare">
                    <p class="lead rise" style:--i="2">{tr('Your rarest one')}</p>
                    <div class="trophy rise" style:--i="3"><span class="ico">{#if r.icon}<img src={r.icon} alt="" />{:else}<TrophyArt tier={r.tier} glyph="star" />{/if}</span></div>
                    <p class="rn rise" style:--i="4">{r.name}</p>
                    <p class="line dim rise" style:--i="5">{byId(r.game)?.title ?? ''}</p>
                    <p class="rp rise lg-num" style:--i="6">{tf('Only {0}% of players have it.', rarePct(r.pct ?? 100))}</p>
                  </div>
                {/if}
              </div>

            {:else if card === 'launchers'}
              <p class="lead rise" style:--i="0">{tf('Your year ran through {0}.', count(w.launchers.length, 'launcher'))}</p>
              <div class="slices">
                {#each w.launchers as l, i (l.src)}
                  {@const g = byId(l.lead)}
                  <div class="slice rise" style:--i={1 + i} style:flex="{Math.max(0.22, l.share)} 1 0">
                    {#if g}<div class="sl-pic"><Art {g} full /></div>{/if}
                    <div class="sl-txt">
                      <span class="sl-pct lg-num">{pct(l.share)}<em>%</em></span>
                      <b>{launcherName(l.src)}</b>
                      <span>{hrs(l.secs)} · {count(l.games, 'game')}</span>
                    </div>
                  </div>
                {/each}
              </div>

            {:else if card === 'genres'}
              <p class="lead rise" style:--i="0">{tr('You live for')}</p>
              <h2 class="giant word rise" style:--i="1" use:fitText={w.genres[0].name}>{w.genres[0].name}</h2>
              <p class="line rise" style:--i="2">{tf('{0}% of your hours.', pct(w.genres[0].share))}</p>
              <ul class="gen">
                {#each w.genres.slice(1) as g, i}
                  <li class="rise" style:--i={3 + i}><b>{g.name}</b><span class="lg-num">{pct(g.share)}%</span></li>
                {/each}
              </ul>

            {:else if card === 'top'}
              <div class="podtxt">
                <p class="lead rise" style:--i="0">{topG.length < 2 ? (w.basis === 'all' ? tr('The game with the most hours overall.') : tf('Your game of {0}', year)) : w.basis === 'all' ? tf('These {0} have the most hours overall.', topG.length) : w.since ? tf('These {0} took most of your time since {1}.', topG.length, day(w.since)) : tf('These {0} took most of your {1}.', topG.length, year)}</p>
              </div>
              {#if topG[0]}
                <div class="pt first"><span class="rk one">1</span><h2 class="title rise" style:--i="2" use:fitText={topG[0].g.title}>{topG[0].g.title}</h2><p class="hrs rise lg-num" style:--i="3">{hrs(topG[0].secs)}</p>{#if topG.length > 3}<p class="also rise" style:--i="6">{tf('Then: {0}.', topG.slice(3).map(t => cut(t.g.title) + ' (' + hrs(t.secs) + ')').join(', '))}</p>{/if}</div>
                {#if topG[1]}<div class="pt second rise" style:--i="4"><span class="rk">2</span><b>{topG[1].g.title}</b><span class="lg-num">{hrs(topG[1].secs)}</span></div>{/if}
                {#if topG[2]}<div class="pt third rise" style:--i="5"><span class="rk">3</span><b>{topG[2].g.title}</b><span class="lg-num">{hrs(topG[2].secs)}</span></div>{/if}
              {/if}

            {:else if card === 'style' && w.style}
              <div class="styw">
                <div class="styl">
                  <p class="lead rise" style:--i="0">{tr('Your play style')}</p>
                  <h2 class="giant word rise" style:--i="2" use:fitText={w.style.title}>{w.style.title}</h2>
                  <p class="line rise" style:--i="3">{w.style.why}</p>
                </div>
                <div class="proof">
                  <div class="orbit rise" style:--i="1" aria-hidden="true"><i class="rg r1"></i><i class="rg r2"></i><span class="orb"><Icon name={w.style.icon} size={84} sw={1.2} /></span></div>
                  <ul class="rise" style:--i="4">
                    {#if w.days}<li><b class="lg-num">{fmt(w.days)}</b><span>{unit('day', w.days)} {tr('with play')}</span></li>{/if}
                    {#if w.sessions}<li><b class="lg-num">{fmt(w.sessions)}</b><span>{unit('session', w.sessions)}</span></li>{/if}
                    {#if w.sessions}<li><b class="lg-num" style="white-space: nowrap">{hrs(avgSes)}</b><span>{tr('per session on average')}</span></li>{/if}
                  </ul>
                </div>
              </div>

            {:else if card === 'final'}
              <div class="fin">
                <div class="pic rise" style:--i="0">{#if cardUrl}<img src={cardUrl} alt={tf('Your {0} Wrapped card', year)} /><i class="sheen"></i>{:else}<div class="ghost"><span class="spin"></span></div>{/if}</div>
                <div class="side2">
                  {#if share}
                    <h2 class="head rise" style:--i="0">{tr('Scan with your phone')}</h2>
                    <div class="qrbox rise" style:--i="1">{@html share.qr}</div>
                    <p class="line dim rise" style:--i="2">{tf('Same Wi-Fi as this PC. One download, {0} left.', mmss(left))}</p>
                    <div class="acts rise" style:--i="3"><button class="lg-pill" data-f data-default onclick={() => (share = null)}>{tr('Back')}</button></div>
                  {:else}
                    <h2 class="head rise" style:--i="0">{tf('That was your {0}.', year)}</h2>
                    <p class="line dim rise" style:--i="1">{saved ? tr('Saved in Pictures/Obsydyn.') : tr('Keep the card, or send it to your phone.')}</p>
                    <div class="acts rise" style:--i="2">
                      <button class="lg-pill pri" data-f data-default disabled={!cardUrl} onclick={save}><Icon name={saved ? 'check' : 'image'} size={26} />{saved ? tr('Saved') : tr('Save picture')}</button>
                      <button class="lg-pill" data-f disabled={!cardUrl} onclick={qr}><Icon name="phone" size={26} />{tr('Show QR')}</button>
                      <button class="lg-pill quiet" data-f onclick={replay}><Icon name="restart" size={26} />{tr('Watch again')}</button>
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
      {#if hint && !last}<p class="hint" transition:fade={{ duration: 500 }}>{hintText}</p>{/if}
    </div>

    {#if !last}
      <button class="stage" bind:this={stage} data-f data-adj data-default aria-label={tr('Next card')} onclick={stageClick}
        onpointerdown={() => (held = true)} onpointerup={() => (held = false)} onpointerleave={() => (held = false)} onpointercancel={() => (held = false)}></button>
    {/if}
  {/if}
</div>

<style>
  @property --wa { syntax: '<color>'; inherits: true; initial-value: #8aa4ff; }
  .wr { position: absolute; inset: 0; z-index: 90; overflow: hidden; background: #05060b; color: #f4f6fb; --wa: #8aa4ff; --wt: color-mix(in srgb, var(--wa) 72%, #fff); transition: --wa 1.4s var(--ease); }

  /* the art: colour wash underneath, the picture on top; text sits on the dark side of the gradient */
  .bgs { position: absolute; inset: 0; overflow: hidden; }
  .bgl { position: absolute; inset: 0; opacity: 0; transition: opacity 1.5s var(--ease); }
  .bgl.on { opacity: 1; }
  .amb { position: absolute; left: 0; top: 0; width: 100%; height: 100%; transition: transform 1.8s var(--ease); will-change: transform; }
  .ambin { position: absolute; left: 0; top: 0; width: 240px; height: 135px; transform-origin: 0 0; transform: scale(8); filter: blur(5px) saturate(1.6) brightness(0.62); }
  .pic0 { position: absolute; inset: 0; transition: transform 2.2s var(--ease), opacity 1.4s var(--ease); will-change: transform; opacity: 0.6; }
  .open .pic0 { opacity: 1; }
  .kb { position: absolute; inset: 0; animation: wr-kb 36s ease-in-out infinite alternate; }
  @keyframes wr-kb { from { transform: scale(1) translate3d(0, 0, 0); } to { transform: scale(1.1) translate3d(-1.5%, -1%, 0); } }
  .ambin :global(.art), .pic0 :global(.art), .kb :global(.art) { position: absolute; inset: 0; }
  .tint { position: absolute; inset: 0; background: radial-gradient(90% 80% at 85% 10%, color-mix(in srgb, var(--wa) 30%, transparent), transparent 62%); transition: background 1.4s; mix-blend-mode: screen; opacity: 0.8; }
  .shade { position: absolute; inset: 0; background:
    linear-gradient(90deg, rgba(5, 6, 11, 0.93) 0%, rgba(5, 6, 11, 0.8) 42%, rgba(5, 6, 11, 0.4) 74%, rgba(5, 6, 11, 0.5) 100%),
    linear-gradient(0deg, rgba(5, 6, 11, 0.95) 0%, rgba(5, 6, 11, 0.62) 30%, rgba(5, 6, 11, 0.2) 56%, transparent 70%),
    linear-gradient(180deg, rgba(5, 6, 11, 0.7), transparent 24%); }
  .wr:not(.open) .shade { background:
    linear-gradient(90deg, rgba(5, 6, 11, 0.9) 0%, rgba(5, 6, 11, 0.72) 50%, rgba(5, 6, 11, 0.58) 100%),
    linear-gradient(0deg, rgba(5, 6, 11, 0.94) 0%, rgba(5, 6, 11, 0.3) 40%, transparent 60%),
    linear-gradient(180deg, rgba(5, 6, 11, 0.7), transparent 24%); }
  .grain { position: absolute; inset: 0; opacity: 0.05; mix-blend-mode: overlay; background-image: url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='200' height='200'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='.9' numOctaves='2' stitchTiles='stitch'/></filter><rect width='200' height='200' filter='url(%23n)'/></svg>"); }
  /* Reduce effects: no blur at all, a plain darkened picture */
  .low .pic0 { filter: brightness(0.7); }
  .low .kb { animation: none; }
  .low .tint, .low .grain { display: none; }

  /* the design space: everything below is laid out in 1920 x (1000 to 1200) and scaled as one piece */
  .world { position: absolute; left: 50%; top: 50%; transform-origin: center; }
  .top { position: absolute; left: 96px; right: 96px; top: 24px; z-index: 6; display: flex; flex-direction: column; gap: 6px; }
  .bars { display: flex; gap: 8px; }
  .seg { flex: 1; padding: 12px 0; background: none; border: 0; cursor: pointer; border-radius: 6px; }
  .trk { display: block; height: 4px; border-radius: 2px; background: rgba(255, 255, 255, 0.22); overflow: hidden; }
  .seg b { display: block; height: 100%; width: 100%; border-radius: 2px; background: #fff; transform: scaleX(0); transform-origin: left; box-shadow: 0 0 14px rgba(255, 255, 255, 0.5); }
  .seg b.full { transform: none; }
  .seg b.run { animation: wr-fill linear both; }
  @keyframes wr-fill { from { transform: scaleX(0); } to { transform: scaleX(1); } }
  .bar2 { display: flex; align-items: center; gap: 18px; }
  .mark { display: inline-flex; align-items: center; gap: 12px; font-size: 24px; font-weight: 650; color: rgba(244, 246, 251, 0.9); letter-spacing: 0.01em; }
  .dot { width: 12px; height: 12px; border-radius: 50%; background: var(--wa); box-shadow: 0 0 16px var(--wa); }
  .count { font-size: 24px; font-weight: 700; color: rgba(244, 246, 251, 0.9); letter-spacing: 0.04em; }
  .count em { font-style: normal; font-weight: 520; color: rgba(244, 246, 251, 0.6); margin-left: 6px; }
  .ps { display: inline-flex; padding: 6px 18px; border-radius: 20px; font-size: 22px; font-weight: 700; color: #05060b; background: var(--wa); }
  .sp { flex: 1; }
  .lg-pill.round { width: 64px; height: 64px; padding: 0; justify-content: center; }

  /* the covers: portrait objects 420 wide, moved and scaled down only (so they stay sharp) */
  .pcs { position: absolute; inset: 0; z-index: 2; transition: transform 1.2s var(--ease); pointer-events: none; }
  .pc { position: absolute; left: 0; top: 0; width: 420px; height: 630px; border-radius: 34px; overflow: hidden; transform-origin: center; will-change: transform, opacity; transition: transform 1.25s var(--ease), opacity 0.8s var(--ease); box-shadow: 0 50px 100px -10px rgba(0, 0, 0, 0.7), 0 0 0 2px rgba(255, 255, 255, 0.2); background: #0a0c14; }
  .pc :global(.art) { position: absolute; inset: 0; }
  .gl { position: absolute; inset: 0; background: linear-gradient(135deg, rgba(255, 255, 255, 0.2), transparent 36%, transparent 70%, rgba(255, 255, 255, 0.07)); pointer-events: none; }
  .yr { position: absolute; right: -30px; bottom: 30px; font-size: 520px; font-weight: 800; letter-spacing: -0.07em; line-height: 0.8; color: transparent; -webkit-text-stroke: 2px rgba(255, 255, 255, 0.2); pointer-events: none; animation: wr-yr 2.4s 0.5s var(--ease) both; }
  @keyframes wr-yr { from { opacity: 0; transform: translate3d(80px, 0, 0); } to { opacity: 1; transform: none; } }

  .fg { position: absolute; inset: 0; z-index: 3; transition: transform 1.2s var(--ease); }
  .card { position: absolute; left: 140px; right: 140px; top: 150px; bottom: 175px; display: flex; flex-direction: column; justify-content: center; gap: 14px; text-shadow: 0 2px 30px rgba(0, 0, 0, 0.5); }
  .rise { animation: wr-rise 1s calc(var(--i, 0) * 110ms + 460ms) var(--ease) both; }
  @keyframes wr-rise { from { opacity: 0; transform: translate3d(0, 34px, 0); } to { opacity: 1; transform: none; } }

  .lead { font-size: 40px; font-weight: 520; color: rgba(244, 246, 251, 0.92); letter-spacing: -0.015em; line-height: 1.16; max-width: 1300px; text-wrap: balance; }
  .giant { font-size: 150px; font-weight: 800; letter-spacing: -0.045em; line-height: 0.98; text-wrap: balance; }
  .giant.word { font-size: 176px; display: block; max-width: 100%; white-space: nowrap; line-height: 1.04; text-wrap: nowrap; }
  .num { display: flex; align-items: flex-end; gap: 26px; height: 300px; }
  .num.mid { height: 220px; }
  .num { position: relative; }
  .num::before { content: ''; position: absolute; left: -6%; top: -18%; width: 70%; height: 150%; background: radial-gradient(closest-side, color-mix(in srgb, var(--wa) 26%, transparent), transparent); pointer-events: none; z-index: -1; }
  .num .n { font-size: 340px; font-weight: 800; letter-spacing: -0.06em; line-height: 1; color: #fff; margin: 0 0 -34px; }
  .num.mid .n { font-size: 250px; margin-bottom: -26px; }
  .num .u { font-size: 64px; font-weight: 650; color: var(--wt); letter-spacing: -0.02em; margin: 0 22px -2px 0; }
  .num.mid .u { font-size: 56px; margin-bottom: -4px; }
  .low .num::before { display: none; }
  .led { margin-left: 0.5em; color: rgba(244, 246, 251, 0.78); }
  .head { font-size: 64px; font-weight: 760; letter-spacing: -0.03em; line-height: 1.08; max-width: 900px; text-wrap: balance; }
  .line { font-size: 30px; font-weight: 480; color: rgba(244, 246, 251, 0.94); max-width: 1200px; line-height: 1.35; }
  .line b { font-weight: 720; }
  .dim { color: rgba(244, 246, 251, 0.88); }
  .small { font-size: 24px; color: rgba(244, 246, 251, 0.9); max-width: 1100px; line-height: 1.4; }
  .facts { font-size: 30px; font-weight: 520; color: rgba(244, 246, 251, 0.84); margin-top: 22px; }
  .note { position: absolute; left: 0; bottom: -112px; font-size: 22px; line-height: 1.3; color: #eef1f7; max-width: 1100px; padding: 6px 16px 7px; margin-left: -16px; border-radius: 14px; background: rgba(5, 6, 11, 0.62); }
  .chip { align-self: flex-start; font-size: 26px; font-weight: 620; padding: 12px 26px; --lg-r: 30px; color: #fff; }
  .title { font-size: 112px; font-weight: 800; letter-spacing: -0.045em; line-height: 1.02; overflow-wrap: break-word; hyphens: auto; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 3; line-clamp: 3; overflow: hidden; padding-bottom: 0.06em; }

  /* intro */
  .introtxt { max-width: 900px; display: flex; flex-direction: column; gap: 10px; }
  .c-intro .giant { margin-top: 4px; }

  /* hours */
  .c-hours { gap: 8px; }
  .sub { display: flex; flex-direction: column; gap: 6px; }
  .lw { margin-top: 16px; }
  .c-hours .small { margin-top: 4px; }

  /* firsts / library: the cover stands left or right of the words */
  .side { margin-left: 700px; display: flex; flex-direction: column; gap: 16px; max-width: 980px; }
  .side.left { margin-left: 0; max-width: 780px; }
  .c-library .num .n { font-size: 300px; }

  /* months: pillars of the cover of the game that led each month */
  .pils { display: flex; gap: 20px; align-items: flex-end; height: 420px; margin-top: 14px; }
  .pil { flex: 1; min-width: 0; display: flex; flex-direction: column; align-items: center; gap: 12px; height: 100%; justify-content: flex-end; }
  .stack { flex: 1; display: flex; flex-direction: column; justify-content: flex-end; align-items: center; width: 100%; gap: 10px; }
  .bar { position: relative; width: 100%; border-radius: 22px 22px 8px 8px; overflow: hidden; animation: wr-pil 1.1s calc(var(--i) * 70ms + 800ms) var(--ease) both; box-shadow: inset 0 0 0 1.5px rgba(255, 255, 255, 0.18), 0 20px 40px rgba(0, 0, 0, 0.45); }
  .bar::after { content: ''; position: absolute; inset: 0; background: rgba(5, 6, 11, 0.52); }
  .pil.hit .bar { box-shadow: inset 0 0 0 2.5px #fff, 0 0 50px color-mix(in srgb, var(--wa) 55%, transparent), 0 20px 40px rgba(0, 0, 0, 0.45); }
  .pil.hit .bar::after { background: transparent; }
  .barin { position: absolute; left: 0; right: 0; top: 0; height: 330px; }
  .barin :global(.art) { position: absolute; inset: 0; }
  .nub { display: block; width: 100%; height: 6px; border-radius: 3px; background: rgba(255, 255, 255, 0.18); }
  .pv { font-size: 34px; font-weight: 780; color: #fff; white-space: nowrap; }
  .pm { font-size: 24px; font-weight: 560; color: #fff; text-shadow: 0 0 10px rgba(0,0,0,0.95), 0 1px 3px rgba(0,0,0,0.9); }
  .pil.hit .pm { color: #fff; font-weight: 760; }
  @keyframes wr-pil { from { opacity: 0; transform: translate3d(0, 60px, 0); } to { opacity: 1; transform: none; } }

  /* rhythm */
  .two { display: grid; grid-template-columns: 1fr 1fr; gap: 90px; align-items: center; }
  .ringbox { width: 720px; justify-self: center; }
  .half { display: flex; flex-direction: column; gap: 14px; min-width: 0; }
  .c-rhythm .giant.word { font-size: 180px; }
  .chips { list-style: none; display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-top: 16px; max-width: 700px; }
  .chips li { display: flex; justify-content: space-between; align-items: baseline; padding: 14px 24px; --lg-r: 26px; font-size: 26px; color: rgba(244, 246, 251, 0.95); }
  .chips b { font-size: 34px; font-weight: 800; color: #fff; }
  .chips li.hit { box-shadow: 0 0 0 2px var(--wa); }

  /* week: seven bubbles, as big as the hours */
  .bubs { display: flex; gap: 14px; align-items: flex-end; margin-top: 18px; }
  .bub { flex: 1; min-width: 0; display: flex; flex-direction: column; align-items: center; gap: 6px; }
  .slot { width: 100%; height: 250px; display: flex; align-items: flex-end; justify-content: center; }
  .orb2 { display: block; width: min(100%, 230px); aspect-ratio: 1; border-radius: 50%; background: radial-gradient(120% 120% at 30% 18%, rgba(255, 255, 255, 0.55), rgba(255, 255, 255, 0.14)); transform: scale(var(--s)); transform-origin: 50% 100%; animation: wr-bub 1.1s calc(var(--i) * 90ms + 800ms) var(--ease) both; box-shadow: inset 0 0 0 1.5px rgba(255, 255, 255, 0.3); }
  .bub.hit .orb2 { background: radial-gradient(120% 120% at 30% 18%, #fff, var(--wa) 60%); box-shadow: 0 0 80px color-mix(in srgb, var(--wa) 60%, transparent); }
  .bl { font-size: 28px; font-weight: 640; color: rgba(244, 246, 251, 0.96); text-shadow: 0 0 10px rgba(0,0,0,0.95), 0 1px 3px rgba(0,0,0,0.9); }
  .bp { font-size: 24px; color: rgba(244, 246, 251, 0.94); text-shadow: 0 0 10px rgba(0,0,0,0.95), 0 1px 3px rgba(0,0,0,0.9); }
  .bub.hit .bl, .bub.hit .bp { color: #fff; font-weight: 760; }
  @keyframes wr-bub { from { opacity: 0; transform: scale(0.05); } to { opacity: 1; transform: scale(var(--s)); } }

  .nw { margin-top: 18px; }
  .wv { margin-top: 20px; }

  /* trophies */
  .two.tro { grid-template-columns: 1.05fr 1fr; align-items: center; }
  .tiers { list-style: none; display: flex; gap: 14px; margin-top: 22px; flex-wrap: wrap; }
  .tiers li { display: flex; align-items: center; gap: 12px; font-size: 24px; color: #fff; text-shadow: 0 0 10px rgba(0,0,0,0.95), 0 1px 3px rgba(0,0,0,0.9); }
  .tiers b { font-size: 48px; font-weight: 800; color: #fff; }
  .medal { width: 84px; height: 84px; display: block; filter: drop-shadow(0 0 22px rgba(255, 255, 255, 0.25)); animation: wr-float 5s ease-in-out infinite alternate; }
  .tiers li:nth-child(2n) .medal { animation-delay: -2.4s; }
  @keyframes wr-float { from { transform: translate3d(0, 0, 0); } to { transform: translate3d(0, -8px, 0); } }
  .rare { align-items: center; text-align: center; }
  .trophy { width: 280px; height: 280px; display: grid; place-items: center; margin: 6px 0; }
  .ico { width: 280px; height: 280px; display: block; border-radius: 70px; overflow: hidden; box-shadow: 0 0 140px color-mix(in srgb, var(--wa) 50%, transparent), 0 30px 70px rgba(0, 0, 0, 0.55), inset 0 0 0 2px rgba(255, 255, 255, 0.3); }
  .ico img { width: 100%; height: 100%; object-fit: cover; display: block; }
  .rn { font-size: 52px; font-weight: 780; letter-spacing: -0.025em; line-height: 1.08; max-width: 760px; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; line-clamp: 2; overflow: hidden; }
  .rp { font-size: 30px; font-weight: 650; color: var(--wt); }
  .c-trophies .num .n { font-size: 300px; }

  /* launchers: slices of key art as wide as each launcher's share of the year */
  .slices { display: flex; gap: 18px; height: 520px; margin-top: 20px; }
  .slice { position: relative; min-width: 230px; border-radius: 40px; overflow: hidden; box-shadow: inset 0 0 0 2px rgba(255, 255, 255, 0.2), 0 30px 60px rgba(0, 0, 0, 0.5); background: #0a0c14; }
  .sl-pic { position: absolute; inset: 0; }
  .sl-pic :global(.art) { position: absolute; inset: 0; }
  .slice::after { content: ''; position: absolute; inset: 0; background: linear-gradient(0deg, rgba(5, 6, 11, 0.92) 0%, rgba(5, 6, 11, 0.42) 46%, rgba(5, 6, 11, 0.12) 100%); }
  .sl-txt { position: absolute; left: 34px; right: 30px; bottom: 30px; z-index: 2; display: flex; flex-direction: column; gap: 4px; }
  .sl-pct { font-size: 120px; font-weight: 800; letter-spacing: -0.05em; line-height: 0.95; color: #fff; }
  .sl-pct em { font-style: normal; font-size: 0.4em; color: var(--wt); margin-left: 4px; }
  .sl-txt b { font-size: 40px; font-weight: 750; letter-spacing: -0.02em; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .sl-txt span:last-child { font-size: 26px; color: rgba(244, 246, 251, 0.84); font-weight: 520; }

  /* genres: words, set by size */
  .gen { list-style: none; display: flex; flex-direction: column; gap: 10px; margin-top: 20px; max-width: 900px; }
  .gen li { display: flex; align-items: baseline; justify-content: space-between; gap: 30px; padding-top: 14px; border-top: 1.5px solid rgba(255, 255, 255, 0.2); font-size: 54px; font-weight: 700; letter-spacing: -0.02em; }
  .gen li:nth-child(2) { font-size: 42px; color: rgba(244, 246, 251, 0.82); }
  .gen span { color: var(--wt); font-size: 0.7em; }

  /* top: the podium. The covers are in .pcs (the winner big on the right, the next two beside it); the words stand on the left */
  .c-top { left: 0; right: 0; top: 0; bottom: 0; display: block; }
  .podtxt { position: absolute; left: 140px; top: 170px; width: 700px; }
  .pt { position: absolute; display: flex; flex-direction: column; gap: 4px; }
  .pt.first { left: 140px; width: 700px; top: calc(var(--cy) - 190px); }
  .pt.first .title { font-size: 112px; line-clamp: 3; -webkit-line-clamp: 3; }
  .hrs { font-size: 64px; font-weight: 760; color: var(--wt); letter-spacing: -0.025em; margin-top: 6px; }
  .pt.second, .pt.third { top: calc(var(--cy) + 262px); width: 340px; align-items: center; text-align: center; gap: 2px; }
  .pt.second { left: 820px; } .pt.third { left: 1530px; }
  .pt b { font-size: 32px; font-weight: 720; letter-spacing: -0.015em; max-width: 100%; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; line-clamp: 2; overflow: hidden; line-height: 1.12; }
  .pt span.lg-num { font-size: 28px; font-weight: 620; color: var(--wt); }
  .rk { font-size: 24px; font-weight: 800; color: rgba(244, 246, 251, 0.92); letter-spacing: 0.04em; }
  .also { font-size: 26px; line-height: 1.35; color: rgba(244, 246, 251, 0.8); margin-top: 14px; }
  .rk.one { font-size: 40px; color: var(--wt); }
  .c-top .note { left: 140px; bottom: 36px; }

  /* style */
  .styl { display: flex; flex-direction: column; gap: 18px; align-items: flex-start; min-width: 0; max-width: 100%; }
  .styw { display: grid; grid-template-columns: minmax(0, 1fr) 520px; gap: 60px; align-items: center; }
  .styl .giant.word { font-size: 200px; }
  .proof { display: flex; flex-direction: column; align-items: center; gap: 56px; }
  .proof ul { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 14px; width: 100%; }
  .proof li { display: flex; align-items: baseline; gap: 18px; padding: 14px 26px; border-radius: 24px; background: rgba(5, 6, 11, 0.5); box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.14); }
  .proof li b { font-size: 58px; font-weight: 780; letter-spacing: -0.03em; color: var(--wt); }
  .proof li span { font-size: 28px; color: rgba(244, 246, 251, 0.92); }
  .orbit { position: relative; width: 240px; height: 240px; display: grid; place-items: center; margin: 6px 0 4px; }
  .rg { position: absolute; border-radius: 50%; border: 1.5px solid rgba(255, 255, 255, 0.22); }
  .r1 { inset: -26px; } .r2 { inset: -62px; border-color: rgba(255, 255, 255, 0.11); }
  .orb { width: 190px; height: 190px; border-radius: 50%; display: grid; place-items: center; background: radial-gradient(120% 120% at 30% 15%, rgba(255, 255, 255, 0.34), rgba(255, 255, 255, 0.04)); box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.5), 0 0 130px color-mix(in srgb, var(--wa) 55%, transparent), 0 24px 60px rgba(0, 0, 0, 0.45); }

  /* the end card */
  .c-final { top: 130px; bottom: 90px; }
  .fin { display: grid; grid-template-columns: auto 1fr; gap: 110px; align-items: center; height: 100%; }
  .pic { position: relative; height: calc(var(--cy) * 2 - 250px); max-height: 940px; aspect-ratio: 4 / 5; border-radius: 52px; overflow: hidden; box-shadow: 0 50px 120px -20px rgba(0, 0, 0, 0.8), 0 0 150px color-mix(in srgb, var(--wa) 34%, transparent), inset 0 0 0 1.5px rgba(255, 255, 255, 0.25); background: rgba(0, 0, 0, 0.35); }
  .pic img { width: 100%; height: 100%; display: block; }
  .sheen { position: absolute; inset: 0; background: linear-gradient(105deg, transparent 38%, rgba(255, 255, 255, 0.16) 50%, transparent 62%); transform: translate3d(-120%, 0, 0); animation: wr-sheen 2.2s 1.4s var(--ease) both; pointer-events: none; }
  @keyframes wr-sheen { to { transform: translate3d(120%, 0, 0); } }
  .ghost { width: 100%; height: 100%; display: grid; place-items: center; }
  .side2 { display: flex; flex-direction: column; gap: 22px; max-width: 720px; }
  .acts { display: flex; flex-wrap: wrap; gap: 14px; margin-top: 14px; }
  .qrbox { width: 360px; height: 360px; border-radius: 34px; background: #fff; padding: 20px; box-shadow: 0 0 0 10px rgba(255, 255, 255, 0.07), 0 0 90px color-mix(in srgb, var(--wa) 35%, transparent); }
  .qrbox :global(svg) { width: 100%; height: 100%; display: block; }
  .lg-pill[disabled] { opacity: 0.5; pointer-events: none; }

  .stage { position: absolute; inset: 0; z-index: 2; background: transparent; cursor: pointer; }
  .stage:focus { box-shadow: none; }
  .hint { position: absolute; right: 96px; bottom: 34px; max-width: 760px; text-align: right; z-index: 5; font-size: 24px; line-height: 1.3; color: rgba(244, 246, 251, 0.82); pointer-events: none; text-shadow: 0 1px 14px rgba(0, 0, 0, 0.8); }
  .sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }

  .wait, .empty { position: absolute; inset: 0; z-index: 4; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 22px; text-align: center; font-size: 1.5rem; color: rgba(244, 246, 251, 0.85); }
  .empty p { max-width: 720px; line-height: 1.45; }
  .empty .word { font-size: 4.2rem; font-weight: 780; letter-spacing: -0.03em; color: #fff; max-width: 1100px; }
  .spin { width: 40px; height: 40px; border-radius: 50%; border: 3px solid rgba(255, 255, 255, 0.2); border-top-color: #fff; animation: wr-spin 0.9s linear infinite; display: inline-block; }
  @keyframes wr-spin { to { transform: rotate(360deg); } }

  /* calm motion: everything stands still, cards just change */
  .calm .rise, .calm .bar, .calm .orb2, .calm .yr, .calm .sheen, .calm .kb, .calm .medal { animation: none; }
  .calm .sheen { display: none; }
  .calm .bgl, .calm .fg, .calm .pic0, .calm .amb, .calm .pcs { transition: opacity 0.2s; }
  .calm .pc { transition: opacity 0.2s; }
  .calm .spin { animation-duration: 3s; }
  :global([data-motion='reduced']) .wr .rise, :global([data-motion='reduced']) .wr .bar, :global([data-motion='reduced']) .wr .orb2, :global([data-motion='reduced']) .wr .yr, :global([data-motion='reduced']) .wr .kb, :global([data-motion='reduced']) .wr .medal { animation: none; }
  :global([data-motion='reduced']) .wr .sheen { display: none; }
  :global([data-motion='reduced']) .wr .bgl, :global([data-motion='reduced']) .wr .fg, :global([data-motion='reduced']) .wr .pic0, :global([data-motion='reduced']) .wr .amb, :global([data-motion='reduced']) .wr .pcs, :global([data-motion='reduced']) .wr .pc { transition: opacity 0.2s; }
  @media (prefers-reduced-motion: reduce) { .rise, .bar, .orb2, .yr, .kb, .medal { animation: none; } .sheen { display: none; } .bgl, .fg, .pic0, .amb, .pcs, .pc { transition: opacity 0.2s; } }
</style>
