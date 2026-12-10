<script lang="ts">
  // Check this PC: every game source and launcher app, whether it is installed, and whether its games can start.
  import Icon from './Icon.svelte'
  import { api, type Check } from './api'
  import { app, closeOv, openOv, gs, rescan, toast } from './state.svelte'
  import { backHandlers } from './nav'

  let checks = $state<Check[] | null>(null)
  let busy = $state(false)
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
    busy = true
    try { checks = [...(await api.analyze()), ...local()] } catch (e) { toast('Could not check this PC: ' + e) }
    busy = false
  }
  async function scanAgain() { busy = true; const n = await rescan(); toast(n ? `Found ${n} games` : 'No games found'); await run() }
  function act(c: Check) {
    if (c.install) { api.openUrl(c.install).then(() => toast('Opening the download page'), () => toast('Could not open the page')); return }
    if (c.id === 'art') { closeOv('analyze'); app.settingsCat = 'library'; openOv('settings') }
    else if (c.id === 'pad') openOv('padtest')
    else if (c.id === 'recomp') { closeOv('analyze'); openOv('scan') }
  }
  const actLabel = (c: Check) => c.install && c.status === 'off' ? 'Get it' : c.id === 'art' && c.status !== 'ok' ? 'Add key' : c.id === 'pad' ? 'Test' : c.id === 'recomp' && c.status !== 'ok' ? 'Add folder' : ''
  const count = (s: Check['status']) => checks?.filter(c => c.status === s).length ?? 0

  $effect(() => { run() })
  $effect(() => { backHandlers.analyze = () => closeOv('analyze'); return () => { delete backHandlers.analyze } })
</script>

<div class="an" data-ov>
  <div class="panel glass">
    <div class="head">
      <div class="h2">Check this PC</div>
      <div class="sum">
        {#if !checks}Looking at your launchers and games…{:else}
          <span class="s ok">{count('ok')} ready</span>
          {#if count('warn')}<span class="s warn">{count('warn')} need a look</span>{/if}
          <span class="s off">{count('off')} not installed</span>
        {/if}
      </div>
    </div>
    <div class="list scroll">
      {#if checks}
        {#each GROUPS as grp}
          {@const rows = checks.filter(c => c.group === grp)}
          {#if rows.length}
            <div class="cap">{grp}</div>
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
          {/if}
        {/each}
      {/if}
    </div>
    <div class="acts">
      <button class="btn primary" data-f data-default onclick={scanAgain}><Icon name="refresh" size={24} />{busy ? 'Checking…' : 'Scan and check again'}</button>
      <button class="btn" data-f onclick={() => closeOv('analyze')}>Close</button>
    </div>
  </div>
</div>

<style>
  .an { position: absolute; inset: 0; z-index: 66; background: rgba(4, 5, 9, 0.7); backdrop-filter: blur(24px); display: grid; place-items: center; animation: in 0.35s var(--ease); }
  @keyframes in { from { opacity: 0; } }
  .panel { width: 1180px; max-height: 920px; border-radius: 44px; padding: 40px 44px; display: flex; flex-direction: column; gap: 18px; }
  .head { display: flex; align-items: baseline; justify-content: space-between; gap: 20px; }
  .sum { display: flex; gap: 18px; font-size: 1.05rem; color: var(--dim); }
  .s::before { content: ''; display: inline-block; width: 10px; height: 10px; border-radius: 50%; margin-right: 8px; background: currentColor; }
  .s.ok { color: #6ee7b7; } .s.warn { color: #fbbf24; } .s.off { color: var(--faint); }
  .list { display: flex; flex-direction: column; gap: 8px; overflow-y: auto; min-height: 0; padding-right: 8px; }
  .cap { font-size: 0.85rem; font-weight: 700; letter-spacing: 0.14em; text-transform: uppercase; color: var(--faint); margin: 12px 0 2px 4px; }
  .row { display: flex; align-items: center; gap: 18px; padding: 14px 18px; border-radius: 22px; background: rgba(255, 255, 255, 0.05); }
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
  .acts { display: flex; gap: 14px; }
</style>
