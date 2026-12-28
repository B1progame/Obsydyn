<script lang="ts">
  import HintText from './HintText.svelte'
  // All apps: every program on this PC in one place, started from here, and how long each one had the window in
  // front (today, the last seven days, the usual day of the week). Only a program's name and the time are kept,
  // on this PC. A child's time is shown to the child's parents, nobody else.
  import { onMount } from 'svelte'
  import Icon from './Icon.svelte'
  import Avatar from './Avatar.svelte'
  import { app, toast } from './state.svelte'
  import { desk } from './desk.svelte'
  import { api, type AppsTime, type AcctView } from './api'
  import { apps, loadApps, launchApp, setHidden, iconOf, span, shortSpan, tint } from './pcapps.svelte'
  import { tr, tf, raw, locale } from './lang.svelte'

  let view = $state<'apps' | 'time'>('apps')
  let showHidden = $state(false)
  let sel = $state(6)
  let who = $state<number | null>(null)
  let time = $state<AppsTime | null>(null)
  let kids = $state<AcctView[]>([])
  let denied = $state(false)

  const shown = $derived(apps.list.filter(a => showHidden || !a.hidden))
  const hiddenCount = $derived(apps.list.filter(a => a.hidden).length)
  const nameOf = (id: string) => time?.names[id] ?? id
  const kidName = (id: number) => app.profiles.find(p => p.id === id)?.name ?? ''

  async function loadTime() {
    try { time = await api.appsTime(who ?? undefined); denied = false } catch { time = null; denied = who !== null }
  }
  onMount(() => {
    loadApps()
    api.accountsGet().then(a => { kids = a.list.filter(x => x.role === 'child' && x.mine && x.id !== a.actor) }).catch(() => {})
    const i = setInterval(() => { if (view === 'time') loadTime() }, 30000)
    return () => clearInterval(i)
  })
  $effect(() => { who; loadTime() })

  async function open(id: string, name: string) {
    try { await launchApp(id, name) } catch (e) { toast(tr(String(e)), 4200) }
  }
  const dayName = (i: number, long = false) => {
    const w = ((time?.summary.weekday ?? 0) - (6 - i) + 14) % 7
    return new Date(2024, 0, 1 + w).toLocaleDateString(locale(), { weekday: long ? 'long' : 'short' })
  }
  const dayLabel = (i: number) => (i === 6 ? tr('Today') : i === 5 ? tr('Yesterday') : dayName(i, true))
  const sum = $derived(time?.summary)
  const peak = $derived(Math.max(1, ...(sum?.days ?? [0])))
  const avgPeak = $derived(Math.max(1, ...(sum?.weekday_avg ?? [0])))
  const rows = $derived((sum?.by_day[sel] ?? []).slice(0, 8))
  const top = $derived(Math.max(1, rows[0]?.secs ?? 1))
  const empty = $derived(!sum || sum.days.every(d => d === 0))
  // some programs only have a small icon, which Windows puts in the middle of a large empty picture: cut it out
  function grow(img: HTMLImageElement) {
    const crop = () => {
      const w = img.naturalWidth, h = img.naturalHeight
      if (w < 64 || h < 64) return
      const c = document.createElement('canvas'); c.width = w; c.height = h
      const x = c.getContext('2d', { willReadFrequently: true })!; x.drawImage(img, 0, 0)
      const px = x.getImageData(0, 0, w, h).data
      const m = Math.round(w * 0.08) // the outermost strip may carry Windows' faint frame
      let l = w, t = h, r = 0, b = 0
      for (let j = m; j < h - m; j++) for (let i = m; i < w - m; i++) if (px[(j * w + i) * 4 + 3] > 40) { l = Math.min(l, i); r = Math.max(r, i + 1); t = Math.min(t, j); b = Math.max(b, j + 1) }
      const s = Math.max(r - l, b - t)
      if (s <= 0 || s > w * 0.45) return
      const o = document.createElement('canvas'); o.width = o.height = s
      o.getContext('2d')!.drawImage(c, l, t, r - l, b - t, (s - (r - l)) / 2, (s - (b - t)) / 2, r - l, b - t)
      img.src = o.toDataURL()
    }
    img.addEventListener('load', crop, { once: true })
    if (img.complete) crop()
  }
  const wdShort = (w: number) => new Date(2024, 0, 1 + w).toLocaleDateString(locale(), { weekday: 'short' })
</script>

{#snippet pic(id: string, name: string, size: number)}
  {@const u = iconOf(id)}
  <span class="pic" style:width="{size}px" style:height="{size}px" style:border-radius="{Math.round(size * 0.26)}px" style:background={u ? 'rgba(255,255,255,0.08)' : tint(name)}>
    {#if u}<img src={u} alt="" draggable="false" use:grow />{:else}<b style:font-size="{Math.round(size * 0.42)}px">{[...name.trim()][0]?.toUpperCase() ?? '?'}</b>{/if}
  </span>
{/snippet}

<section class="pg scroll">
  <div class="top">
    <div class="seg lg-inset" role="tablist" aria-label={tr('All apps')}>
      <button class="plain" role="tab" aria-selected={view === 'apps'} class:on={view === 'apps'} data-f data-default onclick={() => (view = 'apps')}>{tr('Programs')}</button>
      <button class="plain" role="tab" aria-selected={view === 'time'} class:on={view === 'time'} data-f onclick={() => { view = 'time'; loadTime() }}>{tr('Time in programs')}</button>
    </div>
    <div class="tools">
      {#if view === 'apps' && hiddenCount}<button class="lg-pill" data-f onclick={() => (showHidden = !showHidden)}><Icon name="eye" size={22} />{showHidden ? tr('Hide hidden programs') : tf('Show {0} hidden', hiddenCount)}</button>{/if}
      {#if view === 'apps'}<button class="lg-pill" data-f onclick={() => loadApps(true)} aria-label={tr('Search again')}><Icon name="refresh" size={22} />{tr('Search again')}</button>{/if}
    </div>
  </div>

  {#if view === 'apps'}
    {#if !apps.loaded && !apps.failed}
      <p class="lead">{tr('Looking for the programs on this PC.')}</p>
    {:else if !shown.length}
      <p class="lead">{apps.failed ? tr('The programs of this PC could not be read.') : tr('No programs found yet.')}</p>
    {:else}
      <div class="grid">
        {#each shown as a (a.id)}
          <button class="tile lg-inset plain" class:dim={a.hidden} data-f onclick={() => open(a.id, a.name)} onoptions={() => setHidden(a.id, !a.hidden)} aria-label={a.hidden ? tf('{0}, hidden', raw(a.name)) : raw(a.name)}>
            {@render pic(a.id, a.name, 76)}
            <span class="nm">{raw(a.name)}</span>
            <span class="tm">{a.today ? tf('{0} today', span(a.today)) : a.hidden ? tr('Hidden') : ''}</span>
          </button>
        {/each}
      </div>
      <div class="note"><HintText text='Press [a] to open a program. Press [y] to hide it, or to show it again.' /></div>
    {/if}
  {:else}
    {#if kids.length}
      <div class="who" role="tablist" aria-label={tr('Whose time')}>
        <button class="lg-pill" role="tab" aria-selected={who === null} class:on={who === null} data-f onclick={() => (who = null)}>{tr('My time')}</button>
        {#each kids as k (k.id)}
          <button class="lg-pill" role="tab" aria-selected={who === k.id} class:on={who === k.id} data-f onclick={() => (who = k.id)}><span class="av"><Avatar id={k.id} name={kidName(k.id)} /></span>{raw(kidName(k.id))}</button>
        {/each}
      </div>
    {/if}
    {#if !desk.screentime && who === null}<p class="lead">{tr('This desktop does not tell which program is in front, so time in programs is not measured here.')}</p>{/if}
    {#if denied}
      <p class="lead">{tr('This profile\'s data is private.')}</p>
    {:else if !sum}
      <p class="lead">{tr('Looking for the programs on this PC.')}</p>
    {:else}
      <div class="two">
        <div class="lg panel">
          <div class="ph"><div class="eyebrow">{dayLabel(sel)}</div><div class="big">{span(sum.days[sel]) || tr('No time recorded')}</div></div>
          {#if empty}
            <div class="blank"><span class="ei lg-orb"><Icon name="clock" size={34} sw={1.4} /></span><p>{tr('The time starts counting now. Obsydyn notes which program is in front while you use this PC, and keeps it here on this PC.')}</p></div>
          {:else if !rows.length}
            <p class="none">{tr('No program was used on this day.')}</p>
          {:else}
            <div class="list">
              {#each rows as r (r.app)}
                <div class="row">
                  {@render pic(r.app, nameOf(r.app), 46)}
                  <div class="mid"><span class="rn">{raw(nameOf(r.app))}</span><i class="track"><b style:width="{Math.max(3, (r.secs / top) * 100)}%"></b></i></div>
                  <span class="rt">{span(r.secs)}</span>
                </div>
              {/each}
            </div>
          {/if}
        </div>

        <div class="lg panel">
          <div class="ph"><div class="eyebrow">{tr('Last 7 days')}</div><div class="big">{span(sum.days.reduce((t, x) => t + x, 0)) || tr('No time recorded')}</div></div>
          <div class="bars" role="tablist" aria-label={tr('Last 7 days')}>
            {#each sum.days as d, i}
              <button class="col plain" role="tab" aria-selected={sel === i} class:on={sel === i} data-f onclick={() => (sel = i)} aria-label="{dayLabel(i)}: {span(d) || tr('No time recorded')}">
                <span class="v">{shortSpan(d)}</span><i style:height="{Math.max(4, (d / peak) * 150)}px" class:z={!d}></i><span class="d">{dayName(i)}</span>
              </button>
            {/each}
          </div>
          <div class="sep"></div>
          <div class="eyebrow sm">{tr('The usual day of the week')}</div>
          <div class="avg" role="img" aria-label={tr('The usual day of the week')}>
            {#each sum.weekday_avg as v, w}
              <div class="ac" class:now={w === sum.weekday}><span class="v">{shortSpan(v)}</span><i style:height="{Math.max(3, (v / avgPeak) * 70)}px" class:z={!v}></i><span class="d">{wdShort(w)}</span></div>
            {/each}
          </div>
        </div>
      </div>
      <div class="note">{tr('Only the name of the program and the time are kept, on this PC. Parents can see the time of their children.')}</div>
      <div class="note">{tr('Games are counted under play time.')}</div>
    {/if}
  {/if}
</section>

<style>
  .top { display: flex; justify-content: space-between; align-items: center; gap: 24px; flex-wrap: wrap; }
  .seg { display: flex; gap: 6px; padding: 6px; border-radius: 40px; }
  .seg button { height: 60px; padding: 0 34px; border-radius: 30px; font-size: 1.3rem; font-weight: 600; color: var(--dim); transition: background 0.25s, color 0.25s, transform 0.28s var(--ease); }
  .seg button.on { color: var(--ink); background: rgba(255, 255, 255, 0.14); box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.3); }
  .seg button:focus { background: #fff; color: #0a0c14; transform: scale(1.03); }
  .tools { display: flex; gap: 12px; flex-wrap: wrap; }
  .tools :global(.lg-pill), .who :global(.lg-pill) { height: 60px; padding: 0 26px; font-size: 1.15rem; display: inline-flex; align-items: center; gap: 10px; }
  .lead { font-size: 1.3rem; color: var(--dim); margin: 40px 6px; max-width: 760px; line-height: 1.5; }

  .grid { display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: 20px; padding: 6px; }
  .tile { display: flex; flex-direction: column; align-items: flex-start; gap: 8px; padding: 24px 22px 20px; min-height: 196px; text-align: left; border-radius: var(--lg-r-in); transition: transform 0.28s var(--ease), box-shadow 0.28s, opacity 0.25s; }
  .tile.dim { opacity: 0.55; }
  .tile:focus { transform: scale(1.04); box-shadow: 0 0 0 4px #fff, 0 26px 60px rgba(0, 0, 0, 0.5); opacity: 1; }
  .nm { font-size: 1.25rem; font-weight: 650; line-height: 1.25; max-width: 100%; overflow: hidden; display: -webkit-box; -webkit-line-clamp: 2; line-clamp: 2; -webkit-box-orient: vertical; margin-top: 8px; overflow-wrap: anywhere; }
  .tm { font-size: 0.95rem; color: var(--dim); min-height: 1.2em; }
  .pic { display: grid; place-items: center; overflow: hidden; flex: none; box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.25), 0 6px 18px rgba(0, 0, 0, 0.3); }
  .pic img { width: 100%; height: 100%; object-fit: contain; padding: 6%; box-sizing: border-box; }
  .pic b { font-weight: 720; color: rgba(255, 255, 255, 0.92); }
  .note { font-size: 1.05rem; color: var(--dim); margin: 6px 8px 0; max-width: 980px; line-height: 1.5; }

  .who { display: flex; gap: 12px; flex-wrap: wrap; }
  .who .on { box-shadow: inset 0 0 0 2px var(--ac); }
  .av { position: relative; overflow: hidden; width: 40px; height: 40px; border-radius: 50%; display: grid; place-items: center; font-weight: 750; color: #0a0c14; margin-left: -12px; }
  .two { display: grid; grid-template-columns: minmax(0, 1.15fr) minmax(0, 1fr); gap: 28px; align-items: start; }
  .panel { padding: 34px 38px 36px; display: flex; flex-direction: column; gap: 20px; min-height: 560px; box-sizing: border-box; }
  .eyebrow { font-size: 0.875rem; font-weight: 750; letter-spacing: 0.16em; text-transform: uppercase; color: color-mix(in srgb, var(--ac) 70%, #fff); }
  .eyebrow.sm { color: var(--dim); font-size: 0.8rem; }
  .big { font-size: 2.4rem; font-weight: 740; letter-spacing: -0.02em; margin-top: 4px; font-variant-numeric: tabular-nums; }
  .list { display: flex; flex-direction: column; gap: 14px; }
  .row { display: flex; align-items: center; gap: 16px; }
  .mid { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 8px; }
  .rn { font-size: 1.15rem; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .track { display: block; height: 8px; border-radius: 4px; background: rgba(255, 255, 255, 0.1); overflow: hidden; }
  .track b { display: block; height: 100%; border-radius: 4px; background: linear-gradient(90deg, var(--ac2), var(--ac)); transition: width 0.6s var(--ease); }
  .rt { min-width: 96px; text-align: right; font-size: 1.05rem; color: var(--dim); font-variant-numeric: tabular-nums; white-space: nowrap; }
  .none { color: var(--dim); font-size: 1.15rem; margin: 20px 0; }
  .blank { display: flex; flex-direction: column; align-items: flex-start; gap: 18px; margin-top: 14px; color: var(--dim); }
  .blank p { margin: 0; font-size: 1.15rem; line-height: 1.5; max-width: 520px; }
  .ei { --s: 76px; display: grid; place-items: center; color: var(--ink); }

  .bars { display: flex; gap: 10px; align-items: flex-end; height: 226px; }
  .col { flex: 1; min-width: 0; height: 100%; border-radius: 22px; display: flex; flex-direction: column; align-items: center; justify-content: flex-end; gap: 6px; padding: 8px 2px 8px; transition: background 0.25s, transform 0.28s var(--ease); }
  .col i, .ac i { display: block; width: 100%; max-width: 54px; border-radius: 12px 12px 5px 5px; background: linear-gradient(180deg, var(--ac2), var(--ac)); opacity: 0.55; transition: opacity 0.25s, height 0.5s var(--ease); }
  .col.on i { opacity: 1; }
  .col i.z, .ac i.z { background: rgba(255, 255, 255, 0.16); opacity: 1; }
  .col:focus { background: rgba(255, 255, 255, 0.16); transform: scale(1.04); box-shadow: 0 0 0 3px #fff; }
  .col.on:not(:focus) { background: rgba(255, 255, 255, 0.07); }
  .v { font-size: 0.82rem; color: var(--dim); min-height: 1.2em; font-variant-numeric: tabular-nums; white-space: nowrap; }
  .d { font-size: 0.98rem; color: var(--dim); }
  .col.on .d { color: var(--ink); font-weight: 650; }
  .sep { height: 1px; background: linear-gradient(90deg, transparent, rgba(255, 255, 255, 0.16), transparent); }
  .avg { display: flex; gap: 10px; align-items: flex-end; height: 130px; }
  .ac { flex: 1; min-width: 0; display: flex; flex-direction: column; align-items: center; justify-content: flex-end; gap: 4px; }
  .ac i { opacity: 0.4; }
  .ac.now i { opacity: 0.9; }
  .ac.now .d { color: var(--ink); font-weight: 650; }
</style>
