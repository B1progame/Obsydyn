<script lang="ts">
  import { countedGames } from './wrapcalc'
  const bad: Record<string, boolean> = $state({})
  import { locale } from './lang.svelte'
  // Below the Home greeting: how you play. Time played, games finished, your week, when you play,
  // your most played games and your trophies.
  import Icon from './Icon.svelte'
  import Art from './Art.svelte'
  import Cup from './Cup.svelte'
  import TrophyArt from './TrophyArt.svelte'
  import { tf } from './lang.svelte'
  import { app, byId, openGame, openOv, profile, toast, totalSecs } from './state.svelte'
  import { duration } from './i18n'
  import { stats, loadLog, perDay, streakOf, eachHour, hrs, openStats } from './stats.svelte'
  import { tro, loadTrophies, loadSessions, counts, level, TIERS, recentTrophies, completed, titleOf, tierOf, OWN_ART, mcFrame, showcase, nextEasiest } from './trophies.svelte'
  let { on = false }: { on?: boolean } = $props()

  $effect(() => { app.games.length; loadTrophies(); loadSessions(); loadLog() })

  const year = new Date().getFullYear()
  const thisYear = $derived(app.games.reduce((n, g) => n + (app.year[g.id] ?? 0), 0))
  const total = $derived(app.games.reduce((n, g) => n + totalSecs(g.id), 0))
  const counted = $derived(countedGames(app.games, totalSecs))
  const played = $derived(counted.filter(g => totalSecs(g.id) > 0))
  const done = $derived(completed())
  // plays Obsydyn saved (start, end, length): the launchers' own totals have no dates, so they are not in here
  const log = $derived(stats.log)
  const longest = $derived(Math.max(0, ...log.map(s => s.secs)))
  const top = $derived([...played].sort((a, b) => totalSecs(b.id) - totalSecs(a.id)).slice(0, 5))
  const topMax = $derived(Math.max(1, ...top.map(g => totalSecs(g.id))))
  const tracked = $derived(log.reduce((n, s) => n + s.secs, 0))

  // the last seven days, today last
  const week = $derived(perDay(log, 7))
  const weekMax = $derived(Math.max(...week.map(d => d.secs)))
  const weekTotal = $derived(week.reduce((n, d) => n + d.secs, 0))
  const streak = $derived(streakOf(log))
  const PARTS = [['Morning', 5, 12], ['Afternoon', 12, 17], ['Evening', 17, 22], ['Night', 22, 29]] as const
  const parts = $derived.by(() => {
    const out = PARTS.map(([l]) => ({ l, secs: 0 }))
    for (const s of log) eachHour(s, (at, secs) => { let h = new Date(at * 1000).getHours(); if (h < 5) h += 24; const i = PARTS.findIndex(([, a, b]) => h >= a && h < b); if (i >= 0) out[i].secs += secs })
    return out
  })
  const partsMax = $derived(Math.max(...parts.map(p => p.secs)))
  const fav = $derived(partsMax > 0 ? [...parts].sort((a, b) => b.secs - a.secs)[0].l : '')

  const c = $derived(counts(tro.list))
  const lv = $derived(level(c))
  const recent = $derived(tro.list ? recentTrophies(3) : [])
  const pinned = $derived(tro.list ? showcase() : [])
  const easy = $derived(tro.list ? nextEasiest(3) : [])
  const dayName = (at: number) => new Date(at * 1000).toLocaleDateString(locale(), { weekday: 'short' })
</script>

<section class="hub me scroll" class:on>
  <div class="peek"><Icon name="down" size={20} />Your stats and trophies</div>
  <div class="hh"><span class="eyebrow">Your play</span><div class="ht">{profile()?.name}</div>{#if tracked < total - 600}<div class="muted note">Obsydyn saw {duration(tracked)} of your {duration(total)}. The rest comes from your launchers, which do not say when you played.</div>{/if}<button class="btn det" data-f onclick={() => openStats()}><Icon name="chart" size={22} />Details</button></div>

  <div class="tiles6">
    <button class="t glass plain" data-f data-up=".cards [data-f]" onclick={() => toast('Time played in all your games, as Obsydyn and Steam counted it.')}><Icon name="clock" size={24} /><b>{duration(total)}</b><span>Played in total</span><span class="yr">{tf('In {0}', year)}: {duration(thisYear)}</span></button>
    <button class="t glass plain" data-f onclick={() => toast(`${played.length} of your ${counted.length} games have been played.`)}><Icon name="play" size={24} /><b>{played.length}<small> / {counted.length}</small></b><span>Games played</span></button>
    <button class="t glass plain" data-f onclick={() => toast('A game counts as completed when you have all its achievements, or when you mark it completed on its page.', 5000)}><Icon name="check" size={24} /><b>{done.length}</b><span>Completed</span></button>
    <button class="t glass plain" data-f onclick={() => toast('Plays Obsydyn saw: games you started from Obsydyn, and games it noticed running on this PC.', 5000)}><Icon name="calendar" size={24} /><b>{log.length}</b><span>Sessions</span></button>
    <button class="t glass plain" data-f onclick={() => toast('Your longest single play that Obsydyn saw.')}><Icon name="bolt" size={24} /><b>{longest >= 30 ? hrs(longest) : '–'}</b><span>Longest session</span></button>
    <button class="t glass plain" data-f onclick={() => toast('Days in a row you played, up to today.')}><Icon name="star" size={24} /><b>{streak}<small> {streak === 1 ? 'day' : 'days'}</small></b><span>Streak</span></button>
  </div>

  <div class="two">
    <div class="panel glass">
      <div class="ph"><span class="h3">This week</span><span class="muted">{weekTotal >= 30 ? hrs(weekTotal) + ' played' : ''}</span></div>
      {#if weekMax >= 30}
        <div class="chart">
          {#each week as d, i}
            <div class="col" class:today={i === 6}>
              <span class="v">{d.secs >= 30 ? hrs(d.secs) : ''}</span>
              <span class="b"><i style:height="{d.secs >= 30 ? Math.max(3, (d.secs / weekMax) * 100) : 0}%"></i></span>
              <span class="d">{i === 6 ? 'Today' : dayName(d.at)}</span>
            </div>
          {/each}
        </div>
      {:else}<div class="muted none">{log.length ? 'No play in the last seven days.' : 'Sessions are counted from when you play through Obsydyn. Your week shows up here after the first one.'}</div>{/if}
    </div>
    <div class="panel glass">
      <div class="ph"><span class="h3">When you play</span><span class="muted">{({ Morning: 'Mostly in the morning', Afternoon: 'Mostly in the afternoon', Evening: 'Mostly in the evening', Night: 'Mostly at night' } as Record<string, string>)[fav] ?? ''}</span></div>
      {#if partsMax >= 30}
        <div class="parts">
          {#each parts as p}<div class="pr"><span>{p.l}</span><span class="pb"><i style:width="{p.secs >= 30 ? Math.max(2, (p.secs / partsMax) * 100) : 0}%"></i></span><b>{p.secs >= 30 ? hrs(p.secs) : '–'}</b></div>{/each}
        </div>
      {:else}<div class="muted none">Shows once Obsydyn has seen you play.</div>{/if}
    </div>
  </div>

  <div class="two">
    <div class="panel glass">
      <div class="ph"><span class="h3">Most played</span></div>
      <div class="most">
        {#each top as g, i (g.id)}
          <button class="mp plain" data-f onclick={() => openGame(g)}>
            <span class="n">{i + 1}</span>
            <span class="cv"><Art {g} /></span>
            <span class="mt"><span class="tt">{g.title}</span><span class="pb"><i style:width="{(totalSecs(g.id) / topMax) * 100}%"></i></span></span>
            <b>{duration(totalSecs(g.id))}</b>
          </button>
        {:else}<div class="muted none">Nothing played yet.</div>{/each}
      </div>
    </div>
    <div class="panel glass trophies">
      <div class="ph"><span class="h3">Trophies</span><span class="muted">{tro.list ? `Level ${lv.lv}` : ''}</span></div>
      <div class="tiers">{#each TIERS as t}<span class="tc"><Cup tier={t} size={38} /><b>{c[t]}</b></span>{/each}</div>
      <div class="lvbar"><i style:width="{lv.pct * 100}%"></i></div>
      {#if pinned.length}
        <div class="show">{#each pinned as r (r.g.game + r.t.id)}<button class="pn plain" data-f title={r.t.name} onclick={() => toast(r.t.name + ' · ' + titleOf(r.g))}>{#if r.g.source === 'minecraft'}<span class="ri"><TrophyArt frame={mcFrame(tierOf(r.g.game, r.t))} src={bad[r.t.icon] ? '' : r.t.icon} /></span>{:else if r.t.icon && !bad[r.t.icon]}<img src={r.t.icon} alt="" onerror={() => (bad[r.t.icon] = true)} />{:else if r.g.source === 'obsydyn' && OWN_ART[r.t.id]}<span class="ri"><TrophyArt tier={tierOf(r.g.game, r.t)} glyph={OWN_ART[r.t.id][0]} label={OWN_ART[r.t.id][1]} /></span>{:else}<span class="ri"><TrophyArt tier={tierOf(r.g.game, r.t)} /></span>{/if}</button>{/each}</div>
      {:else if tro.list?.length}<div class="muted">Pin up to 6 trophies here: open one in the trophy room.</div>{/if}
      {#if easy.length}<div class="easy muted">Next easiest: {easy.map(n => n.t.name + ' (' + (n.pct < 1 ? n.pct.toFixed(1) : Math.round(n.pct)) + '%)').join(', ')}</div>{/if}
      <div class="recent">
        {#each recent as r (r.g.game + r.t.id)}
          <div class="rt">{#if r.g.source === 'minecraft'}<span class="ri"><TrophyArt frame={mcFrame(tierOf(r.g.game, r.t))} src={bad[r.t.icon] ? '' : r.t.icon} /></span>{:else if r.t.icon && !bad[r.t.icon]}<img src={r.t.icon} alt="" onerror={() => (bad[r.t.icon] = true)} />{:else if r.g.source === 'obsydyn' && OWN_ART[r.t.id]}<span class="ri"><TrophyArt tier={tierOf(r.g.game, r.t)} glyph={OWN_ART[r.t.id][0]} label={OWN_ART[r.t.id][1]} /></span>{:else}<span class="ri"><TrophyArt tier={tierOf(r.g.game, r.t)} /></span>{/if}<span class="rtt"><b>{r.t.name}</b><small>{titleOf(r.g)}</small></span></div>
        {:else}<div class="muted">{tro.list ? 'Earn achievements in Steam games and they show up here.' : 'Reading your achievements…'}</div>{/each}
      </div>
      <button class="btn" data-f onclick={() => openOv('trophies')}><Icon name="trophy" size={22} />Open the trophy room</button>
    </div>
  </div>
</section>

<style>
  .hub { position: absolute; left: 0; right: 0; top: 1080px; bottom: -1080px; padding: 18px 96px 120px; z-index: 6; overflow-y: auto; transition: top 0.55s var(--ease), bottom 0.55s var(--ease); }
  .hub.on { top: 0; bottom: 0; padding-top: 128px; background: linear-gradient(180deg, rgba(5, 6, 12, 0.55), rgba(5, 6, 12, 0.85) 40%); }
  /* what scrolls up fades out before the top bar, instead of running underneath it */
  .hub.on { -webkit-mask-image: linear-gradient(180deg, transparent 96px, #000 150px); mask-image: linear-gradient(180deg, transparent 96px, #000 150px); }
  /* the faded strip takes no clicks either: the top bar's tabs stay reachable */
  .hub.on { clip-path: inset(104px 0 0 0); }
  .peek { position: absolute; top: -52px; left: 0; right: 0; display: flex; justify-content: center; align-items: center; gap: 10px; font-size: 1rem; font-weight: 650; color: var(--dim); }
  .hub.on .peek { display: none; }
  .hh { margin-bottom: 22px; position: relative; }
  .note { margin-top: 6px; font-size: 1rem; max-width: 980px; }
  .det { position: absolute; right: 0; top: 14px; }
  .ht { font-size: 3.4rem; font-weight: 800; letter-spacing: -0.035em; line-height: 1.05; }
  .tiles6 { display: grid; grid-template-columns: repeat(6, 1fr); gap: 16px; }
  .yr { font-size: 0.875em; opacity: 0.8; }
  .t { display: flex; flex-direction: column; align-items: flex-start; gap: 8px; padding: 22px 24px; border-radius: 28px; color: var(--dim); text-align: left; transition: transform 0.2s var(--ease), box-shadow 0.2s; }
  .t b { color: var(--ink); font-size: 2rem; font-weight: 800; letter-spacing: -0.02em; line-height: 1.05; margin-top: 4px; }
  .t b small { font-size: 1rem; color: var(--faint); font-weight: 600; }
  .t:focus { transform: translateY(-4px) scale(1.03); box-shadow: 0 0 0 3px #fff, 0 22px 50px rgba(0, 0, 0, 0.5); }
  .two { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; margin-top: 16px; }
  .panel { border-radius: 30px; padding: 24px 28px; display: flex; flex-direction: column; gap: 18px; }
  .ph { display: flex; align-items: baseline; justify-content: space-between; gap: 16px; }
  .h3 { font-size: 1.45rem; font-weight: 750; }
  .none { padding: 18px 0; }
  .chart { display: grid; grid-template-columns: repeat(7, 1fr); gap: 14px; height: 220px; }
  .col { display: flex; flex-direction: column; align-items: center; gap: 8px; min-width: 0; }
  .col .v { font-size: 0.85rem; color: var(--dim); height: 1.1em; white-space: nowrap; }
  .col .b { flex: 1; width: 100%; max-width: 54px; border-radius: 14px; background: rgba(255, 255, 255, 0.06); display: flex; align-items: flex-end; overflow: hidden; }
  .col .b i { display: block; width: 100%; border-radius: 14px; background: linear-gradient(180deg, color-mix(in srgb, var(--ac) 70%, #fff), var(--ac)); transition: height 0.8s var(--ease); }
  .col .d { font-size: 0.9rem; font-weight: 650; color: var(--dim); }
  .col.today .d { color: var(--ink); }
  .parts { display: flex; flex-direction: column; gap: 16px; }
  .pr { display: grid; grid-template-columns: 120px 1fr 76px; align-items: center; gap: 16px; }
  .pr span:first-child { font-weight: 650; }
  .pr b { text-align: right; font-variant-numeric: tabular-nums; }
  .pb { display: block; height: 10px; border-radius: 5px; background: rgba(255, 255, 255, 0.08); overflow: hidden; }
  .pb i { display: block; height: 100%; border-radius: inherit; background: linear-gradient(90deg, var(--ac), color-mix(in srgb, var(--ac) 50%, #fff)); }
  .most { display: flex; flex-direction: column; gap: 6px; }
  .mp { display: grid; grid-template-columns: 26px 56px 1fr auto; align-items: center; gap: 16px; padding: 8px 14px 8px 8px; border-radius: 20px; color: var(--ink); text-align: left; }
  .mp:focus { background: rgba(255, 255, 255, 0.95); color: #0a0c14; }
  .mp:focus .pb { background: rgba(0, 0, 0, 0.12); }
  .n { font-weight: 800; color: var(--faint); text-align: center; }
  .cv { width: 56px; height: 56px; border-radius: 14px; overflow: hidden; position: relative; }
  .mt { display: flex; flex-direction: column; gap: 8px; min-width: 0; }
  .tt { font-weight: 700; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .mp b { font-variant-numeric: tabular-nums; }
  .tiers { display: flex; gap: 26px; }
  .tc { display: flex; align-items: center; gap: 9px; }
  .tc b { font-size: 1.5rem; font-weight: 800; }
  .lvbar { height: 8px; border-radius: 4px; background: rgba(255, 255, 255, 0.1); overflow: hidden; }
  .lvbar i { display: block; height: 100%; background: var(--ac); border-radius: inherit; }
  .recent { display: flex; flex-direction: column; gap: 10px; flex: 1; }
  .rt { display: flex; align-items: center; gap: 14px; }
  .rt img, .ri { width: 44px; height: 44px; border-radius: 12px; object-fit: cover; flex: none; }
  .ri { display: block; overflow: hidden; background: rgba(255, 255, 255, 0.08); }
  .rtt { display: flex; flex-direction: column; min-width: 0; }
  .rtt b { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .rtt small { color: var(--dim); }
  .trophies .btn { align-self: flex-start; }
  .show { display: flex; gap: 10px; } .pn { width: 56px; height: 56px; border-radius: 14px; overflow: hidden; display: grid; place-items: center; background: rgba(255, 255, 255, 0.06); } .pn img, .pn .ri { width: 100%; height: 100%; object-fit: cover; display: block; }
  .easy { font-size: 0.95rem; }
</style>
