<script lang="ts">
  // Routines with one button: a list, an editor that offers only what Obsydyn can already do, and a preview
  // before the first run.
  import { onMount, tick } from 'svelte'
  import Icon from './Icon.svelte'
  import AskText from './AskText.svelte'
  import { app, closeOv } from './state.svelte'
  import { api, type AudioInfo, type PcAppView } from './api'
  import { backHandlers, focusFirst } from './nav'
  import { tr, raw } from './lang.svelte'
  import { MEDIA } from './catalog'
  import { routines, saveRoutines, runRoutine, stepText, routineUi } from './ablaufrun.svelte'
  import { MAX_STEPS, MAX_ROUTINES, type Routine, type Step } from './ablaufcalc'

  const list = $derived(routines())
  type View = 'list' | 'edit' | 'add' | 'preview'
  let view = $state<View>('list')
  let id = $state('')
  let group = $state('')
  let naming = $state(false)
  let audio = $state<AudioInfo | null>(null)
  let apps = $state<PcAppView[]>([])
  let hdr = $state(false), tv = $state(false)
  const r = $derived(list.find(x => x.id === id))

  const refocus = async (sel = '[data-default]') => { await tick(); setTimeout(() => focusFirst(sel), 40) }
  function show(v: View, at = id) { view = v; id = at; group = ''; refocus() }
  const change = (f: (x: Routine) => Routine) => saveRoutines(list.map(x => (x.id === id ? f(x) : x)))
  // other steps than the ones that were previewed: show the preview again
  const setSteps = (steps: Step[]) => change(x => ({ ...x, steps, seen: false }))

  function add(name: string, steps: Step[]) {
    const n: Routine = { id: Date.now().toString(36), name, steps, seen: false }
    saveRoutines([...list, n])
    show('edit', n.id)
  }
  const movie = () => add(tr('Movie night'), [{ k: 'night', on: true }, { k: 'volume', v: 40 }])
  function pick(s: Step) {
    if (!r) return
    setSteps([...r.steps, s])
    show('edit')
  }
  function up(i: number) {
    if (!r || !i) return
    const s = [...r.steps];
    [s[i - 1], s[i]] = [s[i], s[i - 1]]
    setSteps(s)
  }
  function drop(i: number) { if (r) { setSteps(r.steps.filter((_, j) => j !== i)); refocus('.more') } }
  function start(x: Routine) {
    if (!x.seen) { show('preview', x.id); return }
    closeOv('ablauf')
    void runRoutine(x)
  }
  function confirm() {
    if (!r) return
    const x = r
    closeOv('ablauf')
    void runRoutine(x)
  }
  function remove() { saveRoutines(list.filter(x => x.id !== id)); show('list', '') }
  function back() {
    if (view === 'add') { if (group) { group = ''; refocus() } else show('edit') }
    else if (view !== 'list') show('list', '')
    else closeOv('ablauf')
  }
  $effect(() => { backHandlers.ablauf = back; return () => { delete backHandlers.ablauf } })

  onMount(() => {
    if (routineUi.preview) { view = 'preview'; id = routineUi.preview; routineUi.preview = '' }
    api.audioInfo().then(a => (audio = a)).catch(() => {})
    api.appsList().then(a => (apps = a.filter(x => !x.hidden))).catch(() => {})
    api.perfInfo().then(p => (hdr = !!p.hdr?.supported)).catch(() => {})
    if (app.platform === 'linux') api.cecInfo().then(c => (tv = c.supported)).catch(() => {})
    refocus()
  })

  type Choice = { l: string; icon: string; s?: Step; group?: string }
  const onOff = (k: 'night' | 'hdr' | 'tv', icon: string): Choice[] => [true, false].map(on => ({ l: stepText({ k, on }), icon, s: { k, on } }))
  const choices = $derived.by((): Choice[] => {
    if (group === 'output') return (audio?.outputs ?? []).map(o => ({ l: raw(o[1]), icon: 'speaker', s: { k: 'output', id: o[0], name: o[1] } }))
    if (group === 'volume') return [0, 10, 20, 30, 40, 50, 60, 70, 80, 100].map(v => ({ l: stepText({ k: 'volume', v }), icon: 'volume', s: { k: 'volume', v } }))
    if (group === 'game') return app.games.filter(g => g.installed).map(g => ({ l: raw(g.title), icon: 'play', s: { k: 'game', id: g.id, name: g.title } }))
    if (group === 'app') return apps.map(a => ({ l: raw(a.name), icon: 'box', s: { k: 'app', id: a.id, name: a.name } }))
    if (group === 'media') return MEDIA.map(m => ({ l: raw(m.name), icon: 'media', s: { k: 'media', url: m.url, name: m.name } }))
    return [
      ...(audio?.outputs.length ? [{ l: tr('Sound output'), icon: 'speaker', group: 'output' }] : []),
      { l: tr('Volume'), icon: 'volume', group: 'volume' },
      ...onOff('night', 'moon'),
      ...(hdr ? onOff('hdr', 'monitor') : []),
      ...(tv ? onOff('tv', 'tv') : []),
      { l: tr('Open a game'), icon: 'library', group: 'game' },
      ...(apps.length ? [{ l: tr('Open an app'), icon: 'box', group: 'app' }] : []),
      { l: tr('Open a media page'), icon: 'media', group: 'media' },
    ]
  })
  const ICON: Record<Step['k'], string> = { output: 'speaker', volume: 'volume', night: 'moon', hdr: 'monitor', tv: 'tv', game: 'library', app: 'box', media: 'media' }
</script>

<div class="ab lg-scrim" role="dialog" aria-modal="true" aria-label="Routines">
  <div class="panel lg" data-ov>
    <header>
      <div class="ht">
        <div class="lg-title">{#if view === 'list'}Routines{:else if view === 'add'}Add a step{:else}{raw(r?.name ?? '')}{/if}</div>
        <div class="lg-sub">{#if view === 'list'}Several things with one button{:else if view === 'preview'}This is what will happen{:else}Steps run from top to bottom{/if}</div>
      </div>
      <button class="lg-pill" data-f aria-label="Back" onclick={back}><Icon name={view === 'list' ? 'x' : 'left'} size={22} /></button>
    </header>

    <div class="body scroll">
      {#if view === 'list'}
        {#each list as x, i (x.id)}
          <div class="line">
            <button class="rt lg-inset" data-f data-default={i === 0 || undefined} disabled={!x.steps.length} onclick={() => start(x)}>
              <span class="lg-orb"><Icon name="play" size={24} /></span>
              <span class="nm"><b>{raw(x.name)}</b><small>{raw(x.steps.map(stepText).join(' · '))}</small></span>
            </button>
            <button class="lg-pill" data-f onclick={() => show('edit', x.id)}><Icon name="pen" size={20} />Edit</button>
          </div>
        {:else}
          <p class="note">No routine yet. Start with "Movie night" and change it, or build your own.</p>
        {/each}
        <div class="acts">
          {#if list.length < MAX_ROUTINES}
            {#if !list.length}<button class="lg-pill pri" data-f data-default onclick={movie}><Icon name="film" size={20} />Movie night</button>{/if}
            <button class="lg-pill" data-f onclick={() => (naming = true)}><Icon name="plus" size={20} />New routine</button>
          {/if}
        </div>
      {:else if view === 'edit' && r}
        {#each r.steps as s, i (i)}
          <div class="line">
            <div class="st lg-inset"><span class="n">{i + 1}</span><Icon name={ICON[s.k]} size={24} /><span class="t">{stepText(s)}</span></div>
            <button class="lg-pill" data-f aria-label="Move up" disabled={!i} onclick={() => up(i)}><Icon name="up" size={20} /></button>
            <button class="lg-pill" data-f aria-label="Remove" onclick={() => drop(i)}><Icon name="x" size={20} /></button>
          </div>
        {/each}
        <div class="acts">
          {#if r.steps.length < MAX_STEPS}<button class="lg-pill more" data-f data-default onclick={() => show('add')}><Icon name="plus" size={20} />Add a step</button>{/if}
          <button class="lg-pill" data-f disabled={!r.steps.length} onclick={() => show('preview')}><Icon name="play" size={20} />Preview and run</button>
          <span class="sp"></span>
          <button class="lg-pill" data-f onclick={() => (naming = true)}>Rename</button>
          <button class="lg-pill" data-f onclick={remove}>Delete routine</button>
        </div>
      {:else if view === 'add'}
        <div class="choices">
          {#each choices as c, i (c.l + i)}
            <button class="ch lg-inset" data-f data-default={i === 0 || undefined} onclick={() => { if (c.s) pick(c.s); else { group = c.group!; refocus() } }}><Icon name={c.icon} size={24} /><span>{c.l}</span></button>
          {/each}
        </div>
      {:else if view === 'preview' && r}
        {#each r.steps as s, i (i)}
          <div class="st lg-inset"><span class="n">{i + 1}</span><Icon name={ICON[s.k]} size={24} /><span class="t">{stepText(s)}</span></div>
        {/each}
        <p class="note">If one step does not work, the others still run and Obsydyn says which one it was.</p>
        {#if r.steps.some(s => s.k === 'night')}<p class="note">Night mode takes effect inside its hours.</p>{/if}
        <div class="acts">
          <button class="lg-pill pri" data-f data-default onclick={confirm}><Icon name="play" size={20} />Run now</button>
          <button class="lg-pill" data-f onclick={() => show('list', '')}>Cancel</button>
        </div>
      {/if}
    </div>
  </div>
</div>
{#if naming}
  <AskText title={tr('Name of the routine')} value={view === 'edit' ? r?.name ?? '' : ''} placeholder={tr('For example Movie night')}
    onsave={v => { v = v.slice(0, 40); if (!v) return; if (view === 'edit') change(x => ({ ...x, name: v })); else add(v, []) }}
    onclose={() => { naming = false; refocus() }} />
{/if}

<style>
  .ab { z-index: 60; }
  .panel { width: 1200px; height: 880px; padding: 36px 40px; display: flex; flex-direction: column; gap: 24px; }
  header { display: flex; align-items: center; gap: 14px; }
  .ht { flex: 1; min-width: 0; }
  .body { flex: 1; min-height: 0; display: flex; flex-direction: column; gap: 14px; padding: 8px 34px; margin: 0 -18px; }
  .body > * { flex: none; }
  .line { display: flex; align-items: center; gap: 12px; }
  .rt { flex: 1; min-width: 0; display: flex; align-items: center; gap: 20px; min-height: 92px; padding: 14px 24px; border-radius: 28px; text-align: left; color: var(--ink); }
  .rt .lg-orb { --s: 56px; display: grid; place-items: center; }
  .nm { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 4px; }
  .nm b { font-size: 1.3125rem; font-weight: 700; }
  .nm small { font-size: 1rem; opacity: 0.7; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .line > .st { flex: 1; }
  .st { display: flex; align-items: center; gap: 18px; min-height: 68px; padding: 0 26px; border-radius: 24px; font-size: 1.1875rem; }
  .n { width: 24px; color: var(--dim); font-variant-numeric: tabular-nums; }
  .t { flex: 1; min-width: 0; }
  .acts { display: flex; flex-wrap: wrap; gap: 12px; margin-top: 8px; }
  .sp { flex: 1; }
  .note { color: var(--dim); font-size: 1.0625rem; line-height: 1.45; }
  .choices { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
  .ch { display: flex; align-items: center; gap: 16px; min-height: 68px; padding: 0 24px; border-radius: 24px; font-size: 1.125rem; text-align: left; color: var(--ink); }
  .ch span { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
</style>
