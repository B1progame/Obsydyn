<script lang="ts">
  import HintText from './HintText.svelte'
  // Obsydyn Wrapped: your year in games as a full-screen show. Right or A for the next scene, Left or B for the one
  // before, and the show moves on by itself with a progress bar on top, like stories do. Hold to pause. The top
  // bars jump to a scene. Every scene is full-bleed art of one of your games under a calm headline, with one glass
  // panel of covers, medals or bars where there is a list. The covers of your games are a set of objects that move
  // from scene to scene. Everything that is only known as a total (a launcher keeps no dates) says so on its scene.
  // The last scene offers two pictures to keep: a poster and a year card. Year 0 is "all the time so far".
  // Everything is laid out in a 1920 wide design space that is scaled to the screen, and only transform and opacity move.
  import { onMount, tick } from 'svelte'
  import { fade } from 'svelte/transition'
  import Icon from './Icon.svelte'
  import Art from './Art.svelte'
  import WrapOdo from './WrapOdo.svelte'
  import WrapLights from './WrapLights.svelte'
  import WrapRing from './WrapRing.svelte'
  import WrapNight from './WrapNight.svelte'
  import WrapWave from './WrapWave.svelte'
  import WrapCover from './WrapCover.svelte'
  import WrapMedal from './WrapMedal.svelte'
  import WrapRows, { type Row } from './WrapRows.svelte'
  import WrapBars from './WrapBars.svelte'
  import WrapGlitch from './WrapGlitch.svelte'
  import WrapInfoPage from './WrapInfo.svelte'
  import { app, byId, closeOv, pv, toast } from './state.svelte'
  import { backHandlers, focusFirst } from './nav'
  import { tr, tf as tf0, raw, locale } from './lang.svelte'
  /** A whole text from the language file (exact lookup, never word by word). It is marked as already translated, so the build's
   *  second tr() round over the page text cannot match the half-known patterns ("Your {0}" would give "Dein Jahr ..."). */
  const tf = (key: string, ...parts: unknown[]): string => raw(tf0(key, ...parts))
  import { fxLow } from './fxlevel.svelte'
  import { wrapped, buildWrapped, wrapInfo, openWrapped, accentOf, hm, loadWrappedData, otherMonths, PARTS, type CardId } from './wrapdata.svelte'
  import { hrs, fmt, count, unit, tn, bigTime, clock, listOf, cutName, hourLabel } from './wrapfmt'
  import { renderAll, PIC_KIND, type Pics, type PicKey } from './wrappedcard'
  import { api, type ShareInfo } from './api'
  import { sfx } from './sfx'
  import type { Game } from './types'

  let share = $state<ShareInfo | null>(null), left = $state(0)
  let ready = $state(false)
  onMount(() => { loadWrappedData().finally(() => (ready = true)) })
  const year = $derived(wrapped.year)
  const w = $derived(ready ? buildWrapped(year) : null)
  const info = $derived(ready && !w ? wrapInfo(year) : null)
  /** "2026", or "All time" for the review of everything so far */
  const yl = $derived(year === 0 ? tf('All time') : String(year))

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
  /** A page stays about 4 to 5 seconds; the ones with a chart or the podium a little longer. */
  const lenOf = (c: string) => (c === 'final' ? 0 : c === 'intro' ? 4800 : c === 'top' ? 6000 : ['hours', 'month', 'rhythm', 'longest', 'streak', 'tmonth', 'trhythm', 'style'].includes(c) ? 5200 : 4400)
  const CHAPTER: Record<string, number> = { comeback: 1, library: 1, stores: 1, taste: 1, launchers: 1, genres: 1, age: 1, forgotten: 1, favs: 1, idle: 1, top: 1, trophies: 2, tmonth: 2, trhythm: 2, tfirst: 2, shelf: 2, tgames: 2, close: 2, done: 2, style: 3, final: 3 }
  const chapterOf = (c: string) => (/^p\d$/.test(c) ? 1 : /^r\d$/.test(c) ? 2 : CHAPTER[c] ?? 0)
  const CHN = $derived([tf('Time'), tf('Games'), tf('Trophies'), tf('You')])
  const chapters = $derived.by(() => { const o: { ch: number; idx: number[] }[] = []; cards.forEach((c, i) => { const ch = chapterOf(c); const l = o[o.length - 1]; if (l && l.ch === ch) l.idx.push(i); else o.push({ ch, idx: [i] }) }); return o })
  let held = $state(false), fast = $state(false), holdAt = 0, paused = $state(false), hint = $state(true)
  const hiddenTab = $state({ v: false })
  const auto = $derived(!reduced && !paused && !held && !last && !share && !hiddenTab.v)
  const dur = $derived(lenOf(card))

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
  /** Another review from the info page: a different year, or all the time. */
  function openOther(y: number) { sfx('open'); idx = 0; dir = 1; share = null; openWrapped(y) }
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
  function holdStart(e: PointerEvent) { holdAt = performance.now(); const r = (e.currentTarget as HTMLElement).getBoundingClientRect(); if (e.clientX > r.left + r.width * 0.74) fast = true; else held = true }
  function holdEnd() { held = false; fast = false }
  $effect(() => { const f = fast; idx; setTimeout(() => document.querySelectorAll('.wr .seg b.run').forEach(b => (b as HTMLElement).getAnimations().forEach(a => (a.playbackRate = f ? 6 : 1))), 30) })
  function stageClick(e: MouseEvent) {
    if (performance.now() - holdAt > 380 && e.detail > 0) return
    // a real click on the left edge goes back, like stories; Enter, Space and the pad's A (no position) go on
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
    if (e.detail > 0 && e.clientX < r.left + r.width * 0.26) prev(); else next()
  }
  // focus: the stage, or the buttons of the last scene
  $effect(() => { ready; w; last; tick().then(() => setTimeout(() => focusFirst(last || info ? '[data-default]' : '.wr .stage'), 60)) })

  // ---- the games behind each scene ----
  const topG = $derived((w?.top ?? []).map(t => ({ ...t, g: byId(t.id)! })).filter(t => t.g))
  const lead = $derived(topG[0]?.g)
  const turn = (n: number) => topG[n % Math.max(1, topG.length)]?.g ?? lead
  const launcherKey = (s: string) => (s.startsWith('minecraft') ? 'minecraft' : s || 'app')
  const topInStore = (src?: string) => (src ? (w?.top ?? []).find(t => byId(t.id) && launcherKey(byId(t.id)!.source) === src)?.id : undefined)
  /** The game a scene is about: its light and its picture. */
  function gameFor(c: CardId): Game | undefined {
    if (!w) return lead
    const by = (id?: string) => (id ? byId(id) : undefined)
    switch (c) {
      case 'human': return by(w.humanTop[0]?.game) ?? lead
      case 'firsts': return by(w.first?.game) ?? lead
      case 'month': return by(w.monthLead[w.bestMonth]) ?? turn(1)
      case 'rhythm': return by(w.partLead) ?? turn(2)
      case 'week': return turn(1)
      case 'longest': return by(w.longest?.game) ?? lead
      case 'streak': return by(w.streak.lead) ?? turn(3)
      case 'comeback': return by(w.comeback?.game) ?? lead
      case 'library': return by(w.started[0] ?? w.newGames[0]) ?? lead
      case 'stores': return by(topInStore(w.stores[0]?.src)) ?? turn(1)
      case 'taste': return by(w.taste[0]?.lead) ?? turn(2)
      case 'age': return by(w.age?.oldest.game) ?? turn(1)
      case 'forgotten': return by(w.forgotten?.game) ?? turn(2)
      case 'favs': return by(w.favs[0]) ?? turn(1)
      case 'idle': return by(w.idle.ids[0]) ?? turn(3)
      case 'trophies': return by(w.tro.rarest?.game ?? w.tro.lead) ?? lead
      case 'tmonth': return by(w.troGames[0]?.game) ?? turn(1)
      case 'trhythm': return by(w.troGames[1]?.game ?? w.tro.lead) ?? turn(2)
      case 'tfirst': return by(w.troFirst?.game) ?? turn(1)
      case 'shelf': return by(w.tro.rare[0]?.game) ?? turn(2)
      case 'tgames': return by(w.troGames[0]?.game) ?? turn(3)
      case 'close': return by(w.close[0]?.game) ?? turn(1)
      case 'done': return by(w.finished[0]) ?? lead
      case 'launchers': return by(w.launchers[0]?.lead) ?? lead
      case 'genres': return by(w.genres[0]?.lead) ?? lead
      case 'compare': return turn(1)
      case 'p1': case 'p2': case 'p3': case 'p4': case 'p5': return topG[+c.slice(1) - 1]?.g ?? lead
      case 'm1': case 'm2': return by(w.monthLead[monthsX[+c.slice(1) - 1]] ?? '') ?? turn(2)
      case 'r1': case 'r2': case 'r3': return by(w.tro.rare[+c.slice(1) - 1]?.game) ?? turn(1)
      case 'style': return turn(2)
      default: return lead
    }
  }
  const pn = $derived(/^p\d$/.test(card) ? +card.slice(1) - 1 : -1)
  const mi = $derived(/^m\d$/.test(card) ? +card.slice(1) - 1 : -1)
  const rn = $derived(/^r\d$/.test(card) ? +card.slice(1) - 1 : -1)
  const monthsX = $derived(w ? otherMonths(w) : [])
  /** Scenes whose game is the idea show its picture openly; the ones with numbers to read keep it quieter. */
  const OPEN: CardId[] = ['intro', 'firsts', 'longest', 'library', 'top', 'launchers', 'comeback', 'forgotten', 'favs', 'done', 'human']
  /** The game behind each scene: its own, but never the same one twice in a row when the year has others. */
  const bgOf = $derived.by(() => {
    const out: Record<string, Game | undefined> = {}
    let prevId = ''
    const subject: CardId[] = ['firsts', 'longest', 'library', 'trophies', 'top', 'intro', 'comeback', 'forgotten', 'done']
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
  const bgGames = $derived.by(() => { const m = new Map<string, Game>(); for (const c of [cards[idx - 1], cards[idx], cards[idx + 1]]) { if (!c) continue; const g = bgOf[c]; if (g) m.set(g.id, g) } return [...m.values()] })
  const cur = $derived(bgOf[card])
  const acc = $derived(accentOf(cur))
  const open = $derived(true)
  let mx = $state(0), my = $state(0)
  function moved(e: PointerEvent) { if (reduced || e.pointerType === 'touch') return; mx = (e.clientX / window.innerWidth - 0.5) * 2; my = (e.clientY / window.innerHeight - 0.5) * 2 }

  // ---- the covers: one set of objects that move from scene to scene (x, y: centre in the design space; w: width; r: turn) ----
  type Pc = { x: number; y: number; w: number; r: number; z: number }
  const fan = (ids: string[], cx: number, cy: number, wd: number): Record<string, Pc> => {
    const o: Record<string, Pc> = {}
    const n = ids.length
    ids.forEach((id, i) => { const k = i - (n - 1) / 2; o[id] = { x: cx + k * (wd * 0.7), y: cy + Math.abs(k) * 22, w: wd, r: k * 7, z: 9 - Math.round(Math.abs(k) * 2) } })
    return o
  }
  function layout(c: CardId): Record<string, Pc> {
    const o: Record<string, Pc> = {}
    if (!w) return o
    const cy = Hd / 2
    const g = (n: number) => topG[n]?.g
    const one = (id: string | undefined, x: number, y: number, wd: number, r = 0) => { const f = byId(id ?? ''); if (f) o[f.id] = { x, y, w: wd, r, z: 3 } }
    switch (c) {
      case 'intro':
        if (g(0)) o[g(0)!.id] = { x: 1400, y: cy + 10, w: 420, r: -3, z: 3 }
        if (g(1)) o[g(1)!.id] = { x: 1090, y: cy + 100, w: 300, r: -9, z: 2 }
        if (g(2)) o[g(2)!.id] = { x: 1730, y: cy + 100, w: 300, r: 8, z: 2 }
        break
      case 'hours': if (g(0)) o[g(0)!.id] = { x: 1700, y: 320, w: 190, r: 0, z: 3 }; break
      case 'human': if (w.humanTop.length < 2) one(w.humanTop[0]?.game, 1500, cy + 10, 380, -2); break
      case 'firsts': one(w.first?.game, 1420, cy, 400, 3); break
      case 'longest': one(w.longest?.game, 1700, 345, 200); break
      case 'comeback': one(w.comeback?.game, 1420, cy, 400, 3); break
      case 'forgotten': one(w.forgotten?.game, 1420, cy, 400, -3); break
      case 'library': Object.assign(o, fan((w.started.length ? w.started : w.newGames).filter(i => byId(i)).slice(0, 5), 1330, cy + 20, 270)); break
      case 'favs': Object.assign(o, fan(w.favs.filter(i => byId(i)).slice(0, 5), 1330, cy + 20, 270)); break
      case 'p1': case 'p2': case 'p3': case 'p4': case 'p5': one(topG[+c.slice(1) - 1]?.id, 1500, cy + 10, 400, +c.slice(1) % 2 ? -2 : 2); break
      case 'm1': case 'm2': one(w.monthLead[monthsX[+c.slice(1) - 1]], 1500, cy, 340, 3); break
      case 'r1': case 'r2': case 'r3': break
      case 'idle': Object.assign(o, fan(w.idle.ids.filter(i => byId(i)).slice(0, 4), 1360, cy + 20, 250)); break
      case 'done': Object.assign(o, fan(w.finished.filter(i => byId(i)).slice(0, 4), 1360, cy + 20, 280)); break
    }
    return o
  }
  const cardPcs = $derived(layout(card))
  // every game that ever stands on a cover, with the place it first appears (so it does not fly in from nowhere)
  const lastPc = new Map<string, Pc & { o: number }>()
  // only the covers of the scene before, this one and the next are in the page: with 40 scenes the rest would be
  // dozens of blurred, invisible layers that make every scene change stutter
  const pcGames = $derived.by(() => {
    const m = new Map<string, Game>()
    for (const c of [cards[idx - 1], cards[idx], cards[idx + 1]]) if (c) for (const id of Object.keys(layout(c))) { const g = byId(id); if (g) m.set(id, g) }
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

  // the next two scenes' pictures are loaded and decoded while the current one shows, so a change never waits for a decode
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
  const mName = (m: number, f: 'long' | 'short' = 'long') => new Date(2024, m, 1).toLocaleDateString(locale(), { month: f })
  const dName = (d: number, f: 'long' | 'short' | 'narrow' = 'long') => new Date(2024, 0, 1 + d).toLocaleDateString(locale(), { weekday: f })
  const day = (t: number) => new Date(t * 1000).toLocaleDateString(locale(), { day: 'numeric', month: 'long' })
  const dayYear = (t: number) => new Date(t * 1000).toLocaleDateString(locale(), { day: 'numeric', month: 'long', year: 'numeric' })
  const monthYear = (t: number) => new Date(t * 1000).toLocaleDateString(locale(), { month: 'long', year: 'numeric' })
  const dayLong = (t: number) => new Date(t * 1000).toLocaleDateString(locale(), { weekday: 'long', day: 'numeric', month: 'long' })
  const pct = (x: number) => fmt(Math.min(100, Math.round(x * 100)))
  const pad2 = (n: number) => String(n).padStart(2, '0')
  const bigSecs = $derived(w ? (w.dated ? w.secs : w.allTime) : 0)
  const big = $derived(bigTime(bigSecs))
  const days1 = $derived(Math.round((bigSecs / 86400) * 10) / 10)
  const LAUNCHER: Record<string, string> = { steam: 'Steam', epic: 'Epic Games', gog: 'GOG', xbox: 'Xbox', lutris: 'Lutris', minecraft: 'Minecraft', emulator: 'Emulators', recomp: 'Recompiled games', app: 'Apps', native: 'Other games' }
  /** a genre as a whole name: looked up as a whole, never word by word ("Open world" must not become "World öffnen") */
  const gname = (n: string): string => { const t = tf0(n); if (t !== n) return raw(t); const c = n.charAt(0).toUpperCase() + n.slice(1).toLowerCase(); const t2 = c === n ? n : tf0(c); return raw(t2 === c ? n : t2) }
  const launcherName = (s: string) => (LAUNCHER[s] ? tr(LAUNCHER[s]) : s)
  const avgSes = $derived(w ? w.secs / Math.max(1, w.sessions) : 0)
  const vsPrev = $derived.by(() => {
    if (!w?.prev) return ''
    const d = Math.round(((w.secs - w.prev.secs) / w.prev.secs) * 100)
    return Math.abs(d) < 3 ? tf('About the same as in {0}.', w.prev.year) : tf('{0} compared with {1}.', (d > 0 ? '+' : '−') + fmt(Math.abs(d)) + ' %', w.prev.year)
  })
  /** How long a stretch of hours is, in something a person can picture. */
  function humanLine(h: { id: string; n: number }): string {
    const n = fmt(h.n, h.n < 10 ? 1 : 0)
    switch (h.id) {
      case 'film': return tf('about {0} films, back to back', n)
      case 'flight': return tf('about {0} flights from Berlin to New York', n)
      case 'workweek': return tf('about {0} full working weeks', n)
      case 'workmonth': return tf('about {0} months of full-time work', n)
      default: return tf('about {0} years of full-time work', n)
    }
  }
  const rarePct = (p: number) => fmt(p < 10 ? Math.round(p * 10) / 10 : Math.round(p), p < 10 ? 1 : 0)
  const monthG = $derived(w ? byId(w.monthLead[w.bestMonth] ?? '') : undefined)
  const startedN = $derived(w?.started.length ?? 0)
  const joinedN = $derived(w?.newGames.length ?? 0)
  const libN = $derived(startedN || joinedN)
  /** The games of the library scene: the number, the sentence, the covers and the names are always these same ones. */
  const libIds = $derived((w ? (startedN ? w.started : w.newGames) : []).filter(i => byId(i)))
  const names = (ids: string[], n = 3) => ids.map(i => byId(i)?.title).filter((t): t is string => !!t).slice(0, n)
  const titleOf = (id: string) => byId(id)?.title ?? ''
  const cut = cutName

  // ---- the rows of the glass panels (a row is only made when its game is known) ----
  const rowsTop = $derived<Row[]>(topG.slice(1, 5).map((t, i) => ({ num: i + 2, game: t.g, title: t.g.title, value: hrs(t.secs), frac: t.secs / Math.max(1, topG[0].secs) })))
  const rowsHuman = $derived<Row[]>((w?.humanTop ?? []).slice(1).map(x => ({ game: byId(x.game), title: titleOf(x.game), sub: humanLine(x.h), value: hrs(x.secs) })).filter(r => r.game))
  const rowsStores = $derived<Row[]>((w?.stores ?? []).filter(s => s.secs >= 600 || s.games >= 2).slice(0, 5).map(s => ({ game: byId(topInStore(s.src) ?? ''), title: launcherName(s.src), sub: count(s.games, 'game'), value: hrs(s.secs), frac: s.games / Math.max(1, w!.stores[0].games) })))
  const rowsAge = $derived<Row[]>(w?.age ? [{ game: byId(w.age.oldest.game), title: titleOf(w.age.oldest.game), sub: tf('Your oldest game'), value: String(w.age.oldest.year) }, { game: byId(w.age.newest.game), title: titleOf(w.age.newest.game), sub: tf('Your newest game'), value: String(w.age.newest.year) }].filter(r => r.game) : [])
  const rowsClose = $derived<Row[]>((w?.close ?? []).map(r => ({ game: byId(r.game), title: titleOf(r.game), sub: tf('{0} of {1} trophies', r.a, r.b), value: pct(r.a / r.b) + '%', frac: r.a / r.b })).filter(r => r.game))
  const rowsGames = $derived<Row[]>((w?.troGames ?? []).slice(0, 5).map((r, i) => ({ game: byId(r.game), title: titleOf(r.game), sub: tf('{0} of {1} trophies', r.a, r.b), value: count(r.a, 'trophy'), frac: r.a / Math.max(1, w!.troGames[0].a), num: i + 1 })).filter(r => r.game))
  const rowsShelf = $derived<Row[]>((w?.tro.rare ?? []).map(r => ({ tier: r.tier, icon: r.icon, title: r.name, sub: titleOf(r.game), value: tf('Only {0}% of players have it.', rarePct(r.pct ?? 100)) })))
  const rowsFirst = $derived<Row[]>([w?.troFirst, w?.troLast].map((r, i): Row | null => (r ? { tier: r.tier, icon: r.icon, title: r.name, sub: titleOf(r.game), value: (i ? tf('Latest') : tf('First')) + ' · ' + day(r.at) } : null)).filter((r): r is Row => !!r))
  const rowsCompare = $derived<Row[]>(w?.prev ? [
    { title: tf('Hours'), sub: tf('{0}: {1}', w.prev.year, hrs(w.prev.secs)), value: hrs(w.secs), frac: w.secs / Math.max(w.secs, w.prev.secs) },
    { title: tf('Sessions'), sub: tf('{0}: {1}', w.prev.year, fmt(w.prev.sessions)), value: fmt(w.sessions), frac: w.sessions / Math.max(w.sessions, w.prev.sessions) },
    { title: tf('Days with play'), sub: tf('{0}: {1}', w.prev.year, fmt(w.prev.days)), value: fmt(w.days), frac: w.days / Math.max(w.days, w.prev.days) },
  ] : [])
  const troTop = (a: number[]) => (a.some(v => v > 0) ? a.reduce((b, v, i) => (v > a[b] ? i : b), 0) : -1)
  const bestTroMonth = $derived(w ? troTop(w.troMonths) : -1)
  const bestTroDay = $derived(w ? troTop(w.troWeekdays) : -1)
  const bestTroHour = $derived(w ? troTop(w.troHours) : -1)
  const gens = $derived(card === 'taste' ? (w?.taste ?? []) : (w?.genres ?? []))
  const maxMonth = $derived(Math.max(1, ...(w?.months ?? [1])))
  const dPrev = $derived(w?.prev ? Math.round(((w.secs - w.prev.secs) / Math.max(1, w.prev.secs)) * 100) : 0)
  const dayMax = $derived(w ? Math.max(1, ...w.weekdays) : 1)

  /** A word or title that is set on one line shrinks until it fits its box, so a long German word never runs out of the scene. */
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

  /** The scene change: the old one fades, the new one is there a moment later; only opacity moves. */
  function swap(_: Element, o: { out?: boolean }) {
    if (reduced) return { duration: o.out ? 80 : 140, css: (t: number) => `opacity:${t}` }
    return { duration: o.out ? 420 : 700, delay: o.out ? 0 : 300, css: (t: number) => `opacity:${o.out ? t * t : t}` }
  }

  /** What each scene counted: said plainly so no number looks more certain than it is. */
  function note(c: CardId): string {
    if (!w) return ''
    const dated = tf('Counted from the {0} plays Obsydyn saw in {1}.', w.sessions, year)
    const total = tf('Hours so far, over all the years, as your launchers count them.')
    // the hours card says itself what is this year and what is all time
    if (c === 'hours' && w.yearSecs !== undefined) return ''
    const launcher = w.all ? total : w.basis === 'dated' ? dated
      : w.basis === 'all' ? tf('Your launchers keep a total, not dates, so this is all-time.')
      : w.since && w.until ? tf('Your launchers keep totals, not dates. Counted from {0} to {1}, the days Obsydyn saved their totals.', day(w.since), day(w.until))
      : w.since ? tf('Your launchers keep totals, not dates. Obsydyn saved their totals on {0}, and this is counted since then.', day(w.since))
      : w.until ? tf('Your launchers keep totals, not dates. Counted until {0}, when Obsydyn saved their totals.', day(w.until))
      : tf('Your launchers keep totals, not dates. Obsydyn saved their totals when the year began, and this is the difference.')
    if (/^p\d$/.test(c)) return launcher
    if (/^m\d$/.test(c)) return w.all ? total : dated
    if (/^r\d$/.test(c)) return tf('Trophy dates come from Steam, your other stores and Obsydyn.')
    switch (c) {
      case 'hours': case 'top': case 'rank': return launcher
      case 'human': case 'stores': case 'taste': case 'forgotten': return total
      case 'firsts': case 'month': case 'rhythm': case 'week': case 'longest': case 'launchers': case 'genres': case 'comeback': return w.all ? total : dated
      case 'library': return tf('New: first seen by Obsydyn in {0}. Played first: no hours from an earlier year.', yl)
      case 'trophies': case 'shelf': return w.all ? tf('Every trophy Obsydyn knows, over all the years.') : tf('Trophy dates come from Steam, your other stores and Obsydyn.')
      case 'tmonth': case 'trhythm': case 'tfirst': case 'tgames': return tf('Trophy dates come from Steam, your other stores and Obsydyn.')
      case 'close': case 'done': return tf('Trophies over all the years, as the stores list them.')
      case 'idle': return tf('No time recorded: a launcher may simply not keep one.')
      case 'age': return tf('Release years as the game databases list them.')
      case 'favs': return tf('The games you marked as favourites.')
      case 'streak': return tf('A day counts when you played at least a minute.')
      case 'style': return tf('Simple rules on your own numbers. Nothing is guessed.')
      case 'compare': return tf('Both years counted from the plays Obsydyn saw.')
      default: return ''
    }
  }
  const sr = $derived(
    !w ? '' : card === 'intro' ? (w.all ? tf('Your time in games') : tf('Your {0} in games', year))
    : card === 'hours' ? tf('{0} played', hrs(bigSecs))
    : card === 'firsts' ? tf('Your year began with {0}', titleOf(w.first?.game ?? ''))
    : card === 'top' ? tf('Your top games: {0}', topG.map(t => t.g.title).join(', '))
    : card === 'month' ? tf('Most played month: {0}', mName(w.bestMonth))
    : card === 'rhythm' ? tf('You play most in the {0}', PARTS[w.bestPart]?.label ?? '')
    : card === 'week' ? tf('Your favourite day: {0}', dName(w.bestDay))
    : card === 'longest' ? tf('Longest session: {0}', hrs(w.longest?.secs ?? 0))
    : card === 'library' ? tf('{0} new games, {1} played first', joinedN, startedN)
    : card === 'trophies' ? tf('{0} trophies', w.tro.n)
    : card === 'streak' ? tf('Longest streak: {0} days', w.streak.best)
    : card === 'launchers' ? w.launchers.map(l => launcherName(l.src) + ' ' + pct(l.share) + '%').join(', ')
    : card === 'genres' ? w.genres.map(g => gname(g.name)).join(', ')
    : card === 'style' ? (w.style?.title ?? '')
    : card === 'final' ? tf('Your Wrapped pictures')
    : '')

  // ---- the last scene: up to four pictures to choose from, saved where the system allows ----
  const PNAME = $derived<Record<PicKey, string>>({ poster: tf('Poster'), wide: tf('Year card'), square: tf('Top five'), shelf: tf('Trophy shelf') })
  const PSZ: Record<PicKey, [number, number]> = { poster: [1080, 1920], wide: [1920, 1080], square: [1080, 1080], shelf: [1080, 1440] }
  let pics = $state<Pics | null>(null), pick = $state<PicKey>('poster')
  const pkeys = $derived((['poster', 'wide', 'square', 'shelf'] as PicKey[]).filter(k => !pics || pics[k]))
  let saved = $state(''), savedNote = $state(''), saving = $state(false), saveErr = $state('')
  // drawn once the numbers are there, so they are ready when the show gets to them
  let drawn = ''
  $effect(() => {
    if (!w) return
    const key = w.year + ':' + w.secs + ':' + w.basis + ':' + w.allTime + ':' + w.since + ':' + w.tro.n + ':' + acc + ':' + locale() + ':' + w.top.map(t => t.id).join(',')
    if (drawn === key) return
    drawn = key
    saved = ''; savedNote = ''; saveErr = ''
    renderAll(w, accentOf(lead)).then(p => { if (drawn === key) pics = p }).catch(() => { drawn = ''; pics = null })
  })
  async function save(all: boolean): Promise<string> {
    if (!pics || saving) return ''
    saving = true; saveErr = ''
    try {
      const todo = all ? pkeys : [pick]
      let path = ''
      for (const k of todo) if (pics[k]) path = await api.saveWrapped(year, pics[k]!, PIC_KIND[k])
      saved = path
      savedNote = (await api.captureSavedNote(path).catch(() => null))?.message ?? ''
      sfx('open')
    } catch {
      // never a raw system error: a human sentence, and the phone is the way around a blocked folder
      saveErr = tf('Obsydyn could not save the picture on this PC. Windows may be protecting the Pictures folder. You can send it to your phone instead.')
    }
    saving = false
    return saved
  }
  async function qr() {
    const p = (pics?.[pick] && (await api.saveWrapped(year, pics[pick]!, PIC_KIND[pick]).catch(() => ''))) || ''
    if (!p) return
    try { share = await api.shareCapture(p); sfx('open') } catch { saveErr = tf('The picture could not be sent to your phone right now. Check that this PC and the phone are on the same Wi-Fi.') }
  }
  const folder = () => api.openScreenshots(saved).catch(() => toast(tf('The folder could not be opened.')))
  $effect(() => {
    if (!share) return
    const end = Date.now() + share.secs * 1000
    left = share.secs
    const i = setInterval(() => { left = Math.max(0, Math.round((end - Date.now()) / 1000)); if (!left) share = null }, 1000)
    return () => clearInterval(i)
  })
  function replay() { sfx('open'); share = null; go(0) }
  const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
  const hintText = $derived(app.input === 'pad' ? tf('[a] next. [b] back. Hold the screen to pause.') : app.input === 'mouse' ? tf('Click for next, click the left edge for back. Hold to pause.') : tf('Right arrow next. Left arrow back.'))
  const barName = (_c: CardId, i: number) => tf('Scene {0} of {1}', i + 1, cards.length)
  /** Recording began late: said once, at the start, so the hours that follow are read right. */
  const recNote = $derived(!w || w.all ? '' : w.thin ? (w.recordedSince ? tf('Obsydyn has been noting your plays since {0}. Time before that is only known as a total.', dayYear(w.recordedSince)) : tf('Obsydyn has not recorded any plays yet, so your hours are totals from your launchers.')) : '')
</script>

<svelte:window onpointermove={moved} />

<div class="wr" class:low={lowFx} class:calm={reduced} class:open class:cfinal={card === 'final'} data-ov bind:clientWidth={vw} bind:clientHeight={vh} style:--wa={acc} style:--ac={acc} style:--ac2="color-mix(in srgb, {acc} 55%, #fff)" role="dialog" aria-label={year === 0 ? tf('Your time in games') : tf('Your {0} in games', year)}>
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
    <div class="wait" role="status"><span class="spin"></span>{tf('Looking back at your year')}</div>
  {:else if info}
    <WrapInfoPage {info} onall={() => openOther(0)} onyear={openOther} onclose={leave} />
  {:else if !w}
    <div class="empty">
      <div class="big word">{tf('Nothing to show yet')}</div>
      <button class="lg-pill pri" data-f data-default onclick={leave}>{tf('Done')}</button>
    </div>
  {:else}
    <div class="world" style:width="1920px" style:height="{Hd}px" style:--cy="{Hd / 2}px" style:transform="translate3d(-50%, -50%, 0) scale({sc})">
      <!-- the top: progress (each bar jumps to its scene), and the controls -->
      <header class="top">
        <div class="bars">
          {#each chapters as g}
            <div class="chg" style:flex="{g.idx.length} 1 0">
              <span class="chl" class:on={chapterOf(card) === g.ch && g.idx.includes(idx)}>{CHN[g.ch]}</span>
              <div class="chb">
                {#each g.idx as i}
                  <button class="seg" data-f tabindex="-1" aria-label={barName(cards[i], i)} onclick={() => jump(i)}>
                    <i class="trk"><b class:run={i === idx && !last && !reduced && !!dur} class:full={i < idx || (i === idx && (last || reduced || !dur))} style:animation-duration="{dur}ms" style:animation-play-state={auto ? 'running' : 'paused'} onanimationend={() => { if (i === idx && auto) go(idx + 1) }}></b></i>
                  </button>
                {/each}
              </div>
            </div>
          {/each}
        </div>
        <div class="bar2">
          <span class="mark"><i class="dot"></i>{tf('Obsydyn Wrapped')} {yl}</span>
          <span class="count lg-num" aria-hidden="true">{pad2(idx + 1)}<em>/{pad2(cards.length)}</em></span>
          {#if (held || paused) && !last}<span class="ps" transition:fade={{ duration: 200 }}>{tf('Paused')}</span>{/if}
          <span class="sp"></span>
          {#if !reduced && !last}<button class="lg-pill lg-float round" data-f onclick={() => (paused = !paused)} aria-label={paused ? tf('Play') : tf('Pause')}><Icon name={paused ? 'play' : 'pause'} size={26} /></button>{/if}
          <button class="lg-pill lg-float round" data-f onclick={leave} aria-label={tf('Close')}><Icon name="x" size={26} /></button>
        </div>
      </header>

      <div class="sr" role="status" aria-live="polite">{sr}</div>

      <!-- the objects of the show: the year as an outlined number behind, and the covers that move from scene to scene -->
      <div class="pcs" aria-hidden="true" style:transform="translate3d({reduced ? 0 : mx * 12}px, {reduced ? 0 : my * 8}px, 0)">
        {#if card === 'intro' && !w.all}<div class="yr" transition:fade={{ duration: reduced ? 80 : 700 }}>{year}</div>{/if}
        {#each pcGames as g (g.id)}
          {@const p = pcStyle(g.id)}
          <div class="pc" style:z-index={p.z} style:opacity={p.o} style:transform="translate3d({p.x - 210}px, {p.y - 315}px, 0) rotate({p.r}deg) scale({p.w / 420})"><WrapCover {g} /><i class="gl"></i></div>
        {/each}
      </div>

      <div class="fg" style:transform="translate3d({reduced ? 0 : mx * 8}px, {reduced ? 0 : my * 5}px, 0)">
        {#key card}
          <section class="card c-{card}" in:swap={{}} out:swap={{ out: true }}>
            {#if card === 'intro'}
              <div class="introtxt">
                {#if w.name}<p class="lead rise" style:--i="0">{w.all ? tf('Everything so far, {0}.', raw(w.name)) : tf('A look back, {0}.', raw(w.name))}</p>{/if}
                <h1 class="giant rise" style:--i="1">{#if w.all}{tf('Your time')}{:else}{tf('Your {0}', year)}{/if}<br />{tf('in games.')}</h1>
                <p class="facts rise" style:--i="3">{[w.dated && w.sessions ? count(w.sessions, 'session') : '', w.played ? count(w.played, 'game') : '', w.tro.n ? count(w.tro.n, 'trophy') : ''].filter(Boolean).join(' · ') || tf('Your launchers and your trophies.')}</p>
                {#if recNote}<p class="small rise" style:--i="5">{recNote}</p>{/if}
              </div>

            {:else if card === 'hours'}
              {#if w.yearSecs === undefined}
                <p class="lead rise" style:--i="0">{w.all || w.basis === 'all' ? tf('In total you have played') : w.since ? tf('Since {0} you played', day(w.since)) : tf('In {0} you played', year)}</p>
                <div class="num rise" style:--i="1"><span class="n"><WrapOdo value={big.n} still={reduced} /></span><span class="u">{unit(big.kind, big.n)}</span></div>
              {:else}
                <div class="pair rise" style:--i="0">
                  <div><p class="lead">{tf('In {0}', year)}</p><span class="n lg-num">{hrs(w.yearSecs)}</span></div>
                  <div><p class="lead">{tf('All time')}</p><span class="n lg-num">{hrs(w.allSecs ?? 0)}</span></div>
                </div>
                {#if w.yearSince}<p class="small rise" style:--i="2">{tf('{0} is recorded since {1}. Earlier play is only part of the all-time figure.', year, day(w.yearSince))}</p>{/if}
              {/if}
              <div class="sub">
                {#if bigSecs >= 86400}<p class="line rise" style:--i="3">{tf('That is {0} without a break.', fmt(days1, 1) + ' ' + tf('days'))}</p>{/if}
                {#if w.dated}
                  <p class="line dim rise" style:--i="4">{tf('{0}, spread across {1}, {2} on average.', count(w.sessions, 'session'), count(w.days, 'day'), hrs(avgSes))}</p>
                  {#if vsPrev}<p class="chip lg-inset rise" style:--i="5">{vsPrev}</p>{/if}
                {:else if w.yearSecs === undefined}
                  <p class="line dim rise" style:--i="4">{tf('Launchers keep a total, not the days you played.')}</p>
                {/if}
                {#if w.human}<p class="chip lg-inset rise" style:--i="6">{tf('That is {0}.', humanLine(w.human))}</p>{/if}
              </div>
              {#if w.dated}<div class="lw rise" style:--i="7"><WrapLights {w} {acc} still={reduced} /></div>{/if}
              {#if w.yearSecs === undefined && w.dated && w.lifetime - w.secs > 5 * 3600 && w.lifetime > w.secs * 1.2}<p class="small rise" style:--i="8">{tf('In total, over all the years, your launchers count {0}.', hrs(w.lifetime))}</p>{/if}

            {:else if card === 'human' && w.humanTop[0]}
              <div class="split">
                <div class="half">
                  <p class="lead rise" style:--i="0">{tf('Your most played game, so far')}</p>
                  <h2 class="title rise" style:--i="1" use:fitText={titleOf(w.humanTop[0].game)}>{titleOf(w.humanTop[0].game)}</h2>
                  <p class="hrs rise lg-num" style:--i="2">{hrs(w.humanTop[0].secs)}</p>
                  <p class="line rise" style:--i="3">{tf('That is {0}.', humanLine(w.humanTop[0].h))}</p>
                </div>
                {#if rowsHuman.length}<div class="pn"><WrapRows rows={rowsHuman} low={lowFx} /></div>{/if}
              </div>

            {:else if card === 'firsts'}
              {@const g = byId(w.first?.game ?? '')}
              <div class="side">
                <p class="lead rise" style:--i="0">{tf('Your year began with')}</p>
                <h2 class="title rise" style:--i="1" use:fitText={g?.title}>{g?.title ?? ''}</h2>
                {#if w.first}<p class="line rise" style:--i="2">{tf('On {0}, at {1}.', dayLong(w.first.at), clock(w.first.at))}</p>{/if}
                <p class="line dim rise" style:--i="3">{tf('{0} followed.', count(Math.max(0, w.sessions - 1), 'session'))}</p>
              </div>

            {:else if card === 'month'}
              <p class="lead rise" style:--i="0">{tf('Your biggest month was')}</p>
              <h2 class="giant word rise" style:--i="1" use:fitText={mName(w.bestMonth)}>{mName(w.bestMonth)}</h2>
              <p class="line rise" style:--i="2">{tf('{0}, {1}% of your year.', hrs(w.months[w.bestMonth]), pct(w.months[w.bestMonth] / Math.max(1, w.secs)))}{#if monthG}<span class="led">{tf('Led by {0}.', monthG.title)}</span>{/if}</p>
              <div class="chart rise" style:--i="3"><WrapBars values={w.months} labels={w.months.map((_, m) => mName(m, 'short'))} best={w.bestMonth} shown={hrs(w.months[w.bestMonth])} height={300} /></div>

            {:else if card === 'rhythm'}
              <div class="two">
                <div class="ringbox rise" style:--i="0"><WrapRing hours={w.hourOfDay} best={w.bestPart} share={w.parts[w.bestPart].secs / Math.max(1, w.secs)} label={tr(PARTS[w.bestPart].hours)} {acc} still={reduced} /></div>
                <div class="half">
                  <p class="lead rise" style:--i="0">{tf('You play most in the')}</p>
                  <h2 class="giant word rise" style:--i="1" use:fitText={tr(PARTS[w.bestPart].label)}>{tr(PARTS[w.bestPart].label)}</h2>
                  <p class="line rise" style:--i="2">{tf('{0}% of your hours, {1}.', pct(w.parts[w.bestPart].secs / Math.max(1, w.secs)), tr(PARTS[w.bestPart].hours))}</p>
                  <ul class="chips">
                    {#each w.parts as p, i}
                      <li class="lg-inset rise" class:hit={i === w.bestPart} style:--i={3 + i}><span>{tr(PARTS[i].label)}</span><b class="lg-num">{pct(p.secs / Math.max(1, w.secs))}%</b></li>
                    {/each}
                  </ul>
                  {#if w.peakHour >= 0}<p class="line dim rise" style:--i="8">{tf('Your busiest hour: {0}.', hourLabel(w.peakHour))}</p>{/if}
                </div>
              </div>

            {:else if card === 'week'}
              <p class="lead rise" style:--i="0">{tf('Your favourite day is')}</p>
              <h2 class="giant word rise" style:--i="1" use:fitText={dName(w.bestDay)}>{dName(w.bestDay)}</h2>
              <p class="line rise" style:--i="2">{tf('{0}% of your hours.', pct(w.weekdays[w.bestDay] / Math.max(1, w.secs)))}{#if w.weekendShare >= 0.4}<span class="led">{tf('{0}% of your hours were on a Saturday or Sunday.', pct(w.weekendShare))}</span>{/if}</p>
              <div class="bubs" role="img" aria-label={tf('Play time on each day of the week')}>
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
              <p class="lead rise" style:--i="0">{tf('Your longest session lasted')}</p>
              <div class="num mid rise" style:--i="1">
                {#if t.h}<span class="n"><WrapOdo value={t.h} still={reduced} /></span><span class="u">{tf('h')}</span>{/if}
                <span class="n"><WrapOdo value={t.m} still={reduced} /></span><span class="u">{tf('min')}</span>
              </div>
              {#if g}<p class="line rise" style:--i="3"><b>{g.title}</b> · {dayLong(w.longest.at)}</p>{/if}
              <div class="rise nw" style:--i="4"><WrapNight start={w.longest.at} end={w.longest.end} still={reduced} /></div>
              {#if w.bestDayOfYear && w.bestDayOfYear.secs >= 3 * 3600}<p class="small rise" style:--i="6">{tf('Your biggest day was {0}, with {1} of play.', day(w.bestDayOfYear.at), hrs(w.bestDayOfYear.secs))}</p>{/if}

            {:else if card === 'streak'}
              <p class="lead rise" style:--i="0">{tf('Your longest streak')}</p>
              <div class="num rise" style:--i="1"><span class="n"><WrapOdo value={w.streak.best} still={reduced} /></span><span class="u">{unit('day', w.streak.best)}</span></div>
              <p class="line rise" style:--i="3">{tf('in a row, from {0} to {1}.', day(w.streak.from), day(w.streak.to))}</p>
              <div class="rise wv" style:--i="4"><WrapWave {w} still={reduced} /></div>
              <p class="line dim rise" style:--i="6">{tf('{0} with play in {1}.', count(w.days, 'day'), year)}</p>

            {:else if card === 'comeback' && w.comeback}
              <div class="side">
                <p class="lead rise" style:--i="0">{tf('You came back to')}</p>
                <h2 class="title rise" style:--i="1" use:fitText={titleOf(w.comeback.game)}>{titleOf(w.comeback.game)}</h2>
                <p class="hrs rise lg-num" style:--i="2">{tf('after {0} away', count(w.comeback.gapDays, 'day'))}</p>
                <p class="line rise" style:--i="3">{tf('Last played on {0}, back on {1}.', dayYear(w.comeback.lastAt), dayYear(w.comeback.backAt))}</p>
                <p class="line dim rise" style:--i="4">{tf('Since then: {0}.', hrs(w.comeback.secs))}</p>
              </div>

            {:else if card === 'library'}
              <div class="side left">
                <div class="num rise" style:--i="0"><span class="n"><WrapOdo value={libN} still={reduced} /></span></div>
                {#if startedN}
                  <p class="lead rise" style:--i="1">{tn(startedN, 'game you played for the first time', 'games you played for the first time', 'games you played for the first time (few)')}</p>
                {:else}
                  <p class="lead rise" style:--i="1">{joinedN === 1 ? tf('new game joined your library') : tf('new games joined your library')}</p>
                {/if}
                {#if !(libIds.length === 1 && w.discovery?.game === libIds[0])}<p class="line dim rise" style:--i="3">{listOf(names(libIds, 4))}</p>{/if}
                {#if w.discovery}<p class="line rise" style:--i="4">{tf('Your newest find: {0}, first played on {1}, {2} since.', titleOf(w.discovery.game), day(w.discovery.at), hrs(w.discovery.secs))}</p>{/if}
              </div>

            {:else if card === 'stores'}
              <div class="split">
                <div class="half">
                  <p class="lead rise" style:--i="0">{tf('Your library lives in')}</p>
                  <h2 class="giant word rise" style:--i="1" use:fitText={launcherName(w.stores[0].src)}>{launcherName(w.stores[0].src)}</h2>
                  <p class="line rise" style:--i="2">{tf('{0}, and {1} so far.', count(w.stores[0].games, 'game'), hrs(w.stores[0].secs))}</p>
                </div>
                <div class="pn"><WrapRows rows={rowsStores} low={lowFx} /></div>
              </div>

            {:else if (card === 'genres' || card === 'taste') && gens.length}
              <p class="lead rise" style:--i="0">{card === 'taste' ? tf('Over all the years you live for') : tf('You live for')}</p>
              <h2 class="giant word rise" style:--i="1" use:fitText={gname(gens[0].name)}>{gname(gens[0].name)}</h2>
              <p class="line rise" style:--i="2">{tf('{0}% of your hours.', pct(gens[0].share))}</p>
              <ul class="gen">
                {#each gens.slice(1) as g, i}
                  <li class="rise" style:--i={3 + i}><b>{gname(g.name)}</b><span class="lg-num">{pct(g.share)}%</span></li>
                {/each}
              </ul>

            {:else if card === 'age' && w.age}
              <div class="split">
                <div class="half">
                  <p class="lead rise" style:--i="0">{tf('Your library spans')}</p>
                  <div class="num rise" style:--i="1"><span class="n"><WrapOdo value={w.age.newest.year - w.age.oldest.year} still={reduced} /></span><span class="u">{tf('years')}</span></div>
                  <p class="line rise" style:--i="3">{tf('of games.')}</p>
                </div>
                <div class="pn"><WrapRows rows={rowsAge} low={lowFx} /></div>
              </div>

            {:else if card === 'forgotten' && w.forgotten}
              <div class="side">
                <p class="lead rise" style:--i="0">{tf('Not touched since')}</p>
                <h2 class="giant word rise" style:--i="1" use:fitText={monthYear(w.forgotten.a)}>{monthYear(w.forgotten.a)}</h2>
                <p class="line rise" style:--i="2">{tf('{0}: you put {1} into it.', titleOf(w.forgotten.game), hrs(w.forgotten.b))}</p>
                <p class="line dim rise" style:--i="3">{tf('Maybe it is time to go back.')}</p>
              </div>

            {:else if card === 'favs'}
              <div class="side left">
                <p class="lead rise" style:--i="0">{tf('You starred')}</p>
                <div class="num rise" style:--i="1"><span class="n"><WrapOdo value={w.favs.length} still={reduced} /></span><span class="u">{unit('game', w.favs.length)}</span></div>
                <p class="line dim rise" style:--i="3">{listOf(names(w.favs, 4))}</p>
              </div>

            {:else if card === 'idle'}
              <div class="side left">
                <p class="lead rise" style:--i="0">{tf('No time recorded for')}</p>
                <div class="num rise" style:--i="1"><span class="n"><WrapOdo value={w.idle.n} still={reduced} /></span><span class="u">{unit('game', w.idle.n)}</span></div>
                <p class="line dim rise" style:--i="3">{tf('Among them: {0}.', listOf(names(w.idle.ids, 3)))}</p>
              </div>

            {:else if card === 'trophies'}
              <div class="split tro">
                <div class="half">
                  <p class="lead rise" style:--i="0">{w.all ? tf('In total you earned') : tf('You earned')}</p>
                  <div class="num rise" style:--i="1"><span class="n"><WrapOdo value={w.tro.n} still={reduced} /></span><span class="u">{unit('trophy', w.tro.n)}</span></div>
                  <ul class="tiers rise" style:--i="3">
                    {#each ['platinum', 'gold', 'silver', 'bronze'] as k}
                      {#if w.tro.tiers[k as 'gold']}<li><WrapMedal tier={k as 'gold'} size={72} /><b class="lg-num">{w.tro.tiers[k as 'gold']}</b><span>{tr(k === 'platinum' ? 'Platinum' : k === 'gold' ? 'Gold' : k === 'silver' ? 'Silver' : 'Bronze')}</span></li>{/if}
                    {/each}
                  </ul>
                  {#if w.tro.bestDay}<p class="line dim rise" style:--i="5">{tf('Your best day: {0}, with {1}.', day(w.tro.bestDay.at), count(w.tro.bestDay.n, 'trophy'))}</p>{/if}
                </div>
                {#if w.tro.rarest && w.tro.rarest.pct !== null && !cards.includes('shelf') && !cards.includes('r1')}
                  <div class="rarecol">
                    <p class="lead rise" style:--i="2">{tf('Your rarest one')}</p>
                    <WrapRows rows={[{ tier: w.tro.rarest.tier, icon: w.tro.rarest.icon, title: w.tro.rarest.name, sub: titleOf(w.tro.rarest.game), value: tf('Only {0}% of players have it.', rarePct(w.tro.rarest.pct)) }]} delay={3} low={lowFx} />
                  </div>
                {/if}
              </div>

            {:else if card === 'tmonth'}
              <p class="lead rise" style:--i="0">{tf('You collected the most trophies in')}</p>
              <h2 class="giant word rise" style:--i="1" use:fitText={mName(bestTroMonth)}>{mName(bestTroMonth)}</h2>
              <p class="line rise" style:--i="2">{tf('{0}, {1}% of your trophies this year.', count(w.troMonths[bestTroMonth], 'trophy'), pct(w.troMonths[bestTroMonth] / Math.max(1, w.tro.n)))}</p>
              <div class="chart rise" style:--i="3"><WrapBars values={w.troMonths} labels={w.troMonths.map((_, m) => mName(m, 'short'))} best={bestTroMonth} shown={fmt(w.troMonths[bestTroMonth])} height={300} /></div>

            {:else if card === 'trhythm'}
              <p class="lead rise" style:--i="0">{tf('You collect trophies most on')}</p>
              <h2 class="giant word rise" style:--i="1" use:fitText={dName(bestTroDay)}>{dName(bestTroDay)}</h2>
              <p class="line rise" style:--i="2">{tf('{0} of your trophies came on that day.', pct(w.troWeekdays[bestTroDay] / Math.max(1, w.tro.n)) + '%')}{#if bestTroHour >= 0}<span class="led">{tf('Most of them around {0}.', hourLabel(bestTroHour))}</span>{/if}</p>
              <div class="chart rise" style:--i="3"><WrapBars values={w.troWeekdays} labels={w.troWeekdays.map((_, d) => dName(d, 'short'))} best={bestTroDay} shown={fmt(w.troWeekdays[bestTroDay])} height={260} /></div>

            {:else if card === 'tfirst' && w.troFirst && w.troLast}
              <div class="split">
                <div class="half">
                  <p class="lead rise" style:--i="0">{tf('Your trophy year began on')}</p>
                  <h2 class="giant word rise" style:--i="1" use:fitText={day(w.troFirst.at)}>{day(w.troFirst.at)}</h2>
                  <p class="line rise" style:--i="2">{tf('The latest one came on {0}.', day(w.troLast.at))}</p>
                </div>
                <div class="pn"><WrapRows rows={rowsFirst} low={lowFx} /></div>
              </div>

            {:else if card === 'shelf'}
              <div class="split">
                <div class="half">
                  <p class="lead rise" style:--i="0">{tf('Your rarest trophies')}</p>
                  {#if w.tro.rarest?.pct != null}<h2 class="giant rise" style:--i="1">{rarePct(w.tro.rarest.pct)}%</h2>
                  <p class="line rise" style:--i="2">{tf('of players have the rarest of them.')}</p>{/if}
                </div>
                <div class="pn"><WrapRows rows={rowsShelf} low={lowFx} /></div>
              </div>

            {:else if card === 'tgames'}
              <div class="split">
                <div class="half">
                  <p class="lead rise" style:--i="0">{tf('You collected trophies in')}</p>
                  <div class="num rise" style:--i="1"><span class="n"><WrapOdo value={w.troGames.length} still={reduced} /></span><span class="u">{unit('game', w.troGames.length)}</span></div>
                  <p class="line rise" style:--i="3">{tf('So these were the games you played in {0}.', yl)}</p>
                </div>
                <div class="pn"><WrapRows rows={rowsGames} low={lowFx} /></div>
              </div>

            {:else if card === 'close' && w.close[0]}
              <div class="split">
                <div class="half">
                  <p class="lead rise" style:--i="0">{tf('Almost there')}</p>
                  <h2 class="giant rise" style:--i="1">{pct(w.close[0].a / w.close[0].b)}%</h2>
                  <p class="line rise" style:--i="2">{tf('{0} is {1} from 100%.', titleOf(w.close[0].game), count(w.close[0].b - w.close[0].a, 'trophy'))}</p>
                </div>
                <div class="pn"><WrapRows rows={rowsClose} low={lowFx} /></div>
              </div>

            {:else if card === 'done'}
              <div class="side left">
                <p class="lead rise" style:--i="0">{w.all ? tf('You finished') : tf('In {0} you finished', year)}</p>
                <div class="num rise" style:--i="1"><span class="n"><WrapOdo value={w.finished.length} still={reduced} /></span><span class="u">{unit('game', w.finished.length)}</span></div>
                <p class="line dim rise" style:--i="3">{tf('Every trophy earned in {0}.', listOf(names(w.finished, 3)))}</p>
              </div>

            {:else if card === 'launchers'}
              <p class="lead rise" style:--i="0">{tf('Your year ran through {0}.', count(w.launchers.length, 'launcher'))}</p>
              <div class="slices">
                {#each w.launchers as l, i (l.src)}
                  {@const g = byId(l.lead)}
                  <div class="slice rise" style:--i={1 + i} style:flex="{Math.max(0.22, l.share)} 1 0">
                    {#if g}<div class="sl-pic"><WrapCover {g} ratio={0.55} /></div>{/if}
                    <div class="sl-txt">
                      <span class="sl-pct lg-num">{pct(l.share)}<em>%</em></span>
                      <b>{launcherName(l.src)}</b>
                      <span>{hrs(l.secs)} · {count(l.games, 'game')}</span>
                    </div>
                  </div>
                {/each}
              </div>

            {:else if card === 'top'}
              <div class="podtxt">
                <p class="lead rise" style:--i="0">{topG.length < 2 ? (w.basis === 'all' ? tf('The game with the most hours overall.') : tf('Your game of {0}', yl)) : w.basis === 'all' ? tf('These {0} have the most hours overall.', topG.length) : w.since ? tf('These {0} took most of your time since {1}.', topG.length, day(w.since)) : tf('These {0} took most of your {1}.', topG.length, yl)}</p>
              </div>
              {#if topG[0]}
                <div class="pt first"><span class="rk one">1</span><h2 class="title rise" style:--i="2" use:fitText={topG[0].g.title}>{topG[0].g.title}</h2><p class="hrs rise lg-num" style:--i="3">{hrs(topG[0].secs)}</p></div>
                {#if rowsTop.length}<div class="pn abs"><WrapRows rows={rowsTop} low={lowFx} delay={4} /></div>{/if}
              {/if}

            {:else if pn >= 0 && topG[pn]}
              {@const t = topG[pn]}
              {@const tg = w.troGames.find(x => x.game === t.id)}
              <div class="side">
                <p class="lead rise" style:--i="0">{tf('Number {0}', pn + 1)}</p>
                <h2 class="title rise" style:--i="1" use:fitText={t.g.title}>{t.g.title}</h2>
                <p class="hrs rise lg-num" style:--i="2">{hrs(t.secs)}</p>
                <p class="line rise" style:--i="3">{tf('{0}% of your hours.', pct(t.secs / Math.max(1, bigSecs)))}</p>
                <div class="chips2 rise" style:--i="4">
                  {#if t.sessions > 0}<span class="chip lg-inset">{count(t.sessions, 'session')}</span>{/if}
                  {#if tg}<span class="chip lg-inset">{tf('{0} of {1} trophies', tg.a, tg.b)}</span>{/if}
                  {#if t.sessions > 0}<span class="chip lg-inset">{tf('{0} per session on average', hrs(t.secs / t.sessions))}</span>{/if}
                </div>
              </div>

            {:else if mi >= 0 && monthsX[mi] !== undefined}
              {@const mm = monthsX[mi]}
              {@const lg = byId(w.monthLead[mm] ?? '')}
              <div class="side">
                <p class="lead rise" style:--i="0">{mi === 0 ? tf('Next came') : tf('Then came')}</p>
                <h2 class="giant word rise" style:--i="1" use:fitText={mName(mm)}>{mName(mm)}</h2>
                <p class="line rise" style:--i="2">{tf('{0}, {1}% of your year.', hrs(w.months[mm]), pct(w.months[mm] / Math.max(1, w.secs)))}</p>
                {#if lg}<p class="line dim rise" style:--i="3">{tf('Led by {0}.', lg.title)}</p>{/if}
              </div>

            {:else if rn >= 0 && w.tro.rare[rn]}
              {@const rt = w.tro.rare[rn]}
              <div class="split">
                <div class="half">
                  <p class="lead rise" style:--i="0">{tf('Rare find {0}', rn + 1)}</p>
                  <h2 class="giant rise" style:--i="1">{rarePct(rt.pct ?? 100)}%</h2>
                  <p class="line rise" style:--i="2">{tf('of players have it.')}</p>
                </div>
                <div class="pn"><WrapRows rows={[{ tier: rt.tier, icon: rt.icon, title: rt.name, sub: titleOf(rt.game), value: tf('Earned on {0}.', day(rt.at)) }]} low={lowFx} /></div>
              </div>

            {:else if card === 'compare' && w.prev}
              <div class="split">
                <div class="half">
                  <p class="lead rise" style:--i="0">{tf('{0} compared with {1}', year, w.prev.year)}</p>
                  <h2 class="giant rise" style:--i="1">{dPrev >= 0 ? '+' : '−'}{fmt(Math.abs(dPrev))}%</h2>
                  <p class="line rise" style:--i="2">{tf('more or less play, hour for hour.')}</p>
                </div>
                <div class="pn"><WrapRows rows={rowsCompare} low={lowFx} /></div>
              </div>

            {:else if card === 'style' && w.style}
              <div class="styw">
                <div class="styl">
                  <p class="lead rise" style:--i="0">{tf('Your play style')}</p>
                  <h2 class="giant word rise" style:--i="2" use:fitText={w.style.title}>{w.style.title}</h2>
                  <p class="line rise" style:--i="3">{w.style.why}</p>
                </div>
                <div class="proof">
                  <div class="orbit rise" style:--i="1" aria-hidden="true"><i class="rg r1"></i><i class="rg r2"></i><span class="orb"><Icon name={w.style.icon} size={84} sw={1.2} /></span></div>
                  <ul class="rise" style:--i="4">
                    {#if w.dated && w.days}<li><b class="lg-num">{fmt(w.days)}</b><span>{unit('day', w.days)} {tf('with play')}</span></li>{/if}
                    {#if w.dated && w.sessions}<li><b class="lg-num">{fmt(w.sessions)}</b><span>{unit('session', w.sessions)}</span></li>{/if}
                    {#if w.dated && w.sessions}<li><b class="lg-num" style="white-space: nowrap">{hrs(avgSes)}</b><span>{tf('per session on average')}</span></li>{/if}
                    {#if !w.dated && w.tro.n}<li><b class="lg-num">{fmt(w.tro.n)}</b><span>{unit('trophy', w.tro.n)}</span></li>{/if}
                    {#if !w.dated && w.played}<li><b class="lg-num">{fmt(w.played)}</b><span>{unit('game', w.played)} {tf('played so far')}</span></li>{/if}
                  </ul>
                </div>
              </div>

            {:else if card === 'final'}
              <div class="fin">
                {#if share}
                  <div class="fh">
                    <WrapGlitch text={w.all ? tf('That was your time so far.') : tf('That was your {0}.', year)} still={reduced} />
                    <p class="line dim rise" style:--i="2">{tf('Same Wi-Fi as this PC. One download, {0} left.', mmss(left))}</p>
                  </div>
                  <div class="qrrow rise" style:--i="3"><div class="qrbox">{@html share.qr}</div></div>
                  <div class="acts rise" style:--i="4"><button class="lg-pill sm" data-f data-default onclick={() => (share = null)}>{tf('Back')}</button></div>
                {:else}
                  <div class="fcols">
                    <div class="prev rise" style:--i="1">
                      {#key pick}<span class="pframe" style:aspect-ratio="{PSZ[pick][0]} / {PSZ[pick][1]}">{#if pics?.[pick]}<img src={pics[pick]} alt={PNAME[pick]} draggable="false" />{:else}<span class="spin"></span>{/if}</span>{/key}
                    </div>
                    <div class="fright">
                      <div class="fh">
                        <WrapGlitch text={w.all ? tf('That was your time so far.') : tf('That was your {0}.', year)} still={reduced} />
                        <p class="line dim rise" style:--i="2">{tf('Choose the picture you like, then keep it.')}</p>
                      </div>
                      <div class="fan rise" style:--i="3" role="radiogroup" aria-label={tf('Your Wrapped pictures')}>
                        {#each pkeys as k, n}
                          <button class="pk" class:sel={pick === k} role="radio" aria-checked={pick === k} data-f data-default={n === 0 ? true : undefined} onclick={() => (pick = k)}>
                            <span class="thumb" style:aspect-ratio="{PSZ[k][0]} / {PSZ[k][1]}">{#if pics?.[k]}<img src={pics[k]} alt={PNAME[k]} draggable="false" />{/if}</span>
                            <span class="cap">{PNAME[k]}</span>
                          </button>
                        {/each}
                      </div>
                      {#if saveErr}<p class="msg err rise" style:--i="4">{saveErr}</p>
                      {:else if saved}<p class="msg rise" style:--i="4">{savedNote || tf('Saved in {0}.', saved.replace(/[\\/][^\\/]*$/, '').split(/[\\/]/).slice(-2).join(' / '))}</p>{/if}
                      <div class="acts rise" style:--i="5">
                        <button class="lg-pill sm pri" data-f disabled={!pics?.[pick] || saving} onclick={() => save(false)}><Icon name="image" size={24} />{tf('Save this')}</button>
                        {#if pkeys.length > 1}<button class="lg-pill sm" data-f disabled={!pics || saving} onclick={() => save(true)}><Icon name="image" size={24} />{tf('Save all')}</button>{/if}
                        <button class="lg-pill sm" data-f disabled={!pics?.[pick] || saving} onclick={qr}><Icon name="phone" size={24} />{tf('Show QR')}</button>
                      </div>
                      <div class="acts rise" style:--i="6">
                        {#if saved}<button class="lg-pill sm quiet" data-f onclick={folder}><Icon name="folder" size={24} />{tf('Open folder')}</button>{/if}
                        <button class="lg-pill sm quiet" data-f onclick={replay}><Icon name="refresh" size={24} />{tf('Watch again')}</button>
                        <button class="lg-pill sm quiet" data-f onclick={leave}>{tf('Done')}</button>
                      </div>
                    </div>
                  </div>
                {/if}
              </div>
            {/if}

            {#if card !== 'final' && note(card)}<p class="note rise" style:--i="9">{note(card)}</p>{/if}
          </section>
        {/key}
      </div>
      {#if hint && !last}<p class="hint" transition:fade={{ duration: 500 }}><HintText text={hintText} /></p>{/if}
    </div>

    {#if !last}
      <button class="stage" bind:this={stage} data-f data-adj data-default aria-label={tf('Next scene')} onclick={stageClick}
        onpointerdown={holdStart} onpointerup={holdEnd} onpointerleave={holdEnd} onpointercancel={holdEnd}></button>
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
  .pic0 { position: absolute; inset: 0; transition: transform 2.2s var(--ease), opacity 1.4s var(--ease); will-change: transform; opacity: 1; }
  .open .pic0 { opacity: 1; }
  .kb { position: absolute; inset: 0; animation: wr-kb 36s ease-in-out infinite alternate; }
  @keyframes wr-kb { from { transform: scale(1) translate3d(0, 0, 0); } to { transform: scale(1.1) translate3d(-1.5%, -1%, 0); } }
  .ambin :global(.art), .pic0 :global(.art), .kb :global(.art) { position: absolute; inset: 0; }
  .tint { position: absolute; inset: 0; background: radial-gradient(90% 80% at 85% 10%, color-mix(in srgb, var(--wa) 30%, transparent), transparent 62%); transition: background 1.4s; mix-blend-mode: screen; opacity: 0.8; }
  .shade { position: absolute; inset: 0; background:
    linear-gradient(90deg, rgba(5, 6, 11, 0.9) 0%, rgba(5, 6, 11, 0.72) 42%, rgba(5, 6, 11, 0.3) 74%, rgba(5, 6, 11, 0.36) 100%),
    linear-gradient(0deg, rgba(5, 6, 11, 0.95) 0%, rgba(5, 6, 11, 0.62) 30%, rgba(5, 6, 11, 0.2) 56%, transparent 70%),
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
  .bar2 { display: flex; align-items: center; gap: 18px; margin-top: 2px; }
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
  :global(.wr .rise) { animation: wr-rise 1s calc(var(--i, 0) * 110ms + 460ms) var(--ease) both; }
  @keyframes -global-wr-rise { from { opacity: 0; transform: translate3d(0, 34px, 0); } to { opacity: 1; transform: none; } }

  .lead { font-size: 40px; font-weight: 520; color: rgba(244, 246, 251, 0.92); letter-spacing: -0.015em; line-height: 1.16; max-width: 1300px; text-wrap: balance; }
  .giant.word { word-spacing: 0.08em; }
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
  .introtxt { max-width: 780px; display: flex; flex-direction: column; gap: 10px; }
  .c-intro .giant { margin-top: 4px; }

  /* hours */
  .c-hours { gap: 8px; }
  .sub { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 14px; }
  .sub .line { flex: 0 0 100%; }
  .c-hours .num { height: 250px; }
  .c-hours .num .n { font-size: 280px; margin-bottom: -28px; }
  .lw { margin-top: 16px; }
  .c-hours .small { margin-top: 4px; }

  /* firsts / library: the cover stands left or right of the words */
  .side { margin-left: 0; display: flex; flex-direction: column; gap: 16px; max-width: 980px; }
  .side.left { margin-left: 0; max-width: 780px; }
  /* the covers fan out on the right: the lines beside them stay narrow, so no text runs under a cover */
  .c-favs .line, .c-library .line, .c-idle .line, .c-done .line { max-width: 640px; }
  .c-library .num .n { font-size: 300px; }

  /* months: pillars of the cover of the game that led each month */
  .pils { display: flex; gap: 20px; align-items: flex-end; height: 420px; margin-top: 14px; }
  .pil { flex: 1; min-width: 0; display: flex; flex-direction: column; align-items: center; gap: 12px; height: 100%; justify-content: flex-end; }
  .stack { flex: 1; display: flex; flex-direction: column; justify-content: flex-end; align-items: center; width: 100%; gap: 10px; }
  .bar { position: relative; width: 100%; border-radius: 22px 22px 8px 8px; overflow: hidden; animation: wr-pil 1.1s calc(var(--i) * 70ms + 800ms) var(--ease) both; box-shadow: inset 0 0 0 1.5px rgba(255, 255, 255, 0.18), 0 20px 40px rgba(0, 0, 0, 0.45); }
  .bar::after { content: ''; position: absolute; inset: 0; background: rgba(5, 6, 11, 0.52); }
  .barin { position: absolute; left: 0; right: 0; top: 0; height: 330px; }
  .barin :global(.art) { position: absolute; inset: 0; }
  .nub { display: block; width: 100%; height: 6px; border-radius: 3px; background: rgba(255, 255, 255, 0.18); }
  .pv { font-size: 34px; font-weight: 780; color: #fff; white-space: nowrap; }
  .pm { font-size: 24px; font-weight: 560; color: #fff; text-shadow: 0 0 10px rgba(0,0,0,0.95), 0 1px 3px rgba(0,0,0,0.9); }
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
  .tiers { list-style: none; display: grid; grid-template-columns: repeat(4, auto); justify-content: start; gap: 12px 34px; margin-top: 22px; padding: 0; }
  .tiers li { display: flex; align-items: center; gap: 12px; font-size: 24px; color: #fff; text-shadow: 0 0 10px rgba(0,0,0,0.95), 0 1px 3px rgba(0,0,0,0.9); }
  .tiers b { font-size: 48px; font-weight: 800; color: #fff; }
  .medal { width: 84px; height: 84px; display: block; filter: drop-shadow(0 0 22px rgba(255, 255, 255, 0.25)); animation: wr-float 5s ease-in-out infinite alternate; }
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
  .sl-txt b { font-size: 32px; font-weight: 750; letter-spacing: -0.02em; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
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

  /* the end scene: the headline glitches in, two pictures side by side, one row of buttons, all centred */
  .c-final { top: 110px; bottom: 60px; align-items: center; text-align: center; }
  .fin { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 22px; width: 100%; height: 100%; }
  .fh { display: flex; flex-direction: column; align-items: center; gap: 10px; max-width: 1500px; }
  .picks { display: flex; gap: 70px; align-items: flex-end; justify-content: center; }
  .pk { display: flex; flex-direction: column; align-items: center; gap: 14px; background: none; border: 0; padding: 0; color: inherit; cursor: pointer; font: inherit; border-radius: 40px; }
  .frame { position: relative; display: grid; place-items: center; height: var(--ph); border-radius: 36px; overflow: hidden; background: rgba(0, 0, 0, 0.45); box-shadow: 0 40px 90px -20px rgba(0, 0, 0, 0.8), inset 0 0 0 1.5px rgba(255, 255, 255, 0.2); transition: transform 0.5s var(--ease), box-shadow 0.5s var(--ease); }
  .frame img { height: 100%; width: 100%; display: block; object-fit: contain; }
  .cap { display: inline-flex; align-items: center; gap: 8px; font-size: 28px; font-weight: 650; color: rgba(244, 246, 251, 0.9); min-height: 34px; }
  .acts { display: flex; flex-wrap: nowrap; gap: 14px; justify-content: center; align-items: center; }
  .msg { font-size: 26px; line-height: 1.35; max-width: 1100px; color: rgba(244, 246, 251, 0.92); margin: 0; }
  .msg.err { color: #ffd9a8; }
  .qrrow { display: flex; justify-content: center; }
  .qrbox { width: 400px; height: 400px; border-radius: 34px; background: #fff; padding: 20px; box-shadow: 0 0 0 10px rgba(255, 255, 255, 0.07), 0 0 90px color-mix(in srgb, var(--wa) 35%, transparent); }
  .qrbox :global(svg) { width: 100%; height: 100%; display: block; }
  .lg-pill[disabled] { opacity: 0.5; pointer-events: none; }
  /* the last scene shows the art only blurred, so no logo of it ever lies behind a button or a line of text */
  .cfinal .pic0 { opacity: 0; }

  /* split scenes: the words on the left, one glass panel on the right */
  .split { display: grid; grid-template-columns: minmax(0, 1fr) 760px; gap: 80px; align-items: center; }
  .split.tro { grid-template-columns: minmax(0, 1.1fr) 640px; }
  .pn { display: flex; justify-content: flex-end; }
  .pn.abs { position: absolute; left: 1020px; top: calc(var(--cy) - 300px); width: 760px; z-index: 2; }
  .rarecol { display: flex; flex-direction: column; gap: 18px; }
  .chart { margin-top: 20px; }
  .c-top .pt.first .title { font-size: 104px; }


  /* chapters: a name over each group of thin progress lines */
  .bars { display: flex; gap: 22px; align-items: flex-end; }
  .chg { min-width: 0; display: flex; flex-direction: column; gap: 0; }
  .chl { font-size: 18px; font-weight: 650; letter-spacing: 0.06em; text-transform: uppercase; color: rgba(244, 246, 251, 0.6); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; transition: color 0.4s; padding-left: 2px; }
  .chl.on { color: #fff; }
  .chb { display: flex; gap: 4px; }
  .chb .seg { padding: 8px 0; }
  .chips2 { display: flex; flex-wrap: wrap; gap: 12px; margin-top: 10px; }
  .chips2 .chip { align-self: auto; }
  /* the end: the preview of the chosen picture, and the pictures as a small fan */
  .fcols { display: grid; grid-template-columns: 700px minmax(0, 1fr); gap: 80px; align-items: center; width: 100%; max-width: 1700px; }
  .prev { display: grid; place-items: center; height: 760px; }
  .pframe { display: block; max-width: 700px; max-height: 760px; height: 100%; border-radius: 34px; overflow: hidden; background: rgba(0, 0, 0, 0.5); box-shadow: 0 40px 90px -20px rgba(0, 0, 0, 0.85), inset 0 0 0 1.5px rgba(255, 255, 255, 0.22), 0 0 100px color-mix(in srgb, var(--wa) 28%, transparent); animation: wr-pf 0.6s var(--ease) both; }
  .pframe[style*='1920 / 1080'] { height: auto; width: 700px; }
  .pframe img { width: 100%; height: 100%; display: block; object-fit: contain; }
  @keyframes wr-pf { from { opacity: 0; transform: scale(0.97); } to { opacity: 1; transform: none; } }
  .fright { display: flex; flex-direction: column; gap: 26px; align-items: flex-start; text-align: left; min-width: 0; }
  .fright .fh { align-items: flex-start; text-align: left; }
  .fright .fh :global(.gl) { text-align: left; font-size: 84px; }
  .fan { flex-wrap: nowrap; }
  .fan { display: flex; align-items: flex-start; gap: 28px; padding: 10px 8px 4px; }
  .fan .pk { flex: none; gap: 18px; z-index: 1; }
  .fan .pk.sel { z-index: 3; }
  .thumb { display: block; height: 170px; transition: transform 0.5s var(--ease), box-shadow 0.5s var(--ease); border-radius: 20px; overflow: hidden; background: rgba(0, 0, 0, 0.5); box-shadow: 0 20px 44px -10px rgba(0, 0, 0, 0.8), inset 0 0 0 1.5px rgba(255, 255, 255, 0.2); }
  .thumb img { width: 100%; height: 100%; object-fit: cover; display: block; }
  .pk.sel .thumb { transform: scale(1.04); box-shadow: 0 20px 44px -10px rgba(0, 0, 0, 0.8), 0 0 0 4px var(--wa); }
  .fan .cap { color: rgba(244, 246, 251, 0.72); white-space: nowrap; transition: color 0.4s; }
  .fan .pk.sel .cap { color: #fff; }
  .fan .pk:focus { box-shadow: none; }
  .fan .pk:focus .thumb { box-shadow: 0 20px 44px -10px rgba(0, 0, 0, 0.8), 0 0 0 4px var(--wa), 0 0 0 7px #fff; }
  .fan .cap { font-size: 22px; line-height: 28px; min-height: 28px; }
  .fright .acts { justify-content: flex-start; flex-wrap: nowrap; }
  .c-final { top: 130px; bottom: 50px; }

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
:global(.wr.calm .rise), .calm .bar, .calm .orb2, .calm .yr, .calm .sheen, .calm .kb, .calm .medal { animation: none; }
  .calm .sheen { display: none; }
  .calm .bgl, .calm .fg, .calm .pic0, .calm .amb, .calm .pcs { transition: opacity 0.2s; }
  .calm .pc { transition: opacity 0.2s; }
  .calm .spin { animation-duration: 3s; }
  :global([data-motion='reduced']) .wr .rise, :global([data-motion='reduced']) .wr .bar, :global([data-motion='reduced']) .wr .orb2, :global([data-motion='reduced']) .wr .yr, :global([data-motion='reduced']) .wr .kb, :global([data-motion='reduced']) .wr .medal { animation: none; }
  :global([data-motion='reduced']) .wr .sheen { display: none; }
  :global([data-motion='reduced']) .wr .bgl, :global([data-motion='reduced']) .wr .fg, :global([data-motion='reduced']) .wr .pic0, :global([data-motion='reduced']) .wr .amb, :global([data-motion='reduced']) .wr .pcs, :global([data-motion='reduced']) .wr .pc { transition: opacity 0.2s; }
  @media (prefers-reduced-motion: reduce) { :global(.wr .rise), .bar, .orb2, .yr, .kb, .medal { animation: none; } .sheen { display: none; } .bgl, .fg, .pic0, .amb, .pcs, .pc { transition: opacity 0.2s; } }
  .pair { display: flex; justify-content: flex-start; gap: 72px; }
  .pair > div { display: flex; flex-direction: column; gap: 8px; }
  .pair .n { font-size: 4.5rem; font-weight: 800; letter-spacing: -0.02em; line-height: 1; }
</style>
