<script lang="ts">
  // The Downloads page: every game that installs, and every app that updates, in one queue.
  // Steam installs through Steam itself (followed here); Epic, GOG and Amazon through the
  // open-source tools Heroic uses. Where games go, and when downloads wait, are set at the bottom.
  import Icon from './Icon.svelte'
  import Row from './Row.svelte'
  import ProgressBar from './ProgressBar.svelte'
  import { api } from './api'
  import { app, closeOv, gs, gbool, setG, toast, playGame } from './state.svelte'
  import { focusFirst, backHandlers } from './nav'
  import { pairs } from './Opt'
  import { dl, rows, detail, size, speedText, totalSpeed, loadTools, install, pause, resume, cancel, top, clearDone, chosenDir, setDir, pushCfg, STORE_NAME } from './dl.svelte'
  import { onMount } from 'svelte'
  import { tf, tr } from './lang.svelte'

  const list = $derived(rows())
  const live = $derived(list.filter(r => r.state === 'active' || r.state === 'queued' || r.state === 'paused'))
  const past = $derived(list.filter(r => !live.includes(r)))
  const heroic = $derived(app.games.find(g => g.id === 'app:heroic'))
  const free = $derived(dl.drives.find(d => d.games_dir === chosenDir()))
  const other = $derived(dl.owned.filter(o => !o.installed && !dl.jobs.some(j => j.id === o.store + ':' + o.id && (j.state === 'active' || j.state === 'queued' || j.state === 'paused'))))
  const missing = $derived(dl.tools && !dl.tools.epic.ready && !dl.tools.gog.ready && !dl.tools.amazon.ready)
  const toolRows = $derived(dl.tools ? [{ id: 'epic', name: 'Epic Games', t: dl.tools.epic }, { id: 'gog', name: 'GOG', t: dl.tools.gog }, { id: 'amazon', name: 'Amazon Games', t: dl.tools.amazon }] : [])
  let all = $state(false)

  onMount(() => { loadTools().catch(() => {}); setTimeout(() => focusFirst('[data-default]'), 80) })
  $effect(() => { backHandlers.downloads = () => closeOv('downloads'); return () => { delete backHandlers.downloads } })
  const gb = (b: number) => (b / 1e9 >= 100 ? Math.round(b / 1e9) : (b / 1e9).toFixed(1)) + ' GB'
  const set = (k: string, v: string | boolean | number) => setG(k, String(v)).then(pushCfg)
  const launchers = () => (heroic ? (closeOv('downloads'), playGame(heroic)) : api.openUrl('https://heroicgameslauncher.com/').catch(e => toast(String(e))))
</script>

<div class="dp" data-ov>
  <div class="in">
    <div class="head">
      <button class="lg-pill round" data-f data-default onclick={() => closeOv('downloads')} aria-label="Back"><Icon name="left" size={28} /></button>
      <div class="tt"><div class="lg-cap">Install queue</div><h1>Downloads</h1></div>
      <div class="sum">{#if totalSpeed() > 0}<b>{speedText(totalSpeed())}</b><small>{live.filter(r => r.state === 'active').length} running</small>{:else}<small>{live.length ? live.length + ' waiting' : 'Nothing downloading'}</small>{/if}</div>
    </div>

    <div class="cols">
      <div class="main scroll">
        {#each live as r (r.id)}
          <div class="card lg-inset" class:run={r.state === 'active'}>
            <div class="top">
              <span class="st {r.store}">{STORE_NAME[r.store] ?? r.store}</span>
              <b class="nm">{r.title}</b>
              <div class="btns">
                {#if r.kind === 'game' && !r.external}
                  {#if r.state === 'paused'}<button class="lg-pill sm" data-f onclick={() => resume(r.id)}><Icon name="play" size={20} />Resume</button>
                  {:else}<button class="lg-pill sm" data-f onclick={() => pause(r.id)}><Icon name="pause" size={20} />Pause</button>{/if}
                  {#if r.state === 'queued' && live.filter(x => x.state === 'queued' && !x.external).length > 1}<button class="lg-pill sm" data-f onclick={() => top(r.id)}><Icon name="up" size={20} />First</button>{/if}
                  <button class="lg-pill sm" data-f onclick={() => cancel(r.id)}><Icon name="x" size={20} />Cancel</button>
                {:else if r.external}
                  <button class="lg-pill sm" data-f onclick={() => api.dlSteamPage().catch(e => toast(String(e)))}>Manage in Steam</button>
                {/if}
              </div>
            </div>
            <ProgressBar value={r.state === 'queued' ? 0 : r.pct} />
            <div class="meta"><span>{detail(r)}</span>{#if r.dir && r.state === 'active'}<span class="where">{r.dir}</span>{/if}</div>
          </div>
        {:else}
          <div class="empty"><Icon name="download" size={46} /><b>Nothing is downloading</b><span>Install a game from its page, from the Store, or from the list on the right. Updates for Obsydyn and your apps show up here too.</span></div>
        {/each}

        {#if past.length}
          <div class="sub">Finished<button class="link" data-f onclick={clearDone}>Clear list</button></div>
          {#each past as r (r.id)}
            <div class="done lg-inset quiet" class:bad={r.state === 'failed'}>
              <Icon name={r.state === 'done' ? 'check' : 'x'} size={22} sw={2.4} /><span class="nm2">{r.title}</span><small>{detail(r)}</small>
              {#if r.state !== 'done' && r.job}<button class="lg-pill sm" data-f onclick={() => resume(r.id)}>Try again</button>{/if}
            </div>
          {/each}
        {/if}
      </div>

      <div class="side scroll">
        <div class="sub">Where games go</div>
        {#each dl.drives as d (d.path)}
          {@const on = d.games_dir === chosenDir()}
          <button class="drv lg-inset" class:on data-f onclick={() => setDir(d.games_dir)}>
            <span class="dn">{tr(d.name)}</span>
            <span class="bar"><i style:width="{Math.round((1 - d.free / Math.max(1, d.total)) * 100)}%"></i></span>
            <small>{gb(d.free)} free of {gb(d.total)}</small>
          </button>
        {:else}<div class="muted">The drives show up in the Obsydyn app.</div>{/each}
        <div class="note">Steam asks where to install in its own window, with its own libraries{#if dl.steamLibs.length}: {dl.steamLibs.map(l => tf('{0} free in {1}', gb(l.free), l.path.replace(/steamapps$/i, '').replace(/[\\/]$/, ''))).join('; ')}{/if}.</div>

        <div class="sub">Epic, GOG and Amazon</div>
        {#if dl.tools}
          {#each toolRows as { id, name, t } (id)}
            <div class="tool lg-inset quiet"><span>{name}</span><small class:ok={t.ready}>{t.ready ? 'Ready' : !t.bin ? 'Tool not found' : 'Not signed in'}</small></div>
          {/each}
          {#if missing}
            <div class="note">To install these here, Obsydyn uses the free tools Heroic uses, and the sign-in you already made in Heroic. Obsydyn never sees your password. Without them, use the store's own launcher.</div>
            <button class="lg-pill sm" data-f onclick={launchers}>{heroic ? 'Open Heroic to sign in' : 'Get Heroic'}</button>
            <button class="lg-pill sm" data-f onclick={() => api.openUrl('https://store.epicgames.com/download').catch(e => toast(String(e)))}>Epic Games Launcher</button>
          {/if}
        {/if}

        {#if other.length}
          <div class="sub">You own, not installed</div>
          {#each (all ? other : other.slice(0, 6)) as o (o.store + o.id)}
            <div class="own lg-inset quiet"><span class="st {o.store}">{STORE_NAME[o.store]}</span><span class="nm2">{o.title}</span><button class="lg-pill sm" data-f onclick={() => install({ store: o.store, app: o.id, title: o.title })}><Icon name="download" size={20} />Install</button></div>
          {/each}
          {#if other.length > 6 && !all}<button class="link" data-f onclick={() => (all = true)}>Show all {other.length}</button>{/if}
        {/if}

        <div class="sub">Settings</div>
        <Row label="Pause while I play" desc="Downloads Obsydyn runs wait while a game is open. Steam has its own switch: Steam, Settings, Downloads." kind="toggle" on={gbool('dl_pause_play', true)} onchange={v => set('dl_pause_play', !!v)} />
        <Row label="Keep the PC awake while downloading" desc="Stops the PC from going to sleep by itself while a download runs. A PC that is really asleep cannot download: if you put it to sleep yourself, downloads continue when it wakes." kind="toggle" on={gbool('dl_keep_awake', true)} onchange={v => set('dl_keep_awake', !!v)} />
        <Row label="Pause on a metered connection" desc="When Windows or the system marks the connection as metered, such as a phone hotspot" kind="toggle" on={gbool('dl_pause_metered', false)} onchange={v => set('dl_pause_metered', !!v)} />
        <Row label="Gentle downloads" desc="Fewer connections, slower, leaves room for everything else on your network" kind="toggle" on={gbool('dl_gentle', false)} onchange={v => set('dl_gentle', !!v)} />
        <Row label="At the same time" desc="How many Epic, GOG or Amazon games download together" kind="cycle" value={gs('dl_parallel', '1')} options={pairs([['1', 'One'], ['2', 'Two'], ['3', 'Three']])} onchange={v => set('dl_parallel', String(v))} />
        <Row label="Include DLC I own" desc="Installs the extra content that comes with the game" kind="toggle" on={gbool('dl_dlc', false)} onchange={v => set('dl_dlc', !!v)} />
      </div>
    </div>
  </div>
</div>

<style>
  .dp { position: absolute; inset: 0; z-index: 64; background: var(--lg-sheet-bg); backdrop-filter: var(--lg-sheet-blur); padding: 120px 96px 48px; animation: in 0.35s var(--ease); }
  @keyframes in { from { opacity: 0; } }
  .in { height: 100%; display: flex; flex-direction: column; gap: 28px; min-height: 0; }
  .head { display: flex; align-items: center; gap: 24px; }
  .tt { flex: 1; }
  h1 { font-size: 2.75rem; font-weight: 780; letter-spacing: -0.03em; line-height: 1.05; margin: 4px 0 0; }
  .sum { text-align: right; display: flex; flex-direction: column; gap: 2px; font-variant-numeric: tabular-nums; }
  .sum b { font-size: 1.75rem; font-weight: 700; }
  .sum small { color: var(--dim); font-size: 1rem; }
  .round { width: 68px; padding: 0; }
  .cols { flex: 1; min-height: 0; display: grid; grid-template-columns: minmax(0, 1fr) minmax(340px, 560px); gap: 40px; }
  .main, .side { overflow-y: auto; display: flex; flex-direction: column; gap: 14px; padding: 26px 38px; margin: -26px -38px; min-height: 0; }
  .main > :global(*), .side > :global(*) { flex: none; }
  .card { border-radius: 30px; padding: 22px 26px 20px; display: flex; flex-direction: column; gap: 16px; }
  .card.run { box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.34), inset 0 -1px 0 rgba(0, 0, 0, 0.22), 0 0 34px -10px color-mix(in srgb, var(--ac) 50%, transparent); }
  .top { display: flex; align-items: center; gap: 16px; }
  .nm { flex: 1; font-size: 1.4375rem; font-weight: 680; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .btns { display: flex; gap: 8px; }
  .st { flex: none; font-size: 0.8125rem; font-weight: 750; letter-spacing: 0.1em; text-transform: uppercase; padding: 5px 11px; border-radius: 12px; background: rgba(255, 255, 255, 0.08); color: var(--dim); }
  .meta { display: flex; justify-content: space-between; gap: 20px; color: var(--dim); font-size: 1.0625rem; font-variant-numeric: tabular-nums; }
  .where { color: var(--dim); font-size: 0.9375rem; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .empty { margin: 60px auto; max-width: 560px; text-align: center; display: flex; flex-direction: column; align-items: center; gap: 14px; color: var(--dim); }
  .empty b { font-size: 1.5rem; color: var(--ink); font-weight: 680; }
  .empty span { font-size: 1.125rem; line-height: 1.5; }
  .sub { margin-top: 14px; display: flex; justify-content: space-between; align-items: center; font-size: 0.875rem; font-weight: 750; letter-spacing: 0.16em; text-transform: uppercase; color: var(--dim); }
  .side .sub:first-child { margin-top: 0; }
  .link { font-size: 0.9375rem; font-weight: 650; color: var(--dim); text-transform: none; letter-spacing: 0; padding: 6px 12px; border-radius: 12px; align-self: flex-start; }
  .done { display: flex; align-items: center; gap: 14px; padding: 12px 22px; border-radius: 26px; color: var(--dim); }
  .done.bad { color: #ff9b9b; }
  .nm2 { flex: 1; font-weight: 620; font-size: 1.125rem; color: var(--ink); min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .done small { color: var(--dim); font-size: 0.9375rem; max-width: 280px; text-align: right; flex: none; overflow-wrap: anywhere; }
  .drv { border-radius: 28px; padding: 14px 20px; display: flex; flex-direction: column; gap: 8px; }
  .drv.on:not(:focus) { background: linear-gradient(180deg, color-mix(in srgb, var(--ac) 30%, rgba(255, 255, 255, 0.12)), rgba(255, 255, 255, 0.05)); }
  .dn { font-weight: 650; font-size: 1.125rem; overflow-wrap: anywhere; }
  .drv small { color: var(--lg-sub); font-size: 0.9375rem; }
  .bar { height: 6px; border-radius: 3px; background: rgba(255, 255, 255, 0.1); overflow: hidden; }
  .bar i { display: block; height: 100%; background: rgba(255, 255, 255, 0.5); }
  .note { color: var(--dim); font-size: 0.9375rem; line-height: 1.5; }
  .muted { color: var(--dim); }
  .tool { display: flex; justify-content: space-between; padding: 12px 22px; border-radius: 26px; font-weight: 620; }
  .tool small { color: var(--dim); font-size: 0.9375rem; align-self: center; }
  .tool small.ok { color: #8fe3a8; }
  .own { display: flex; align-items: center; gap: 12px; padding: 8px 8px 8px 20px; border-radius: 30px; }
</style>
