<script lang="ts">
  // The parent dashboard: a week per child (time per day, top games, limits hit), extra time, and which games
  // the age limit hides. Opens only with the parent PIN.
  import Icon from './Icon.svelte'
  import Row from './Row.svelte'
  import Avatar from './Avatar.svelte'
  import { app, closeOv, toast, gs } from './state.svelte'
  import { api, type FamilyReport } from './api'
  import { askParent, famSet, lockText } from './parent.svelte'
  import { backHandlers, focusFirst } from './nav'
  import { locale, tr, tf, raw } from './lang.svelte'
  import { pairs } from './Opt'
  import { onMount } from 'svelte'

  let pin = $state<string | null>(null)
  let sel = $state(0)
  let rep = $state<FamilyReport | null>(null)
  let set = $state<Record<number, Record<string, string>>>({})
  const kids = $derived(app.profiles.filter(p => p.kind.kind === 'full' && p.id !== null && set[p.id!]?.child === 'true'))
  const kid = $derived(kids[sel])
  const mins = (s: number) => (s >= 3600 ? `${Math.floor(s / 3600)} h ${Math.round((s % 3600) / 60)} min` : `${Math.round(s / 60)} min`)

  onMount(async () => {
    const p = await askParent('Parent PIN')
    if (p === null) { closeOv('parental'); return }
    pin = p
    for (const x of app.profiles) if (x.id !== null) set[x.id] = await api.settingsGet(x.id)
    // ratings for the games the age limits hide
    try { if (await api.ageFill(app.all.filter(g => g.source === 'steam').map(g => g.id))) app.ages = await api.ageRatings() } catch {}
    await load()
    setTimeout(() => focusFirst('[data-default]'), 80)
  })
  async function load() { rep = kid?.id != null ? await api.familyReport(kid.id) : null }
  $effect(() => { kid?.id; if (pin !== null) load() })
  $effect(() => { backHandlers.parental = () => closeOv('parental'); return () => { delete backHandlers.parental } })

  const day = (d: string) => new Date(d + 'T12:00:00').toLocaleDateString(locale(), { weekday: 'short' })
  const peak = $derived(Math.max(3600, ...(rep?.days.map(d => d[2]) ?? [0])))
  const HIT: Record<string, string> = { limit: 'Daily time used up', bedtime: 'Bedtime reached while playing', refused_limit: 'Start refused: no time left', refused_bedtime: 'Start refused: past bedtime', refused_age: 'Start refused: age rating', refused_locked: 'Start refused: console locked' }

  async function extra(m: number) {
    if (!kid?.id) return
    const r = await api.familyExtra(kid.id, m, pin ?? '')
    toast(r.ok ? `${m} minutes added for ${kid.name}` : lockText(r) || 'Wrong PIN', 3600, 'family')
  }
  async function setKid(key: string, v: string) {
    if (!kid?.id) return
    const r = await api.familySet(kid.id, key, v, pin ?? undefined)
    if (r.ok) { set[kid.id] = { ...set[kid.id], [key]: v }; if (kid.id === app.profiles[app.prof]?.id) app.ps[key] = v; import('./state.svelte').then(m => m.applyAge()) }
    else toast(lockText(r) || 'Wrong PIN')
  }
  async function unknown(v: string) { const r = await api.familySet(null, 'age_unknown', v, pin ?? undefined); if (r.ok) { app.g.age_unknown = v; import('./state.svelte').then(m => m.applyAge()) } }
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
        {#if rep}
          <section aria-label={tr('This week')}>
            <div class="sub">{tr('This week')}<b>{mins(rep.total)}</b></div>
            <div class="bars" role="list">
              {#each rep.days as d}
                <div class="col" role="listitem" aria-label="{day(d[0])}: {mins(d[2])}"><span class="v">{d[2] ? mins(d[2]) : ''}</span><i style:height="{Math.max(3, (d[2] / peak) * 150)}px" class:z={!d[2]}></i><span class="d">{day(d[0])}</span></div>
              {/each}
            </div>
          </section>
          <div class="two">
            <section aria-label={tr('Top games')}>
              <div class="sub">{tr('Top games')}</div>
              {#each rep.top as t}<div class="line"><span>{t[0]}</span><b>{mins(t[1])}</b></div>{:else}<div class="line dim">{tr('Nothing played this week.')}</div>{/each}
            </section>
            <section aria-label={tr('Limits hit')}>
              <div class="sub">{tr('Limits hit')}</div>
              {#each rep.hits as h}<div class="line"><span>{tr(HIT[h[0]] ?? h[0])}</span><b>{h[1]}</b></div>{:else}<div class="line dim">{tr('No limit was hit this week.')}</div>{/each}
            </section>
          </div>
          <section aria-label={tr('Extra time today')}>
            <div class="sub">{tr('Extra time today')}</div>
            <div class="acts">{#each [15, 30, 60] as m}<button class="lg-pill" data-f onclick={() => extra(m)}>+{m} {tr('minutes')}</button>{/each}</div>
          </section>
        {/if}
        <section aria-label={tr('Age limit')}>
          <div class="sub">{tr('Age')}</div>
          <Row label="Hide games by age" desc="Ratings come from the Steam store (PEGI, USK or ESRB)." kind="cycle" value={set[kid.id!]?.age ?? 'all'} options={pairs([['all', 'Show all'], ['6', 'Up to 6'], ['12', 'Up to 12'], ['16', 'Up to 16']])} onchange={v => setKid('age', String(v))} />
          <Row label="Games without a rating" desc="Most games outside Steam have none." kind="cycle" value={gs('age_unknown', 'hide')} options={pairs([['hide', 'Hide unknown'], ['allow', 'Allow unknown']])} onchange={v => unknown(String(v))} />
          {#each hidden as g (g.id)}
            {@const ok = gs('age_allow:' + g.id) === 'true'}
            <Row label={raw(g.title)} desc={app.ages[g.id]?.[1] || tr('No rating')} kind="toggle" on={ok} onchange={v => allow(g.id, !!v)} />
          {/each}
        </section>
        <div class="acts"><button class="lg-pill" data-f onclick={() => closeOv('parental')}>{tr('Close')}</button></div>
      {/if}
    </div>
  </div>
{/if}

<style>
  .pd { z-index: 82; }
  .card { width: 1100px; max-width: calc(100vw - 64px); box-sizing: border-box; max-height: 960px; max-height: calc(100vh - 64px); overflow: auto; padding: 40px 52px; display: flex; flex-direction: column; gap: 22px; }
  header { display: flex; align-items: center; gap: 24px; }
  .mk { --s: 84px; border-radius: 26px; color: #fff; display: grid; place-items: center; }
  .eyebrow { font-size: 0.875rem; font-weight: 750; letter-spacing: 0.16em; text-transform: uppercase; color: color-mix(in srgb, var(--ac) 70%, #fff); }
  h1 { font-size: 2.25rem; font-weight: 760; }
  .kids { display: flex; gap: 12px; flex-wrap: wrap; }
  .kid { display: flex; align-items: center; gap: 12px; height: 64px; padding: 0 26px 0 10px; font-size: 1.25rem; }
  .kid.on { box-shadow: inset 0 0 0 2px var(--ac); }
  .av { position: relative; overflow: hidden; width: 44px; height: 44px; border-radius: 50%; display: grid; place-items: center; font-weight: 750; color: #0a0c14; }
  .sub { font-size: 0.9375rem; font-weight: 700; letter-spacing: 0.12em; text-transform: uppercase; color: var(--dim); margin: 6px 0 12px; display: flex; justify-content: space-between; }
  .sub b { letter-spacing: 0; text-transform: none; color: var(--ink); font-size: 1.125rem; }
  .bars { display: flex; gap: 14px; align-items: flex-end; height: 210px; }
  .col { flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: flex-end; gap: 6px; }
  .col i { width: 100%; max-width: 90px; border-radius: 12px 12px 4px 4px; background: linear-gradient(180deg, var(--ac2), var(--ac)); }
  .col i.z { background: rgba(255, 255, 255, 0.18); }
  .v { font-size: 0.875rem; color: var(--dim); min-height: 1.2em; font-variant-numeric: tabular-nums; }
  .d { font-size: 1rem; color: var(--dim); }
  .two { display: grid; grid-template-columns: 1fr 1fr; gap: 30px; }
  .line { display: flex; justify-content: space-between; gap: 16px; padding: 9px 4px; font-size: 1.125rem; border-bottom: 1px solid var(--line); }
  .line.dim, .empty { color: var(--dim); }
  .acts { display: flex; gap: 14px; }
  .acts :global(.lg-pill) { height: 64px; padding: 0 28px; font-size: 1.1875rem; }
  .empty { font-size: 1.25rem; padding: 14px 0; }
  section :global(.srow) { margin-bottom: 8px; }
  .empty { display: flex; flex-direction: column; align-items: center; gap: 18px; }
  .empty p { margin: 0; max-width: 560px; }
  .empty .ei { width: 88px; height: 88px; border-radius: 50%; display: grid; place-items: center; background: rgba(255, 255, 255, 0.07); box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.25); color: var(--ink); }
</style>
