<script lang="ts">
  // Play history of one player: when which game was played, for how long, with the pictures taken during it; and the
  // comparison with the other players of this PC who allowed it. Read from this PC only (parentrep.rs). A profile sees
  // its own, the parents of a child see the child's.
  import Icon from './Icon.svelte'
  import Row from './Row.svelte'
  import { app, closeOv, toast, pid } from './state.svelte'
  import { api, type Sitting, type HomeCompare } from './api'
  import { hist } from './playhist.svelte'
  import { backHandlers, focusFirst } from './nav'
  import { locale, tr, tf, raw } from './lang.svelte'
  import { onMount } from 'svelte'
  import { span } from './pcapps.svelte'

  const me = pid()
  const target = $derived(hist.profile ?? me)
  const own = $derived(target === me)
  const who = $derived(app.profiles.find(p => p.id === target)?.name ?? '')
  let list = $state<Sitting[] | null>(null)
  let cmp = $state<HomeCompare | null>(null)
  let ask = $state<number | null>(null)
  let big = $state<{ src: string; title: string } | null>(null)
  let tab = $state<'timeline' | 'compare'>(hist.tab)

  // never a placeholder name ("appid_123"): the library's title, else the entry stays hidden
  const named = (l: Sitting[]) => l.map(s => ({ ...s, title: app.games.find(g => g.id === s.game)?.title ?? s.title })).filter(s => !/^appid_\d+$/.test(s.title))
  async function load() { try { list = named(await api.sessionsList(target, 80)) } catch { list = [] } }
  async function loadCmp() { try { cmp = await api.compareGet() } catch { cmp = null } }
  onMount(() => { load(); if (own) loadCmp(); setTimeout(() => focusFirst('[data-default]'), 120) })
  $effect(() => { backHandlers.history = () => (big ? (big = null) : closeOv('history')); return () => { delete backHandlers.history } })

  const mins = (s: number) => span(s) || tf('{0} min', 1)
  const clock = (t: number) => new Date(t * 1000).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' })
  const dayKey = (t: number) => new Date(t * 1000).toDateString()
  function dayName(t: number) {
    const d = new Date(t * 1000), n = new Date()
    if (d.toDateString() === n.toDateString()) return tr('Today')
    if (d.toDateString() === new Date(n.getTime() - 86400000).toDateString()) return tr('Yesterday')
    return d.toLocaleDateString(locale(), { weekday: 'long', day: 'numeric', month: 'long' })
  }
  const groups = $derived.by(() => {
    const g: { key: string; name: string; items: Sitting[]; secs: number }[] = []
    for (const s of list ?? []) {
      const t = s.open ? Date.now() / 1000 : s.end
      const k = dayKey(t)
      let x = g[g.length - 1]
      if (!x || x.key !== k) { x = { key: k, name: dayName(t), items: [], secs: 0 }; g.push(x) }
      x.items.push(s); x.secs += s.secs
    }
    return g
  })

  async function remove(s: Sitting, pictures: boolean) {
    try { await api.sessionDelete(target, [s.id], pictures); ask = null; toast(pictures && s.shot_count ? 'Entry and pictures deleted' : 'Entry deleted', 3200, 'family'); await load() } catch (e) { toast(String(e)) }
  }
  async function view(path: string, thumb: string, title: string) {
    big = { src: thumb, title }
    try { const full = await api.screenshotImage(path); if (full && big) big = { src: full, title } } catch {}
  }
  async function allow(on: boolean) { await api.compareSet(on); await loadCmp() }

  // the comparison: for each shared game two or more bars side by side, scaled to the highest value
  const maxSecs = $derived(Math.max(1, ...(cmp?.shared.flatMap(s => s.by.map(b => b[0])) ?? [0]), ...(cmp?.people.map(p => p.week) ?? [0])))
  const topTotal = $derived(Math.max(1, ...(cmp?.people.map(p => p.secs) ?? [0])))
</script>

<div class="hs lg-scrim" role="dialog" aria-modal="true" aria-label={tr('Play history')}>
  <div class="card lg" data-ov>
    <header>
      <span class="mk lg-orb"><Icon name={tab === 'compare' ? 'trophy' : 'clock'} size={44} /></span>
      <div><div class="eyebrow">{raw(who)}</div><h1>{tab === 'compare' ? tr('Compare at home') : tr('Play history')}</h1></div>
    </header>
    {#if own}
      <div class="seg" role="tablist" aria-label={tr('Play history')}>
        <button class="sg" role="tab" aria-selected={tab === 'timeline'} class:on={tab === 'timeline'} data-f data-default={tab === 'timeline' ? '' : undefined} onclick={() => (tab = 'timeline')}>{tr('Timeline')}</button>
        <button class="sg" role="tab" aria-selected={tab === 'compare'} class:on={tab === 'compare'} data-f data-default={tab === 'compare' ? '' : undefined} onclick={() => (tab = 'compare')}>{tr('Compare')}</button>
      </div>
    {/if}

    {#if tab === 'timeline'}
      {#if list === null}
        <div class="note">{tr('Loading')}</div>
      {:else if !list.length}
        <div class="empty"><span class="ei"><Icon name="clock" size={40} sw={1.3} /></span><p>{tr('No games played yet. Every game you play shows up here.')}</p></div>
      {:else}
        {#each groups as g (g.key)}
          <section aria-label={g.name}>
            <div class="sub">{g.name}<b>{mins(g.secs)}</b></div>
            {#each g.items as s (s.id)}
              <div class="sit lg-inset">
                <div class="when"><b>{clock(s.started)}</b><span>{s.open ? tr('Playing now') : clock(s.end)}</span></div>
                <div class="mid">
                  <div class="t">{raw(s.title)}</div>
                  <div class="d">{mins(s.secs)}{#if s.shot_count}{' · '}{tf('{0} pictures', s.shot_count)}{/if}</div>
                  {#if s.shots.length}
                    <div class="pics">
                      {#each s.shots as p (p.path)}
                        <button class="pic plain" data-f aria-label={tr('Show picture')} onclick={() => view(p.path, p.thumb, s.title)}>{#if p.thumb}<img src={p.thumb} alt="" loading="lazy" />{:else}<Icon name="image" size={26} sw={1.4} />{/if}</button>
                      {/each}
                      {#if s.shot_count > s.shots.length}<span class="more">+{s.shot_count - s.shots.length}</span>{/if}
                    </div>
                  {/if}
                </div>
                <div class="act">
                  {#if s.open}
                    <span class="live">{tr('Playing now')}</span>
                  {:else if ask === s.id}
                    <button class="lg-pill danger" data-f onclick={() => remove(s, false)}>{tr('Delete entry')}</button>
                    {#if s.shot_count}<button class="lg-pill danger" data-f onclick={() => remove(s, true)}>{tr('Delete entry and pictures')}</button>{/if}
                    <button class="lg-pill" data-f onclick={() => (ask = null)}>{tr('Cancel')}</button>
                  {:else}
                    <button class="lg-pill" data-f onclick={() => (ask = s.id)}>{tr('Delete')}</button>
                  {/if}
                </div>
              </div>
            {/each}
          </section>
        {/each}
      {/if}
    {:else if cmp}
      <Row label="Show me in the comparison" desc="The other players of this PC who allowed it can see your play time and trophies next to theirs. You see theirs only when you allow it too." kind="toggle" on={cmp.me_ok} onchange={v => allow(!!v)} />
      {#if !cmp.me_ok}
        <div class="empty"><span class="ei"><Icon name="users" size={40} sw={1.3} /></span><p>{tr('Switch it on to see how you and the others compare.')}</p></div>
      {:else if cmp.people.length < 2}
        <div class="empty"><span class="ei"><Icon name="users" size={40} sw={1.3} /></span><p>{tr('Nobody else allowed the comparison yet.')}</p></div>
      {:else}
        <section aria-label={tr('Together')}>
          <div class="sub">{tr('Together')}<small>{tr('Trophies here are the play trophies Obsydyn gives for each game.')}</small></div>
          <div class="people" style:--n={cmp.people.length}>
            {#each cmp.people as p, i (p.id)}
              <div class="pp lg-inset" class:me={i === 0}>
                <div class="nm">{raw(p.name)}</div>
                <div class="big">{mins(p.secs)}</div>
                <div class="bar"><i style:width="{(p.secs / topTotal) * 100}%"></i></div>
                <div class="meta"><span>{tr('This week')}</span><b>{mins(p.week)}</b></div>
                <div class="meta"><span>{tr('Trophies')}</span><b>{p.trophies}</b></div>
                <div class="meta"><span>{tr('Games')}</span><b>{p.games}</b></div>
              </div>
            {/each}
          </div>
        </section>
        <section aria-label={tr('Games you both play')}>
          <div class="sub">{tr('Games you both play')}</div>
          {#each cmp.shared as g (g.game)}
            {@const best = Math.max(...g.by.map(b => b[0]))}
            <div class="sh">
              <div class="gt">{raw(g.title)}</div>
              {#each g.by as b, i}
                {#if cmp.people[i]}
                  <div class="rw" class:lead={b[0] === best && b[0] > 0}>
                    <span class="who">{raw(cmp.people[i].name)}</span>
                    <span class="trk"><i style:width="{(b[0] / maxSecs) * 100}%"></i></span>
                    <span class="val">{b[0] ? mins(b[0]) : '–'}</span>
                    <span class="tro"><Icon name="trophy" size={16} sw={1.7} />{b[1]} / {cmp.trophy_total}</span>
                  </div>
                {/if}
              {/each}
            </div>
          {:else}<div class="line dim">{tr('No game played by more than one of you yet.')}</div>{/each}
        </section>
      {/if}
      {#if cmp.waiting.length}<div class="note">{tf('Has not allowed the comparison: {0}', cmp.waiting.join(', '))}</div>{/if}
    {/if}
    <div class="acts"><button class="lg-pill" data-f data-default={tab === 'timeline' && !own ? '' : undefined} onclick={() => closeOv('history')}>{tr('Close')}</button></div>
  </div>
  {#if big}
    <button class="big-pic plain" data-f aria-label={tr('Close')} onclick={() => (big = null)}><img src={big.src} alt={big.title} /></button>
  {/if}
</div>

<style>
  .hs { z-index: 82; }
  .card { width: 1000px; max-width: calc(1920px - 64px); box-sizing: border-box; max-height: 1016px; --lg-base: rgba(20, 21, 26, 0.9); overflow: auto; padding: 40px 52px; display: flex; flex-direction: column; gap: 22px; }
  header { display: flex; align-items: center; gap: 24px; }
  .mk { --s: 84px; border-radius: 26px; color: #fff; display: grid; place-items: center; }
  .eyebrow { font-size: 0.875rem; font-weight: 750; letter-spacing: 0.16em; text-transform: uppercase; color: color-mix(in srgb, var(--ac) 70%, #fff); }
  h1 { font-size: 2.25rem; font-weight: 760; }
  .seg { display: inline-flex; align-self: flex-start; padding: 5px; gap: 4px; border-radius: 999px; background: rgba(255, 255, 255, 0.07); }
  .sg { height: 46px; padding: 0 28px; border-radius: 999px; font-size: 1.0625rem; font-weight: 650; color: var(--dim); background: transparent; border: 0; cursor: pointer; transition: background 0.25s, color 0.25s; }
  .sg.on { background: rgba(255, 255, 255, 0.16); color: var(--ink); }
  .sg:focus { background: #fff; color: #0a0c14; outline: none; }
  .sub { font-size: 0.9375rem; font-weight: 700; letter-spacing: 0.12em; text-transform: uppercase; color: var(--dim); margin: 8px 0 12px; display: flex; justify-content: space-between; align-items: baseline; gap: 20px; }
  .sub b { letter-spacing: 0; text-transform: none; color: var(--ink); font-size: 1.0625rem; }
  .sub small { letter-spacing: 0; text-transform: none; font-size: 0.9375rem; font-weight: 500; text-align: right; }
  .sit { display: grid; grid-template-columns: 110px 1fr auto; gap: 22px; align-items: start; padding: 20px 24px; border-radius: var(--lg-r-in); margin-bottom: 12px; }
  .when { display: flex; flex-direction: column; gap: 4px; font-variant-numeric: tabular-nums; }
  .when b { font-size: 1.25rem; }
  .when span { color: var(--dim); font-size: 1rem; }
  .t { font-size: 1.3125rem; font-weight: 700; overflow-wrap: anywhere; }
  .d { color: var(--dim); font-size: 1.0625rem; margin-top: 4px; }
  .pics { display: flex; gap: 10px; margin-top: 14px; align-items: center; flex-wrap: wrap; }
  .pic { width: 132px; height: 74px; border-radius: 14px; overflow: hidden; background: rgba(255, 255, 255, 0.07); display: grid; place-items: center; transition: transform 0.28s var(--ease), box-shadow 0.25s; padding: 0; }
  .pic img { width: 100%; height: 100%; object-fit: cover; display: block; }
  .pic:focus { transform: scale(1.06); box-shadow: 0 0 0 3px #fff; }
  .more { color: var(--dim); font-size: 1rem; padding: 0 6px; }
  .act { display: flex; gap: 10px; flex-wrap: wrap; justify-content: flex-end; max-width: 300px; }
  .act :global(.lg-pill) { height: 52px; padding: 0 22px; font-size: 1.0625rem; }
  .live { color: color-mix(in srgb, var(--ac) 70%, #fff); font-weight: 650; }
  .people { display: grid; grid-template-columns: repeat(var(--n), minmax(0, 1fr)); gap: 16px; }
  .pp { padding: 22px 24px; border-radius: var(--lg-r-in); display: flex; flex-direction: column; gap: 10px; }
  .pp.me { box-shadow: inset 0 0 0 2px color-mix(in srgb, var(--ac) 70%, transparent); }
  .pp .nm { font-weight: 700; font-size: 1.1875rem; }
  .pp .big { font-size: 2rem; font-weight: 740; font-variant-numeric: tabular-nums; }
  .bar { height: 8px; border-radius: 8px; background: rgba(255, 255, 255, 0.08); overflow: hidden; }
  .bar i { display: block; height: 100%; border-radius: 8px; background: linear-gradient(90deg, var(--ac2), var(--ac)); transition: width 0.5s var(--ease); }
  .meta { display: flex; justify-content: space-between; font-size: 1.0625rem; color: var(--dim); }
  .meta b { color: var(--ink); font-variant-numeric: tabular-nums; }
  .sh { padding: 16px 4px 14px; border-bottom: 1px solid var(--line); display: flex; flex-direction: column; gap: 10px; }
  .gt { font-weight: 700; font-size: 1.1875rem; }
  .rw { display: grid; grid-template-columns: 120px 1fr 120px 100px; gap: 16px; align-items: center; font-size: 1.0625rem; }
  .who { color: var(--dim); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .trk { height: 10px; border-radius: 10px; background: rgba(255, 255, 255, 0.07); overflow: hidden; }
  .trk i { display: block; height: 100%; border-radius: 10px; background: rgba(255, 255, 255, 0.34); transition: width 0.5s var(--ease); }
  .rw.lead .trk i { background: linear-gradient(90deg, var(--ac2), var(--ac)); }
  .rw.lead .who { color: var(--ink); }
  .val { font-variant-numeric: tabular-nums; text-align: right; }
  .tro { display: inline-flex; align-items: center; gap: 6px; color: var(--dim); font-variant-numeric: tabular-nums; justify-content: flex-end; }
  .note, .line.dim { color: var(--dim); font-size: 1.0625rem; }
  .acts { display: flex; gap: 14px; }
  .acts :global(.lg-pill) { height: 64px; padding: 0 28px; font-size: 1.1875rem; }
  .empty { display: flex; flex-direction: column; align-items: center; gap: 18px; color: var(--dim); font-size: 1.25rem; padding: 14px 0; }
  .empty p { margin: 0; max-width: 560px; text-align: center; }
  .empty .ei { width: 88px; height: 88px; border-radius: 50%; display: grid; place-items: center; background: rgba(255, 255, 255, 0.07); box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.25); color: var(--ink); }
  .big-pic { position: fixed; inset: 0; z-index: 90; display: grid; place-items: center; background: rgba(0, 0, 0, 0.78); padding: 40px; }
  .big-pic img { max-width: 100%; max-height: 100%; border-radius: 22px; box-shadow: 0 30px 80px rgba(0, 0, 0, 0.6); }
  :global(.lg-pill.danger) { color: #ffb4a8; }
  @media (prefers-reduced-motion: reduce) { .bar i, .trk i, .pic { transition: none; } }
</style>
