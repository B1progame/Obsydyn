<script lang="ts">
  // Check this PC: every game source and launcher app, whether it is installed, and whether its games can start.
  import Icon from './Icon.svelte'
  import ProgressBar from './ProgressBar.svelte'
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

<div class="an" data-ov>
  <div class="panel glass">
    <header>
      <span class="badge"><Icon name="desktop" size={30} /></span>
      <div class="ttl">
        <div class="h2">Check this PC</div>
        <div class="sub">Your stores and launchers, and whether every game can start.</div>
      </div>
      {#if checks && !busy}
        <div class="chips">
          <span class="chip ok"><b>{count('ok')}</b>ready</span>
          {#if count('warn')}<span class="chip warn"><b>{count('warn')}</b>need a look</span>{/if}
          <span class="chip off"><b>{count('off')}</b>not installed</span>
          <span class="chip"><b>{games}</b>games</span>
        </div>
      {/if}
    </header>

    {#if busy || !checks}
      <div class="wait">
        <ProgressBar value={pct} label={phase === 'scan' ? (p?.label ? 'Looking for games: ' + p.label : 'Looking for games') : p?.label ? 'Checking ' + p.label : 'Checking your PC'} detail={p ? `${Math.min(p.done + 1, p.total)} of ${p.total}` : ''} />
        <div class="ghosts">{#each Array(6) as _, i}<div class="ghost" style:animation-delay="{i * 0.12}s"><i></i><span><u></u><u class="s"></u></span></div>{/each}</div>
      </div>
    {:else}
      <div class="list scroll">
        {#each GROUPS as grp}
          {@const rows = checks.filter(c => c.group === grp)}
          {#if rows.length}
            <section>
              <div class="cap">{grp}</div>
              <div class="rows">
                {#each rows as c (c.id)}
                  {@const label = actLabel(c)}
                  <div class="row" class:dim={c.status === 'off'}>
                    <span class="mark {c.status}"><Icon name={MARK[c.status]} size={18} /></span>
                    <span class="txt">
                      <span class="nm">{c.name}{#if c.games > 1}<em>{c.games}</em>{/if}</span>
                      <span class="dt">{c.detail}</span>
                      {#if c.how && c.status !== 'off'}<span class="how">{c.how}</span>{/if}
                    </span>
                    {#if label}<button class="btn sm" data-f onclick={() => act(c)}>{#if c.install && c.status === 'off'}<Icon name="external" size={18} />{/if}{label}</button>{/if}
                  </div>
                {/each}
              </div>
            </section>
          {/if}
        {/each}
      </div>
    {/if}

    <footer>
      <button class="btn" data-f data-default onclick={scanAgain} disabled={busy}><Icon name="refresh" size={22} />Scan and check again</button>
      <button class="btn" data-f onclick={() => closeOv('analyze')}>Close</button>
    </footer>
  </div>
</div>

<style>
  .an { position: absolute; inset: 0; z-index: 66; background: rgba(4, 5, 9, 0.72); backdrop-filter: blur(24px); display: grid; place-items: center; animation: in 0.35s var(--ease); }
  @keyframes in { from { opacity: 0; } }
  .panel { width: 1260px; height: 900px; border-radius: 44px; padding: 40px 44px 34px; display: flex; flex-direction: column; gap: 26px; }
  header { display: flex; align-items: center; gap: 22px; }
  .badge { width: 64px; height: 64px; flex: none; border-radius: 20px; display: grid; place-items: center; background: linear-gradient(140deg, rgba(139, 123, 255, 0.35), rgba(79, 182, 255, 0.2)); border: 1px solid rgba(255, 255, 255, 0.16); }
  .ttl { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 6px; }
  .h2 { font-size: 2.25rem; }
  .sub { color: var(--dim); font-size: 1.0625rem; }
  .chips { display: flex; gap: 10px; flex: none; }
  .chip { display: flex; align-items: baseline; gap: 8px; padding: 10px 16px; border-radius: 18px; background: rgba(255, 255, 255, 0.06); border: 1px solid var(--line); color: var(--dim); font-size: 0.95rem; }
  .chip b { color: var(--ink); font-size: 1.25rem; font-variant-numeric: tabular-nums; }
  .chip.ok b { color: #6ee7b7; } .chip.warn b { color: #fbbf24; } .chip.off b { color: var(--faint); }
  .wait { flex: 1; display: flex; flex-direction: column; gap: 28px; padding-top: 6px; }
  .ghosts { display: flex; flex-direction: column; gap: 10px; }
  .ghost { display: flex; align-items: center; gap: 18px; padding: 16px 20px; border-radius: 22px; background: rgba(255, 255, 255, 0.04); animation: pulse 1.6s ease-in-out infinite; }
  .ghost i { width: 38px; height: 38px; border-radius: 50%; background: rgba(255, 255, 255, 0.08); flex: none; }
  .ghost span { display: flex; flex-direction: column; gap: 8px; flex: 1; }
  .ghost u { display: block; height: 14px; width: 34%; border-radius: 7px; background: rgba(255, 255, 255, 0.09); }
  .ghost u.s { width: 62%; height: 11px; background: rgba(255, 255, 255, 0.05); }
  @keyframes pulse { 50% { opacity: 0.45; } }
  .list { flex: 1; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; gap: 22px; padding: 4px 8px 4px 0; margin-right: -8px; }
  section { display: flex; flex-direction: column; gap: 10px; }
  .cap { font-size: 0.85rem; font-weight: 700; letter-spacing: 0.14em; text-transform: uppercase; color: var(--faint); margin-left: 4px; }
  .rows { display: flex; flex-direction: column; border-radius: 26px; overflow: hidden; background: rgba(255, 255, 255, 0.035); border: 1px solid rgba(255, 255, 255, 0.07); }
  .row { display: flex; align-items: center; gap: 18px; padding: 16px 20px; }
  .row + .row { border-top: 1px solid rgba(255, 255, 255, 0.06); }
  .row.dim .nm { color: var(--dim); }
  .mark { width: 38px; height: 38px; flex: none; border-radius: 50%; display: grid; place-items: center; }
  .mark.ok { background: rgba(110, 231, 183, 0.16); color: #6ee7b7; }
  .mark.warn { background: rgba(251, 191, 36, 0.18); color: #fbbf24; }
  .mark.off { background: rgba(255, 255, 255, 0.07); color: var(--faint); }
  .mark.info { background: rgba(147, 168, 255, 0.16); color: #a5b4fc; }
  .txt { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 3px; }
  .nm { font-size: 1.15rem; font-weight: 650; display: flex; align-items: center; gap: 10px; }
  .nm em { font-style: normal; font-size: 0.8rem; font-weight: 700; padding: 2px 9px; border-radius: 10px; background: rgba(255, 255, 255, 0.1); color: var(--dim); }
  .dt { font-size: 0.95rem; color: var(--dim); overflow-wrap: anywhere; display: -webkit-box; -webkit-line-clamp: 2; line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
  .how { font-size: 0.82rem; color: var(--faint); }
  footer { display: flex; gap: 12px; justify-content: flex-end; padding-top: 4px; border-top: 1px solid rgba(255, 255, 255, 0.07); padding-top: 22px; }
  footer .btn:disabled { opacity: 0.5; }
  /* rows keep their height: a clipped row may otherwise be squeezed when the list is long */
  .list > :global(*) { flex-shrink: 0; }
</style>
