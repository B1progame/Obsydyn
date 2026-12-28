<script lang="ts">
  // Add a game with a controller: choose a folder (or a program), the pattern finder looks for the program
  // that starts the game, then the result is shown with Play. It reuses the Add a game and PathPick pieces.
  import PathPick from './PathPick.svelte'
  import Icon from './Icon.svelte'
  import Row from './Row.svelte'
  import ProgressBar from './ProgressBar.svelte'
  import AskText from './AskText.svelte'
  import { tr, tf } from './lang.svelte'
  import { api, type Candidate, type Suggestion } from './api'
  import { app, byId, closeOv, rescan, toast, playGame } from './state.svelte'
  import { backHandlers, focusFirst } from './nav'
  import { offerProton, isWindowsProgram } from './protonui.svelte'
  import type { InstallerInfo } from './api'

  let step = $state<'pick' | 'find' | 'result'>('pick')
  let from = $state('')
  let found = $state<Candidate[]>([])
  let chosen = $state(0)
  let title = $state('')
  let sugg = $state<Suggestion[] | null>(null)
  let busy = $state(false)
  let rename = $state(false)
  let failed = $state('')
  // Linux: a Windows installer in the chosen place (Proton setup)
  let probe = $state<InstallerInfo | null>(null)
  const proton = (installer: InstallerInfo | null) => offerProton(installer?.title || title, installer?.path ?? best?.exe ?? '', installer, () => closeOv('addgame'))
  const best = $derived(found[chosen])
  const focusSoon = () => setTimeout(() => focusFirst(), 60)

  $effect(() => { api.suggestions().then(v => (sugg = v)).catch(() => (sugg = [])); focusSoon() })
  $effect(() => { backHandlers.addgame = () => (step === 'pick' ? closeOv('addgame') : ((step = 'pick'), focusSoon())); return () => { delete backHandlers.addgame } })

  async function look(path: string) {
    from = path; step = 'find'; failed = ''; found = []; chosen = 0; probe = null
    if (app.platform === 'linux') probe = await api.protonProbe(path).catch(() => null)
    try {
      const [r] = await Promise.all([api.findGameExe(path), new Promise(res => setTimeout(res, 700))])
      found = r; title = r[0]?.title ?? ''
      if (!r.length) failed = tr('No program that looks like a game was found in this folder.')
    } catch (e) { failed = String(e) }
    step = 'result'; focusSoon()
  }
  async function add(play: boolean) {
    if (!best || busy) return
    busy = true
    try {
      const id = await api.addGame(title.trim() || best.title, best.exe, '')
      await rescan()
      toast(tf('{0} was added', title || best.title))
      closeOv('addgame')
      const g = byId(id)
      if (play && g) playGame(g)
    } catch (e) { toast(String(e)) }
    busy = false
  }
</script>

<div class="ag lg-scrim">
  <div class="panel lg" data-ov>
    <header><span class="lg-orb"><Icon name={step === 'result' ? 'play' : 'folder'} size={28} /></span>
      <div><div class="lg-title">{tr('Add a game')}</div>
        <div class="lg-sub">{tr(step === 'pick' ? 'Step 1 of 3. Choose the game\'s folder.' : step === 'find' ? 'Step 2 of 3. Looking for the program.' : 'Step 3 of 3. This is what was found.')}</div></div></header>

    {#if step === 'pick'}
      <PathPick folder zone title={tr('Choose the game\'s folder')} onpick={look} />
      {#if sugg?.length}
        <div class="lg-sub">{tr('Games Windows has seen running')}</div>
        <div class="list scroll">{#each sugg.slice(0, 6) as s (s.exe)}<Row label={s.title} desc={s.exe} kind="button" value={tr('Choose')} onclick={() => look(s.exe)} />{/each}</div>
      {/if}
      <div class="acts"><span class="sp"></span><button class="lg-pill sm" data-f onclick={() => closeOv('addgame')}>{tr('Cancel')}</button></div>

    {:else if step === 'find'}
      <div class="wait"><ProgressBar value={null} label={tr('Looking for the program')} detail={from} /></div>

    {:else}
      {#if failed}
        <div class="lg-sub">{failed}</div>
        <div class="acts">
          {#if probe}<button class="lg-pill pri" data-f data-default onclick={() => proton(probe)}><Icon name="download" size={26} />{tr('Set up with Proton')}</button>{/if}
          <button class="lg-pill sm" data-f data-default={!probe} onclick={() => { step = 'pick'; focusSoon() }}>{tr('Choose another folder')}</button></div>
      {:else}
        <div class="res lg-inset">
          <div class="rt">{title}</div>
          <div class="rp">{best.exe}</div>
          <div class="rw">{tr('Chosen because')} {tr(best.why)}</div>
        </div>
        {#if found.length > 1}
          <div class="lg-sub">{tr('Other programs it could be')}</div>
          <div class="list">{#each found as c, i}{#if i !== chosen}<Row label={c.exe.split(/[\\/]/).pop() ?? c.exe} desc={c.exe} kind="button" value={tr('Use this')} onclick={() => { chosen = i; title = c.title; focusSoon() }} />{/if}{/each}</div>
        {/if}
        <div class="acts">
          <button class="lg-pill pri" data-f data-default disabled={busy} onclick={() => add(true)}><Icon name="play" size={26} />{tr('Add and play')}</button>
          <button class="lg-pill sm" data-f disabled={busy} onclick={() => add(false)}>{tr('Add only')}</button>
          {#if app.platform === 'linux' && isWindowsProgram(best.exe)}<button class="lg-pill sm" data-f disabled={busy} onclick={() => proton(null)}><Icon name="wrench" size={22} />{tr('Set up with Proton')}</button>{/if}
          {#if probe}<button class="lg-pill sm" data-f onclick={() => proton(probe)}>{tr('Run the installer instead')}</button>{/if}
          <button class="lg-pill sm" data-f onclick={() => (rename = true)}>{tr('Change the name')}</button>
          <span class="sp"></span>
          <button class="lg-pill sm" data-f onclick={() => { step = 'pick'; focusSoon() }}>{tr('Back')}</button>
        </div>
      {/if}
    {/if}
  </div>
</div>
{#if rename}<AskText title={tr('Name of the game')} value={title} onsave={v => v && (title = v)} onclose={() => (rename = false)} />{/if}

<style>
  .ag { z-index: 70; }
  .panel { width: 1180px; max-width: calc(1920px - 64px); box-sizing: border-box; padding: 40px 44px; display: flex; flex-direction: column; gap: 18px; max-height: 980px; max-height: calc(1080px - 64px); }
  header { display: flex; align-items: center; gap: 22px; }
  .list { display: flex; flex-direction: column; gap: 10px; max-height: 300px; overflow-y: auto; padding: 4px; }
  .wait { padding: 60px 20px; }
  .res { padding: 26px 30px; border-radius: 30px; display: flex; flex-direction: column; gap: 8px; }
  .rt { font-size: 2rem; font-weight: 750; letter-spacing: -0.02em; }
  .rp { font-size: 1.0625rem; color: var(--dim); word-break: break-all; }
  .rw { font-size: 1rem; color: var(--faint); }
  .acts { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
  .sp { flex: 1; }
  /* shared panel rhythm: a quiet header rule, one clear primary, calmer secondary */
  header { padding-bottom: 22px; border-bottom: 1px solid rgba(255, 255, 255, 0.09); margin-bottom: 2px; }
  header :global(.lg-orb) { --s: 84px; flex: none; }
  .acts { padding-top: 22px; margin-top: 4px; border-top: 1px solid rgba(255, 255, 255, 0.09); }
  .acts :global(.lg-pill.pri) { height: 64px; padding: 0 34px; font-size: 1.1875rem; }
  .acts :global(.lg-pill.sm:not(.pri)) { height: 54px; padding: 0 24px; font-size: 1.0625rem; }
</style>
