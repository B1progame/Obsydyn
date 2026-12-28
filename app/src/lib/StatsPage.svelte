<script lang="ts">
  // Play details: charts of what Obsydyn saw you play (per day, per week, when, which games, which launcher),
  // and one page per game. Launchers' own totals are counted in the totals but have no dates, so no chart shows them.
  import Icon from './Icon.svelte'
  import Art from './Art.svelte'
  import Chart from './Chart.svelte'
  import Heat from './Heat.svelte'
  import WrappedYears from './WrappedYears.svelte'
  import PlayTimeSheet from './PlayTimeSheet.svelte'
  import { hoursText } from './playtime'
  import { app, byId, closeOv, profile, srcLabel } from './state.svelte'
  import { backHandlers, focusFirst } from './nav'
  import { locale, tr, tf } from './lang.svelte'
  import { duration } from './i18n'
  import { tro, loadTrophies } from './trophies.svelte'
  import { stats, loadLog, perDay, perWeek, heat, allStats, gameStat, cumulative, hrs, dayStart, addDays, type Item } from './stats.svelte'

  $effect(() => { app.games.length; loadLog(); loadTrophies() })
  $effect(() => { stats.game; const t = setTimeout(() => focusFirst('.sp .scroll [data-f]'), 80); return () => clearTimeout(t) })
  function back() { if (stats.game && !stats.fromGame) { const id = stats.game; stats.game = ''; setTimeout(() => (document.querySelector(`.sp [data-g="${CSS.escape(id)}"]`) as HTMLElement | null)?.focus(), 80); return } closeOv('stats') }
  $effect(() => { backHandlers.stats = back; return () => { delete backHandlers.stats } })

  const log = $derived(stats.log)
  let times = $state(false)
  const game = $derived(stats.game ? byId(stats.game) : undefined)
  const one = $derived(game ? gameStat(log, game.id) : null)

  const now = () => Date.now() / 1000
  const fmtDay = (at: number) => new Date(at * 1000).toLocaleDateString(locale(), { weekday: 'short', day: 'numeric', month: 'short' })
  const fmtShort = (at: number) => new Date(at * 1000).toLocaleDateString(locale(), { day: 'numeric', month: 'short' })
  const fmtTime = (at: number) => new Date(at * 1000).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' })
  const sessWord = (n: number) => `${n} ${n === 1 ? tr('session') : tr('sessions')}`
  const val = (s: number) => (s >= 30 ? hrs(s) : tr('no play'))

  const rows = $derived(allStats(log))
  // numbers for the tiles
  const scope = $derived(game ? log.filter(s => s.g === game.id) : log)
  const days30 = $derived(perDay(log, 30, game?.id ?? ''))
  const last30 = $derived(days30.reduce((n, d) => n + d.secs, 0))
  const tracked = $derived(scope.reduce((n, s) => n + s.secs, 0))
  // the tile must agree with the games listed below it: the larger of the saved totals and the sum of the rows
  const thisYear = $derived(game ? app.year[game.id] ?? 0 : Object.values(app.year).reduce((n, s) => n + s, 0))
  const year = new Date().getFullYear()
  const total = $derived(game ? one!.total : rows.reduce((n, r) => n + r.total, 0))
  const longest = $derived(Math.max(0, ...scope.map(s => s.secs)))
  const avg = $derived(scope.length ? tracked / scope.length : 0)

  const dayItems = $derived<Item[]>(days30.map((d, i) => ({ v: d.secs, tick: i % 5 === 4 || i === 0 ? fmtShort(d.at) : '', tip: `${fmtDay(d.at)}: ${val(d.secs)}${d.n ? ', ' + sessWord(d.n) : ''}` })))
  const weeks = $derived(perWeek(log, 12, game?.id ?? ''))
  const weekItems = $derived<Item[]>(weeks.map((d, i) => ({ v: d.secs, tick: (11 - i) % 2 === 0 ? fmtShort(d.at) : '', tip: `${tr('Week of')} ${fmtShort(d.at)}: ${val(d.secs)}${d.n ? ', ' + sessWord(d.n) : ''}` })))
  const grid = $derived(heat(log, game?.id ?? ''))

  // games
  const topRows = $derived(rows.slice(0, 8))
  const topMax = $derived(Math.max(1, ...topRows.map(r => r.total)))
  let all = $state(false)
  const tableRows = $derived(all ? rows : rows.slice(0, 10))

  // launchers: one fixed colour each, in a fixed order (the dark steps of the reference palette)
  const SLOT = ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef', '#eb6263']
  const bySource = $derived.by(() => {
    const m = new Map<string, number>()
    for (const r of rows) { const g = byId(r.id); if (g) m.set(g.source, (m.get(g.source) ?? 0) + r.total) }
    const list = [...m].sort((a, b) => b[1] - a[1])
    const sum = list.reduce((n, [, s]) => n + s, 0) || 1
    // past eight, the rest folds into one grey
    const head = list.slice(0, 8).map(([k, s], i) => ({ k, name: srcLabel(k), s, pct: (s / sum) * 100, c: SLOT[i] }))
    const rest = list.slice(8).reduce((n, [, s]) => n + s, 0)
    return rest ? [...head, { k: 'other', name: tr('Other'), s: rest, pct: (rest / sum) * 100, c: '#8a8f9c' }] : head
  })
  let hot = $state('')

  // trophies over time
  const gt = $derived(game ? (tro.list ?? []).find(x => x.game === game.id) : undefined)
  const dated = $derived.by(() => {
    const src = game ? (gt ? [gt] : []) : (tro.list ?? [])
    return src.flatMap(g => g.list.filter(t => t.earned && t.earned > 0).map(t => ({ at: t.earned as number, name: t.name, game: g.title || g.game }))).sort((a, b) => a.at - b.at)
  })
  const undated = $derived((game ? (gt ? [gt] : []) : (tro.list ?? [])).reduce((n, g) => n + g.list.filter(t => t.earned !== null && !t.earned).length, 0))
  const trophyDomain = $derived<[number, number]>([dated.length ? dayStart(dated[0].at) - 86400 : now() - 86400, now()])
  const trophyItems = $derived.by<Item[]>(() => {
    const byDay = new Map<number, number>()
    let n = 0
    for (const t of dated) { n++; byDay.set(dayStart(t.at), n) }
    return [...byDay].map(([at, c]) => ({ v: c, at: at + 43200, tip: `${fmtDay(at)}: ${c} ${c === 1 ? tr('trophy') : tr('trophies')}` }))
  })
  const ticksFor = (d: [number, number]) => Array.from({ length: 5 }, (_, i) => { const at = d[0] + ((d[1] - d[0]) * i) / 4; return { at, label: fmtShort(at) } })

  // one game: sessions along time, and the running total
  const gl = $derived(game ? scope : [])
  const gDomain = $derived<[number, number]>(gl.length ? [Math.min(...gl.map(s => s.start), now() - 14 * 86400) - 3600, now()] : [now() - 30 * 86400, now()])
  const timeline = $derived<Item[]>(gl.filter(s => s.start >= gDomain[0]).map(s => ({ v: s.secs, at: s.start, tip: `${fmtDay(s.start)} ${fmtTime(s.start)}: ${hrs(s.secs)}` })))
  const cum = $derived.by<Item[]>(() => {
    if (!game) return []
    const byDay = new Map<number, number>()
    for (const c of cumulative(log, game.id)) byDay.set(dayStart(c.at), c.total)
    return [...byDay].map(([at, v]) => ({ v, at: at + 43200, tip: tf('{0}: {1} in total', fmtDay(at), hrs(v)) }))
  })
  const gTrophies = $derived(gt ? gt.list : [])
  const gDone = $derived(gTrophies.filter(t => t.earned !== null).length)
  const recent = $derived([...gTrophies].filter(t => t.earned && t.earned > 0).sort((a, b) => (b.earned ?? 0) - (a.earned ?? 0)).slice(0, 4))
</script>

<div class="sp" data-ov>
  <header>
    <button class="lg-pill round" data-f onclick={back} aria-label={tr('Back')}><Icon name="left" size={26} /></button>
    <div class="ttl">
      <span class="eyebrow">{game ? tr('Play details') : profile()?.name ?? ''}</span>
      <div class="h1">{game ? game.title : tr('Play details')}</div>
    </div>
    {#if game}<div class="cv"><Art g={game} /></div>{:else}<WrappedYears />{/if}
  </header>

  <div class="scroll body">
    <div class="tiles">
      {#if game}<button class="t glass" data-f onclick={() => (times = true)}><b>{hoursText(total, duration)}</b><span>{tr('Played in total')}</span></button>
      {:else}<div class="t glass"><b>{duration(total)}</b><span>{tr('Played in total')}</span></div>{/if}
      <div class="t glass"><b>{hoursText(thisYear, duration)}</b><span>{tf('In {0}', year)}</span></div>
      <div class="t glass"><b>{last30 >= 30 ? hrs(last30) : '–'}</b><span>{tr('Last 30 days')}</span></div>
      <div class="t glass"><b>{scope.length}</b><span>{tr('Sessions')}</span></div>
      <div class="t glass"><b>{avg >= 30 ? hrs(avg) : '–'}</b><span>{tr('Average session')}</span></div>
      <div class="t glass"><b>{longest >= 30 ? hrs(longest) : '–'}</b><span>{tr('Longest session')}</span></div>
    </div>
    <p class="note muted">
      {#if !log.length}{tr('Sessions are counted from when you play through Obsydyn. Charts fill in after your next play.')}
      {:else if tracked < total - 600}{tf('Obsydyn saw {0} of this time, since {1}.', duration(tracked), fmtShort(Math.min(...log.map(s => s.start))))} {tr('The rest comes from your launchers, which do not say when you played.')}
      {:else}{tr('Sessions are counted from when you play through Obsydyn.')}{/if}
    </p>

    <div class="two">
      <div class="panel glass">
        <div class="ph"><span class="h3">{tr('Last 30 days')}</span><span class="muted">{last30 >= 30 ? hrs(last30) : ''}</span></div>
        {#if last30 >= 30}<Chart items={dayItems} label={tr('Play time per day, last 30 days')} idle={tr('Step through the bars to read each day')} />
        {:else}<div class="muted none">{tr('No play in the last 30 days.')}</div>{/if}
      </div>
      <div class="panel glass">
        <div class="ph"><span class="h3">{tr('Last 12 weeks')}</span><span class="muted">{hrs(weeks.reduce((n, d) => n + d.secs, 0))}</span></div>
        {#if weeks.some(d => d.secs >= 30)}<Chart items={weekItems} label={tr('Play time per week, last 12 weeks')} idle={tr('Step through the bars to read each week')} />
        {:else}<div class="muted none">{tr('No play in the last 12 weeks.')}</div>{/if}
      </div>
    </div>

    {#if game}
      <div class="two">
        <div class="panel glass">
          <div class="ph"><span class="h3">{tr('Sessions')}</span><span class="muted">{timeline.length ? sessWord(timeline.length) : ''}</span></div>
          {#if timeline.length}<Chart kind="time" items={timeline} domain={gDomain} ticks={ticksFor(gDomain)} label={tr('Every session on a timeline')} idle={tr('Step through the sessions to read each one')} />
          {:else}<div class="muted none">{tr('No sessions saved for this game yet.')}</div>{/if}
        </div>
        <div class="panel glass">
          <div class="ph"><span class="h3">{tr('Hours over time')}</span><span class="muted">{tracked >= 30 ? hrs(tracked) : ''}</span></div>
          {#if cum.length}<Chart kind="line" items={cum} domain={gDomain} ticks={ticksFor(gDomain)} label={tr('Running total of play time')} idle={tr('Step through the points to read the running total')} />
          {:else}<div class="muted none">{tr('Shows once a session is saved.')}</div>{/if}
        </div>
      </div>
      <div class="two">
        <div class="panel glass">
          <div class="ph"><span class="h3">{tr('When you play it')}</span></div>
          {#if grid.flat().some(v => v >= 30)}<Heat {grid} label={tr('Play time by weekday and time of day')} />{:else}<div class="muted none">{tr('Shows once a session is saved.')}</div>{/if}
        </div>
        <div class="panel glass">
          <div class="ph"><span class="h3">{tr('Trophies')}</span><span class="muted">{gTrophies.length ? `${gDone} / ${gTrophies.length}` : ''}</span></div>
          {#if gTrophies.length}
            <div class="prog" role="img" aria-label="{gDone} / {gTrophies.length}"><i style:width="{(gDone / gTrophies.length) * 100}%"></i></div>
            <div class="rec">{#each recent as t (t.id)}<div class="rr"><b>{t.name}</b><span class="muted">{fmtDay(t.earned as number)}</span></div>{:else}<div class="muted">{tr('No dated trophies yet.')}</div>{/each}</div>
          {:else}<div class="muted none">{tr('This game has no trophies to show.')}</div>{/if}
        </div>
      </div>
    {:else}
      <div class="two">
        <div class="panel glass">
          <div class="ph"><span class="h3">{tr('Most played')}</span><span class="muted">{tr('All time')}</span></div>
          <div class="most">
            {#each topRows as r, i (r.id)}
              {@const g = byId(r.id)}
              {#if g}
                <button class="mp plain" data-f data-g={r.id} aria-label="{g.title}: {duration(r.total)}" onclick={() => (stats.game = r.id)}>
                  <span class="n">{i + 1}</span><span class="cvr"><Art {g} /></span>
                  <span class="mt"><span class="tt">{g.title}</span><span class="pb"><i style:width="{(r.total / topMax) * 100}%"></i></span></span>
                  <b>{hrs(r.total)}</b>
                </button>
              {/if}
            {:else}<div class="muted none">{tr('Nothing played yet.')}</div>{/each}
          </div>
        </div>
        <div class="panel glass">
          <div class="ph"><span class="h3">{tr('Per launcher')}</span><span class="muted">{tr('All time')}</span></div>
          {#if bySource.length}
            <div class="seg" role="img" aria-label={tr('Share of play time per launcher')}>{#each bySource as s}<i style:flex={s.s} style:background={s.c} class:dim={hot && hot !== s.k}></i>{/each}</div>
            <div class="legend">
              {#each bySource as s}
                <button class="lrow plain" data-f aria-label="{s.name}: {hrs(s.s)}, {Math.round(s.pct)}%" onfocus={() => (hot = s.k)} onblur={() => (hot = '')} onmouseenter={() => (hot = s.k)} onmouseleave={() => (hot = '')}>
                  <span class="swatch" style:background={s.c}></span><span class="nm">{s.name}</span><b>{hrs(s.s)}</b><span class="pc">{s.pct < 1 ? '<1' : Math.round(s.pct)}%</span>
                </button>
              {/each}
            </div>
          {:else}<div class="muted none">{tr('Nothing played yet.')}</div>{/if}
        </div>
      </div>

      <div class="panel glass wide">
        <div class="ph"><span class="h3">{tr('When you play')}</span><span class="muted">{tr('Weekday and time of day')}</span></div>
        {#if grid.flat().some(v => v >= 30)}<Heat {grid} label={tr('Play time by weekday and time of day')} />
        {:else}<div class="muted none">{tr('Shows once Obsydyn has seen you play.')}</div>{/if}
      </div>

      <div class="panel glass wide">
        <div class="ph"><span class="h3">{tr('Games')}</span><span class="muted">{rows.length}</span></div>
        <div class="tbl" role="table" aria-label={tr('Play time per game')}>
          <div class="th" role="row"><span>{tr('Game')}</span><span>{tr('Total')}</span><span>{tr('30 days')}</span><span>{tr('Sessions')}</span><span>{tr('Average')}</span><span>{tr('Longest')}</span></div>
          {#each tableRows as r (r.id)}
            {@const g = byId(r.id)}
            {#if g}
              <button class="tr plain" role="row" data-f data-g={'t' + r.id} onclick={() => (stats.game = r.id)}>
                <span class="gn"><span class="cvr s"><Art {g} /></span><span class="tt">{g.title}</span></span>
                <span>{hrs(r.total)}</span><span>{r.last30 >= 30 ? hrs(r.last30) : '–'}</span><span>{r.sessions || '–'}</span><span>{r.avg >= 30 ? hrs(r.avg) : '–'}</span><span>{r.longest >= 30 ? hrs(r.longest) : '–'}</span>
              </button>
            {/if}
          {/each}
        </div>
        {#if rows.length > 10}<button class="btn sm more" data-f onclick={() => (all = !all)}>{all ? tr('Show fewer') : `${tr('Show all')} ${rows.length}`}</button>{/if}
      </div>

      <div class="panel glass wide">
        <div class="ph"><span class="h3">{tr('Trophies over time')}</span><span class="muted">{dated.length ? tf('{0} with a date', dated.length) : ''}</span></div>
        {#if !tro.list}<div class="muted none">{tr('Reading your achievements…')}</div>
        {:else if dated.length > 1}
          <Chart kind="line" unit="count" items={trophyItems} domain={trophyDomain} ticks={ticksFor(trophyDomain)} height={220} label={tr('Trophies unlocked over time')} idle={tr('Step through the points to read the running total')} />
        {:else}<div class="muted none">{tr('Trophies with a date show up here as you earn them.')}</div>{/if}
        {#if undated}<div class="muted small">{tf('{0} earlier trophies have no date and are not drawn.', undated)}</div>{/if}
      </div>
    {/if}
  </div>
</div>

{#if times && game}<PlayTimeSheet g={game} onclose={() => (times = false)} />{/if}

<style>
  .sp { position: absolute; inset: 0; z-index: 64; background: radial-gradient(80% 70% at 75% 0%, color-mix(in srgb, var(--ac) 22%, transparent), transparent 70%), linear-gradient(180deg, rgba(6, 7, 14, 0.9), rgba(4, 5, 10, 0.97)); backdrop-filter: var(--lg-sheet-blur); display: flex; flex-direction: column; padding: 64px 96px 0; gap: 20px; animation: in 0.4s var(--ease); }
  @keyframes in { from { opacity: 0; transform: translateY(14px); } }
  header { display: flex; align-items: center; gap: 24px; }
  .ttl { flex: 1; min-width: 0; }
  .h1 { font-size: 3.4rem; font-weight: 800; letter-spacing: -0.035em; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; line-height: 1.2; padding-bottom: 4px; }
  .round { width: 68px; padding: 0; }
  .cv { width: 84px; height: 84px; border-radius: 20px; overflow: hidden; position: relative; flex: none; }
  .body { flex: 1; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; gap: 16px; padding: 8px 8px 96px; margin: -8px; }
  .body > * { flex: none; }
  .tiles { display: grid; grid-template-columns: repeat(6, 1fr); gap: 16px; }
  .t { padding: 18px 26px; border-radius: 28px; display: flex; flex-direction: column; gap: 2px; }
  button.t { align-items: flex-start; text-align: left; }
  .t b { font-size: 2rem; font-weight: 800; letter-spacing: -0.02em; font-variant-numeric: tabular-nums; }
  .t span { color: var(--dim); }
  .note { margin: -4px 4px 0; max-width: 1100px; font-size: 1rem; }
  .two { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; }
  .panel { border-radius: 30px; padding: 24px 28px; display: flex; flex-direction: column; gap: 14px; min-width: 0; }
  .ph { display: flex; align-items: baseline; justify-content: space-between; gap: 16px; }
  .h3 { font-size: 1.45rem; font-weight: 750; }
  .none { padding: 18px 0; }
  .small { font-size: 0.95rem; }
  .most { display: flex; flex-direction: column; gap: 4px; }
  .mp { display: grid; grid-template-columns: 26px 52px 1fr auto; align-items: center; gap: 16px; padding: 6px 14px 6px 8px; border-radius: 18px; color: var(--ink); text-align: left; }
  .mp:focus, .tr:focus { background: rgba(255, 255, 255, 0.95); color: #0a0c14; }
  .mp:focus .pb { background: rgba(0, 0, 0, 0.14); }
  .n { font-weight: 800; color: var(--dim); text-align: center; }
  .cvr { width: 52px; height: 52px; border-radius: 13px; overflow: hidden; position: relative; display: block; flex: none; }
  .cvr.s { width: 36px; height: 36px; border-radius: 10px; }
  .mt { display: flex; flex-direction: column; gap: 7px; min-width: 0; }
  .tt { font-weight: 700; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .mp b { font-variant-numeric: tabular-nums; }
  .pb { display: block; height: 10px; border-radius: 5px; background: rgba(255, 255, 255, 0.08); overflow: hidden; }
  .pb i { display: block; height: 100%; border-radius: inherit; background: var(--ac); }
  .seg { display: flex; gap: 2px; height: 22px; }
  .seg i { display: block; min-width: 4px; border-radius: 5px; transition: opacity 0.2s; }
  .seg i.dim { opacity: 0.3; }
  .legend { display: flex; flex-direction: column; gap: 2px; }
  .lrow { display: grid; grid-template-columns: 18px 1fr auto 56px; align-items: center; gap: 14px; padding: 8px 14px; border-radius: 16px; color: var(--ink); text-align: left; }
  .lrow:focus { background: rgba(255, 255, 255, 0.95); color: #0a0c14; }
  .swatch { width: 14px; height: 14px; border-radius: 4px; }
  .lrow b, .pc { font-variant-numeric: tabular-nums; }
  .pc { text-align: right; color: var(--dim); }
  .lrow:focus .pc { color: rgba(10, 12, 20, 0.7); }
  .tbl { display: flex; flex-direction: column; gap: 2px; }
  .th, .tr { display: grid; grid-template-columns: minmax(0, 2.6fr) repeat(5, minmax(0, 1fr)); align-items: center; gap: 14px; padding: 6px 16px 6px 10px; border-radius: 16px; text-align: left; color: var(--ink); }
  .th { color: var(--dim); font-size: 0.9rem; font-weight: 650; padding-bottom: 8px; }
  .th span:not(:first-child), .tr > span:not(.gn) { text-align: right; font-variant-numeric: tabular-nums; }
  .gn { display: flex; align-items: center; gap: 12px; min-width: 0; }
  .more { align-self: flex-start; margin-top: 6px; }
  .prog { height: 12px; border-radius: 6px; background: rgba(255, 255, 255, 0.1); overflow: hidden; }
  .prog i { display: block; height: 100%; border-radius: inherit; background: var(--ac); }
  .rec { display: flex; flex-direction: column; gap: 8px; }
  .rr { display: flex; justify-content: space-between; gap: 16px; }
  .rr b { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
</style>
