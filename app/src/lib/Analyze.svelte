<script lang="ts">
  // Check this PC: every game source and launcher app, whether it is installed, and whether its games can start.
  import Icon from './Icon.svelte'
  import ProgressBar from './ProgressBar.svelte'
  import CountUp from './CountUp.svelte'
  import { api, type Check } from './api'
  import { app, closeOv, openOv, gs, rescan, toast } from './state.svelte'
  import { backHandlers, focusFirst } from './nav'

  let checks = $state<Check[] | null>(null)
  let busy = $state(false)
  let phase = $state<'scan' | 'check'>('check')
  const GROUPS = ['System', 'Games', 'Apps', 'Emulation', 'Obsydyn']
  const MARK: Record<Check['status'], string> = { ok: 'check', warn: 'bolt', off: 'x', info: 'dots' }

  // what only the interface knows: controllers and the artwork key
  function local(): Check[] {
    const pads = typeof navigator !== 'undefined' && navigator.getGamepads ? [...navigator.getGamepads()].filter(Boolean) : []
    const key = gs('sgdb_key', '')
    return [
      { id: 'pad', group: 'Obsydyn', name: 'Controller', status: pads.length ? 'ok' : 'info', detail: pads.length ? pads.map(p => p!.id.replace(/\s*\(.*\)$/, '')).join(', ') : 'None seen yet. Press a button on it, then check again. Mouse and keyboard work too.', how: '', games: 0, install: null },
      { id: 'art', group: 'Obsydyn', name: 'Game artwork', status: key ? 'ok' : 'info', detail: key ? 'SteamGridDB key set: covers for every game' : 'Steam games have covers. A free SteamGridDB key adds them for Epic, GOG, ports and apps.', how: '', games: 0, install: null },
    ]
  }

  async function run() {
    busy = true; phase = 'check'; app.progress = null
    try { checks = [...(await api.analyze()), ...local()] } catch (e) { toast('Could not check this PC: ' + e) }
    busy = false
    setTimeout(() => focusFirst('[data-default]'), 60)
  }
  async function scanAgain() {
    if (busy) return
    busy = true; phase = 'scan'; checks = null; app.progress = null
    const n = await rescan()
    toast(n ? `Found ${n} games` : 'No games found')
    await run()
  }
  function act(c: Check) {
    if (c.install) { api.openUrl(c.install).then(() => toast('Opening the download page'), () => toast('Could not open the page')); return }
    if (c.id === 'art') { closeOv('analyze'); app.settingsCat = 'library'; openOv('settings') }
    else if (c.id === 'pad') openOv('padtest')
    else if (c.id === 'recomp') { closeOv('analyze'); openOv('scan') }
  }
  const actLabel = (c: Check) => c.install && c.status === 'off' ? 'Get it' : c.id === 'art' && c.status !== 'ok' ? 'Add key' : c.id === 'pad' ? 'Test' : c.id === 'recomp' && c.status !== 'ok' ? 'Add folder' : ''
  const count = (s: Check['status']) => checks?.filter(c => c.status === s).length ?? 0
  const games = $derived(checks?.filter(c => c.group === 'Games').reduce((n, c) => n + c.games, 0) ?? 0)
  // how far: the app reports each source as it looks at it
  const p = $derived(app.progress && app.progress.task === (phase === 'scan' ? 'scan' : 'analyze') ? app.progress : null)
  const pct = $derived(p && p.total ? Math.min(1, p.done / p.total) : null)

  $effect(() => { run() })
  $effect(() => { backHandlers.analyze = () => closeOv('analyze'); return () => { delete backHandlers.analyze } })
</script>

<div class="an lg-scrim">
  <div class="panel lg" data-ov>
    <header class="lg-rise">
      <span class="lg-orb"><Icon name="desktop" size={30} sw={1.5} /></span>
      <div class="ttl">
        <div class="lg-title">Check this PC</div>
        <div class="lg-sub">Your stores and launchers, and whether every game can start.</div>
      </div>
      {#if checks && !busy}
        <div class="stats">
          <span class="stat ok"><b><CountUp value={count('ok')} ms={700} /></b>ready</span>
          {#if count('warn')}<span class="stat warn"><b><CountUp value={count('warn')} ms={700} /></b>need a look</span>{/if}
          <span class="stat off"><b><CountUp value={count('off')} ms={700} /></b>not installed</span>
          <span class="stat"><b><CountUp value={games} ms={900} /></b>games</span>
        </div>
      {/if}
    </header>

    {#if busy || !checks}
      <div class="wait">
        <ProgressBar value={pct} label={phase === 'scan' ? (p?.label ? 'Looking for games: ' + p.label : 'Looking for games') : p?.label ? 'Checking ' + p.label : 'Checking your PC'} detail={p ? `${Math.min(p.done + 1, p.total)} of ${p.total}` : ''} />
        <div class="ghosts">{#each Array(6) as _, i}<div class="ghost lg-inset" style:animation-delay="{i * 0.12}s"><i></i><span><u></u><u class="s"></u></span></div>{/each}</div>
      </div>
    {:else}
      <div class="list scroll">
        {#each GROUPS as grp, gi}
          {@const rows = checks.filter(c => c.group === grp)}
          {#if rows.length}
            <section class="lg-rise" style:--i={gi + 1}>
              <div class="lg-cap">{grp}</div>
              <div class="rows lg-inset">
                {#each rows as c (c.id)}
                  {@const label = actLabel(c)}
                  <div class="row" class:dim={c.status === 'off'}>
                    <span class="mark lg-orb {c.status}"><Icon name={MARK[c.status]} size={18} sw={1.9} /></span>
                    <span class="txt">
                      <span class="nm">{c.name}{#if c.games > 1}<em>{c.games}</em>{/if}</span>
                      <span class="dt">{c.detail}</span>
                      {#if c.how && c.status !== 'off'}<span class="how">{c.how}</span>{/if}
                    </span>
                    {#if label}<button class="lg-pill sm" data-f onclick={() => act(c)}>{#if c.install && c.status === 'off'}<Icon name="external" size={18} />{/if}{label}</button>{/if}
                  </div>
                {/each}
              </div>
            </section>
          {/if}
        {/each}
      </div>
    {/if}

    <footer>
      <button class="lg-pill pri sm" data-f data-default onclick={scanAgain} disabled={busy}><Icon name="refresh" size={22} />Scan and check again</button>
      <button class="lg-pill sm quiet" data-f onclick={() => closeOv('analyze')}>Close</button>
    </footer>
  </div>
</div>

<style>
  .an { z-index: 66; animation: in 0.35s var(--ease); }
  @keyframes in { from { opacity: 0; } }
  .panel { width: 1260px; height: 920px; padding: 40px 48px 32px; display: flex; flex-direction: column; gap: 26px; }
  header { display: flex; align-items: center; gap: 22px; }
  header .lg-orb { --s: 64px; }
  .ttl { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 6px; }
  .stats { display: flex; gap: 26px; flex: none; }
  .stat { display: flex; flex-direction: column; gap: 2px; font-size: 0.9375rem; color: var(--dim); }
  .stat b { color: var(--ink); font-size: 2rem; font-weight: 680; line-height: 1.1; }
  .stat.ok b { color: var(--lg-ok); } .stat.warn b { color: var(--lg-warn); } .stat.off b { color: var(--dim); }
  .wait { flex: 1; display: flex; flex-direction: column; gap: 28px; padding-top: 6px; }
  .ghosts { display: flex; flex-direction: column; gap: 10px; }
  .ghost { display: flex; align-items: center; gap: 18px; padding: 16px 20px; border-radius: 24px; animation: pulse 1.6s ease-in-out infinite; }
  .ghost i { width: 40px; height: 40px; border-radius: 50%; background: rgba(255, 255, 255, 0.1); flex: none; }
  .ghost span { display: flex; flex-direction: column; gap: 8px; flex: 1; }
  .ghost u { display: block; height: 14px; width: 34%; border-radius: 7px; background: rgba(255, 255, 255, 0.11); }
  .ghost u.s { width: 62%; height: 11px; background: rgba(255, 255, 255, 0.06); }
  @keyframes pulse { 50% { opacity: 0.5; } }
  .list { flex: 1; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; gap: 24px; padding: 4px 8px 4px 0; margin-right: -8px; }
  section { display: flex; flex-direction: column; gap: 10px; }
  .lg-cap { margin-left: 6px; }
  .rows { display: flex; flex-direction: column; overflow: hidden; border-radius: 28px; }
  .row { display: flex; align-items: center; gap: 18px; padding: 16px 22px; }
  .row + .row { border-top: 1px solid rgba(255, 255, 255, 0.07); }
  .row.dim .nm { color: var(--dim); }
  .mark { --s: 40px; }
  .mark.ok { color: var(--lg-ok); background: radial-gradient(120% 120% at 30% 15%, rgba(110, 231, 183, 0.34), rgba(110, 231, 183, 0.08)); }
  .mark.warn { color: var(--lg-warn); background: radial-gradient(120% 120% at 30% 15%, rgba(251, 191, 36, 0.36), rgba(251, 191, 36, 0.08)); }
  .mark.off { color: var(--dim); }
  .mark.info { color: #b4c1ff; background: radial-gradient(120% 120% at 30% 15%, rgba(147, 168, 255, 0.34), rgba(147, 168, 255, 0.08)); }
  .txt { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 3px; }
  .nm { font-size: 1.1875rem; font-weight: 650; display: flex; align-items: center; gap: 10px; }
  .nm em { font-style: normal; font-size: 0.8125rem; font-weight: 700; padding: 2px 10px; border-radius: 10px; background: rgba(255, 255, 255, 0.12); color: var(--dim); }
  .dt { font-size: 0.97rem; color: var(--dim); overflow-wrap: anywhere; display: -webkit-box; -webkit-line-clamp: 2; line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
  .how { font-size: 0.85rem; color: var(--faint); }
  footer { display: flex; gap: 12px; justify-content: space-between; align-items: center; padding-top: 22px; border-top: 1px solid rgba(255, 255, 255, 0.1); }
  /* rows keep their height: a clipped row may otherwise be squeezed when the list is long */
  .list > :global(*) { flex-shrink: 0; }
</style>
