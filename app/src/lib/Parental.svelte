<script lang="ts">
  // The parent dashboard: a week per child (time per day, top games, limits hit), extra time, and which games
  // the age limit hides. Opens only with the parent PIN.
  import Icon from './Icon.svelte'
  import Row from './Row.svelte'
  import Avatar from './Avatar.svelte'
  import { app, closeOv, toast, gs } from './state.svelte'
  import { acct, loadAccounts, canManage, isChild } from './roles.svelte'
  import { api, type FamOverview } from './api'
  import TimeBars, { type Bar } from './TimeBars.svelte'
  import BedtimeWeek, { BED_STEPS, switchBed } from './BedtimeWeek.svelte'
  import { openHistory } from './playhist.svelte'
  import { askParent, famSet, lockText } from './parent.svelte'
  import { backHandlers, focusFirst } from './nav'
  import { locale, tr, tf, raw } from './lang.svelte'
  import { pairs } from './Opt'
  import { span } from './pcapps.svelte'
  import { onMount } from 'svelte'

  let pin = $state<string | null>(null)
  let sel = $state(0)
  let rep = $state<FamOverview | null>(null)
  let tab = $state<'overview' | 'rules' | 'age'>('overview')
  let range = $state<'day' | 'week' | 'month'>('week')
  let set = $state<Record<number, Record<string, string>>>({})
  // only the children this adult is a parent of (or, with no parent chosen, the PC admin's)
  const kids = $derived(app.profiles.filter(p => p.id !== null && isChild(p.id) && canManage(p.id!)))
  const kid = $derived(kids[sel])
  const mins = (s: number) => span(s) || tf('{0} min', 0)

  onMount(async () => {
    await loadAccounts()
    const first = kids[0]?.id ?? null
    const p = first === null ? '' : await askParent('Parent PIN', first)
    if (p === null) { closeOv('parental'); return }
    pin = p
    for (const x of kids) set[x.id!] = await api.settingsGet(x.id!)
    // ratings for the games the age limits hide
    try { if (await api.ageFill(app.all.filter(g => g.source === 'steam').map(g => g.id))) app.ages = await api.ageRatings() } catch {}
    await load()
    setTimeout(() => focusFirst('[data-default]'), 80)
  })
  async function load() { rep = kid?.id != null ? await api.familyOverview(kid.id) : null }
  $effect(() => { kid?.id; if (pin !== null) load() })
  $effect(() => { backHandlers.parental = () => closeOv('parental'); return () => { delete backHandlers.parental } })

  const dloc = (d: string, o: Intl.DateTimeFormatOptions) => new Date(d + 'T12:00:00').toLocaleDateString(locale(), o)
  const wday = (d: string) => dloc(d, { weekday: 'short' })
  const bars = $derived.by((): Bar[] => {
    if (!rep) return []
    if (range === 'day') return rep.days.slice(23).map((d, i, l) => ({ label: wday(d.date), secs: d.secs, limit: d.limit, cur: i === l.length - 1, name: dloc(d.date, { weekday: 'long', day: 'numeric', month: 'long' }) }))
    if (range === 'week') return rep.weeks.map((w, i, l) => ({ label: dloc(w.from, { day: 'numeric', month: 'short' }), secs: w.secs, cur: i === l.length - 1, name: tf('Week of {0}', dloc(w.from, { day: 'numeric', month: 'long' })) }))
    return rep.days.map((d, i, l) => ({ label: i % 5 === 4 || i === l.length - 1 ? String(new Date(d.date + 'T12:00:00').getDate()) : '', secs: d.secs, limit: d.limit, cur: i === l.length - 1, name: dloc(d.date, { weekday: 'long', day: 'numeric', month: 'long' }) }))
  })
  // the headline number and what it is compared with
  const head = $derived.by(() => {
    if (!rep) return { now: 0, before: 0 }
    if (range === 'day') return { now: rep.days[29].secs, before: rep.days[28].secs }
    if (range === 'week') return { now: rep.week.games, before: rep.prev_week.games }
    return { now: rep.month.games, before: rep.prev_month.games }
  })
  const DELTA_UP = { day: '{0} more than yesterday', week: '{0} more than last week', month: '{0} more than the 30 days before' }
  const DELTA_DOWN = { day: '{0} less than yesterday', week: '{0} less than last week', month: '{0} less than the 30 days before' }
  const pct = $derived(head.before > 0 ? Math.round(((head.now - head.before) / head.before) * 100) : null)
  const trend = $derived(pct === null ? tr('Nothing to compare with yet.') : pct === 0 ? tr('The same as before.') : tf(pct > 0 ? DELTA_UP[range] : DELTA_DOWN[range], Math.abs(pct) + ' %'))
  const T = $derived(range === 'month' ? rep?.month : rep?.week)
  const per = $derived(!T ? 0 : Math.round(T.games / (range === 'month' ? 30 : ((new Date().getDay() + 6) % 7) + 1)))
  const listKey = $derived(range === 'month' ? 'month' : 'week')
  const gmax = $derived(Math.max(1, ...(rep?.games.map(g => g[listKey]) ?? [0])))
  const amax = $derived(Math.max(1, ...(rep?.apps.map(g => g[listKey]) ?? [0])))
  const hits = $derived(range === 'month' ? rep?.hits_month : rep?.hits_week)
  const limitDays = $derived(range === 'month' ? rep?.limit_days_month : rep?.limit_days_week)
  const arrow = (it: { month: number; before: number }) => (range !== 'month' || it.before < 600 ? 0 : it.month > it.before * 1.2 ? 1 : it.month < it.before * 0.8 ? -1 : 0)
  const bedKid = (k: string) => set[kid?.id ?? -1]?.[k] ?? ''
  async function putKid(key: string, v: string): Promise<boolean> {
    if (!kid?.id) return false
    let r = await api.familySet(kid.id, key, v, pin ?? undefined)
    if (!r.ok && !r.locked) { const q = await askParent('Parent PIN', kid.id); if (q !== null) { pin = q; r = await api.familySet(kid.id, key, v, q || undefined) } }
    if (r.ok) { set[kid.id] = { ...set[kid.id], [key]: v }; if (kid.id === app.profiles[app.prof]?.id) app.ps[key] = v; return true }
    toast(lockText(r) || 'Wrong PIN'); return false
  }
  const HIT: Record<string, string> = { limit: 'Daily time used up', bedtime: 'Bedtime reached while playing', refused_limit: 'Start refused: no time left', refused_bedtime: 'Start refused: past bedtime', refused_age: 'Start refused: age rating', refused_locked: 'Start refused: console locked' }

  async function extra(m: number) {
    if (!kid?.id) return
    let r = await api.familyExtra(kid.id, m, pin ?? '')
    // another child may have other parents: ask this child's parents
    if (!r.ok && !r.locked) { const q = await askParent('Parent PIN', kid.id); if (q !== null) { pin = q; r = await api.familyExtra(kid.id, m, q) } }
    toast(r.ok ? `${m} minutes added for ${kid.name}` : lockText(r) || 'Wrong PIN', 3600, 'family')
  }
  async function setKid(key: string, v: string) {
    if (!kid?.id) return
    let r = await api.familySet(kid.id, key, v, pin ?? undefined)
    if (!r.ok && !r.locked) { const q = await askParent('Parent PIN', kid.id); if (q !== null) { pin = q; r = await api.familySet(kid.id, key, v, q || undefined) } }
    if (r.ok) { set[kid.id] = { ...set[kid.id], [key]: v }; if (kid.id === app.profiles[app.prof]?.id) app.ps[key] = v; import('./state.svelte').then(m => m.applyAge()) }
    else toast(lockText(r) || 'Wrong PIN')
  }
  async function unknown(v: string) { const r = await api.familySet(null, 'age_unknown', v, pin ?? undefined); if (!r.ok) toast(lockText(r) || tr('Wrong PIN')); else { app.g.age_unknown = v; import('./state.svelte').then(m => m.applyAge()) } }
  async function allow(id: string, on: boolean) { const r = await api.ageAllow(id, on, pin ?? undefined); if (r.ok) { app.g['age_allow:' + id] = on ? 'true' : ''; import('./state.svelte').then(m => m.applyAge()) } else toast(lockText(r) || 'Wrong PIN') }

  const maxAge = $derived(parseInt(set[kid?.id ?? -1]?.age ?? 'all'))
  const hidden = $derived(isNaN(maxAge) ? [] : app.all.filter(g => { const a = app.ages[g.id]?.[0] ?? null; return a === null ? gs('age_unknown', 'hide') !== 'allow' || gs('age_allow:' + g.id) === 'true' : a > maxAge || gs('age_allow:' + g.id) === 'true' }).slice(0, 24))
</script>

{#if pin !== null}
  <div class="pd lg-scrim" role="dialog" aria-modal="true" aria-label={tr('Parent dashboard')}>
    <div class="card lg" data-ov>
      <header><span class="mk lg-orb"><Icon name="shield" size={44} /></span><div><div class="eyebrow">{tr('Family')}</div><h1>{tr('Parent dashboard')}</h1></div></header>
      {#if !kids.length}
        <div class="empty"><span class="ei"><Icon name="users" size={40} sw={1.3} /></span><p>{tr('No child profiles yet. Mark a profile as a child in Settings, Profiles, or in the Family setup.')}</p></div>
        <div class="acts"><button class="lg-pill pri" data-f data-default onclick={() => closeOv('parental')}>{tr('Close')}</button></div>
      {:else}
        <div class="kids" role="tablist" aria-label={tr('Children')}>
          {#each kids as k, i (k.id)}
            <button class="kid lg-pill" role="tab" aria-selected={i === sel} class:on={i === sel} data-f data-default={i === sel ? '' : undefined} onclick={() => (sel = i)}><span class="av"><Avatar id={k.id} name={k.name} /></span>{k.name}</button>
          {/each}
        </div>
        <div class="tabs" role="tablist" aria-label={tr('Parent dashboard')}>
          {#each [['overview', 'Overview'], ['rules', 'Bedtime and time'], ['age', 'Age']] as [id, label]}
            <button class="tab lg-pill" role="tab" aria-selected={tab === id} class:on={tab === id} data-f onclick={() => (tab = id as typeof tab)}>{tr(label)}</button>
          {/each}
        </div>
        {#if tab === 'overview' && rep}
          <div class="seg" role="tablist" aria-label={tr('Period')}>
            {#each [['day', 'Day'], ['week', 'Week'], ['month', 'Month']] as [id, label]}
              <button class="sg" role="tab" aria-selected={range === id} class:on={range === id} data-f onclick={() => (range = id as typeof range)}>{tr(label)}</button>
            {/each}
          </div>
          <section class="hero" aria-label={tr('Play time')}>
            <div class="big">{mins(head.now)}</div>
            <div class="trend" class:up={pct !== null && pct > 0} class:down={pct !== null && pct < 0}>
              {#if pct !== null && pct !== 0}<Icon name={pct > 0 ? 'up' : 'down'} size={18} sw={2} />{/if}<span>{trend}</span>
            </div>
          </section>
          <TimeBars {bars} dense={range === 'month'} height={range === 'month' ? 150 : 190} hint={tr('Play time')} />
          {#if T}
            <section class="tiles" aria-label={range === 'month' ? tr('Last 30 days') : tr('This week')}>
              <div class="tile"><span>{tr('Per day')}</span><b>{mins(per)}</b></div>
              <div class="tile"><span>{tr('Busiest day')}</span><b>{mins(T.best[1])}</b><em>{T.best[1] ? dloc(T.best[0], { weekday: 'short', day: 'numeric', month: 'short' }) : ''}</em></div>
              <div class="tile"><span>{tr('Sittings')}</span><b>{T.sessions}</b><em>{tr('Longest')}: {mins(T.longest)}</em></div>
              <div class="tile"><span>{tr('Limit used up')}</span><b>{limitDays}</b><em>{tr('days')}</em></div>
              <div class="tile"><span>{tr('Other programs')}</span><b>{mins(T.apps)}</b><em>{tr('Games')}: {mins(T.games)}</em></div>
            </section>
          {/if}
          <div class="two">
            <section aria-label={tr('Games')}>
              <div class="sub">{tr('Games')}<small>{range === 'month' ? tr('Last 30 days') : tr('This week')}</small></div>
              {#each rep.games.filter(g => g[listKey] > 0) as g (g.id)}
                <div class="line"><span class="nm">{g.title}{#if arrow(g)}<Icon name={arrow(g) > 0 ? 'up' : 'down'} size={14} sw={2} />{/if}</span><b>{mins(g[listKey])}</b><i class="fill" style:width="{(g[listKey] / gmax) * 100}%"></i></div>
              {:else}<div class="line dim">{tr('Nothing played this week.')}</div>{/each}
            </section>
            <section aria-label={tr('Programs')}>
              <div class="sub">{tr('Programs')}<small>{range === 'month' ? tr('Last 30 days') : tr('This week')}</small></div>
              {#each rep.apps.filter(g => g[listKey] > 0) as g (g.id)}
                <div class="line"><span class="nm">{g.title}{#if arrow(g)}<Icon name={arrow(g) > 0 ? 'up' : 'down'} size={14} sw={2} />{/if}</span><b>{mins(g[listKey])}</b><i class="fill" style:width="{(g[listKey] / amax) * 100}%"></i></div>
              {:else}<div class="line dim">{tr('No program time yet.')}</div>{/each}
            </section>
          </div>
          <section aria-label={tr('Limits hit')}>
            <div class="sub">{tr('Limits hit')}<small>{range === 'month' ? tr('Last 30 days') : tr('This week')}</small></div>
            {#each hits ?? [] as h}<div class="line"><span>{tr(HIT[h[0]] ?? h[0])}</span><b>{h[1]}</b></div>{:else}<div class="line dim">{tr('No limit was hit this week.')}</div>{/each}
          </section>
        {:else if tab === 'rules'}
          <section aria-label={tr('Extra time today')}>
            <div class="sub">{tr('Extra time today')}</div>
            <div class="acts">{#each [15, 30, 60] as m}<button class="lg-pill" data-f onclick={() => extra(m)}>+{m} {tr('minutes')}</button>{/each}</div>
          </section>
          <section aria-label={tr('Bedtime')}>
            <div class="sub">{tr('Bedtime')}</div>
            <Row label="Bedtime" desc="Games end at this time, with a calm card 10 and 1 minutes before so the game can save." kind="cycle" value={bedKid('bedtime') || 'off'} options={pairs(BED_STEPS.map(b => [b, b === 'off' ? 'Off' : b] as [string, string]))} onchange={v => putKid('bedtime', String(v))} />
            <Row label="A bedtime for each night" desc="Set a different bedtime for every night. A night belongs to the day it starts on." kind="toggle" on={bedKid('bedtime_wd') === 'true'} onchange={v => switchBed(kid.id!, bedKid('bedtime') || 'off', !!v, (k, x) => { set[kid.id!] = { ...set[kid.id!], [k]: x }; if (kid.id === app.profiles[app.prof]?.id) app.ps[k] = x })} />
            {#if bedKid('bedtime_wd') === 'true' || bedKid('bedtime')}<BedtimeWeek profile={kid.id!} get={bedKid} put={putKid} />{/if}
          </section>
        {:else if tab === 'age'}
          <section aria-label={tr('Age limit')}>
            <div class="sub">{tr('Age')}</div>
            <Row label="Hide games by age" desc="Ratings come from the Steam store (PEGI, USK or ESRB)." kind="cycle" value={set[kid.id!]?.age ?? 'all'} options={pairs([['all', 'Show all'], ['6', 'Up to 6'], ['12', 'Up to 12'], ['16', 'Up to 16']])} onchange={v => setKid('age', String(v))} />
            <Row label="Games without a rating" desc="Most games outside Steam have none." kind="cycle" value={gs('age_unknown', 'hide')} options={pairs([['hide', 'Hide unknown'], ['allow', 'Allow unknown']])} onchange={v => unknown(String(v))} />
            {#each hidden as g (g.id)}
              {@const ok = gs('age_allow:' + g.id) === 'true'}
              <Row label={raw(g.title)} desc={app.ages[g.id]?.[1] || tr('No rating')} kind="toggle" on={ok} onchange={v => allow(g.id, !!v)} />
            {/each}
          </section>
        {/if}
        <div class="acts"><button class="lg-pill" data-f onclick={() => { const k = kid?.id; closeOv('parental'); if (k != null) openHistory(k, 'timeline') }}>{tr('Play history')}</button><button class="lg-pill" data-f onclick={() => closeOv('parental')}>{tr('Close')}</button></div>
      {/if}
    </div>
  </div>
{/if}

<style>
  .pd { z-index: 82; }
  .card { width: 1100px; max-width: calc(1920px - 64px); box-sizing: border-box; max-height: 1016px; --lg-base: rgba(20, 21, 26, 0.9); overflow: auto; padding: 40px 52px; display: flex; flex-direction: column; gap: 24px; }
  header { display: flex; align-items: center; gap: 24px; }
  .mk { --s: 84px; border-radius: 26px; color: #fff; display: grid; place-items: center; }
  .eyebrow { font-size: 0.875rem; font-weight: 750; letter-spacing: 0.16em; text-transform: uppercase; color: color-mix(in srgb, var(--ac) 70%, #fff); }
  h1 { font-size: 2.25rem; font-weight: 760; }
  .kids, .tabs { display: flex; gap: 12px; flex-wrap: wrap; }
  .kid { display: flex; align-items: center; gap: 12px; height: 64px; padding: 0 26px 0 10px; font-size: 1.25rem; }
  .kid.on, .tab.on { box-shadow: inset 0 0 0 2px var(--ac); }
  .tab { height: 52px; padding: 0 26px; font-size: 1.125rem; }
  .av { position: relative; overflow: hidden; width: 44px; height: 44px; border-radius: 50%; display: grid; place-items: center; font-weight: 750; color: #0a0c14; }
  .seg { display: inline-flex; align-self: flex-start; padding: 5px; gap: 4px; border-radius: 999px; background: rgba(255, 255, 255, 0.07); }
  .sg { height: 46px; padding: 0 28px; border-radius: 999px; font-size: 1.0625rem; font-weight: 650; color: var(--dim); background: transparent; border: 0; cursor: pointer; transition: background 0.25s, color 0.25s; }
  .sg.on { background: rgba(255, 255, 255, 0.16); color: var(--ink); }
  .sg:focus-visible, .sg:focus { background: #fff; color: #0a0c14; outline: none; }
  .hero { display: flex; align-items: baseline; gap: 22px; flex-wrap: wrap; }
  .big { font-size: 3.25rem; font-weight: 760; letter-spacing: -0.02em; font-variant-numeric: tabular-nums; }
  .trend { display: inline-flex; align-items: center; gap: 6px; font-size: 1.125rem; color: var(--dim); }
  .trend.up, .trend.down { color: var(--ink); }
  .tiles { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 14px; }
  .tile { display: flex; flex-direction: column; gap: 6px; padding: 18px 18px 16px; border-radius: 22px; background: rgba(255, 255, 255, 0.05); min-width: 0; }
  .tile span { font-size: 0.875rem; font-weight: 700; letter-spacing: 0.1em; text-transform: uppercase; color: var(--dim); }
  .tile b { font-size: 1.5rem; font-weight: 720; font-variant-numeric: tabular-nums; }
  .tile em { font-style: normal; font-size: 0.9375rem; color: var(--dim); min-height: 1.2em; }
  .sub { font-size: 0.9375rem; font-weight: 700; letter-spacing: 0.12em; text-transform: uppercase; color: var(--dim); margin: 6px 0 12px; display: flex; justify-content: space-between; align-items: baseline; }
  .sub small { letter-spacing: 0; text-transform: none; font-size: 0.9375rem; font-weight: 500; }
  .two { display: grid; grid-template-columns: 1fr 1fr; gap: 36px; }
  .line { position: relative; display: flex; justify-content: space-between; gap: 16px; padding: 12px 4px; font-size: 1.125rem; border-bottom: 1px solid var(--line); }
  .line > * { position: relative; z-index: 1; }
  .line .nm { display: inline-flex; align-items: center; gap: 8px; min-width: 0; overflow-wrap: anywhere; }
  .line b { font-variant-numeric: tabular-nums; white-space: nowrap; }
  .fill { position: absolute; left: 0; bottom: -1px; height: 3px; border-radius: 3px; background: color-mix(in srgb, var(--ac) 70%, transparent); z-index: 0; }
  .line.dim, .empty { color: var(--dim); }
  .acts { display: flex; gap: 14px; flex-wrap: wrap; }
  .acts :global(.lg-pill) { height: 64px; padding: 0 28px; font-size: 1.1875rem; }
  .empty { font-size: 1.25rem; padding: 14px 0; }
  section :global(.srow) { margin-bottom: 8px; }
  .empty { display: flex; flex-direction: column; align-items: center; gap: 18px; }
  .empty p { margin: 0; max-width: 560px; }
  .empty .ei { width: 88px; height: 88px; border-radius: 50%; display: grid; place-items: center; background: rgba(255, 255, 255, 0.07); box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.25); color: var(--ink); }
</style>
