<script lang="ts">
  // "Windows components" (Linux): pick the Windows parts a game needs (Visual C++, DirectX, .NET ...), see which
  // are already in its Windows folder, install them with visible progress and a plain result. The same sheet
  // serves games Obsydyn starts through umu-launcher and Steam games (through protontricks). The typed-verbs
  // field stays for experts. The work is done in tricks.rs.
  import Icon from './Icon.svelte'
  import Row from './Row.svelte'
  import ProgressBar from './ProgressBar.svelte'
  import AskText from './AskText.svelte'
  import { tr, tf } from './lang.svelte'
  import { api, type TricksStatus } from './api'
  import { toast } from './state.svelte'
  import { backHandlers, focusFirst } from './nav'
  import { tk, PARTS, GROUPS, verbList, partName, closeComponents, openPtSetup, launcherText, launcherName } from './tricksui.svelte'

  const g = $derived(tk.game!)
  let st = $state<TricksStatus | null>(null)
  let sel = $state<string[]>([])
  let typing = $state(false)
  let showLog = $state(false)
  const job = $derived(tk.job)
  const mine = $derived(job.what === 'components' && job.game === g.id)
  const busy = $derived(job.active)
  const finished = $derived(mine && !job.active && (job.done.length > 0 || job.missing.length > 0 || !!job.error || job.cancelled))
  const have = $derived(st?.installed ?? [])
  const typed = $derived(sel.filter(v => !PARTS.some(p => p.id === v)))
  const ready = $derived(!!st?.ready)

  const load = () => api.tricksStatus(g.id).then(v => (st = v)).catch(() => {})
  $effect(() => { load(); setTimeout(() => focusFirst(), 80) })
  // the job ended: what the Windows folder holds is read again
  let was = false
  $effect(() => { const a = job.active; if (was && !a) load(); was = a })
  $effect(() => { backHandlers.components = () => (typing ? (typing = false) : busy ? undefined : closeComponents()); return () => { delete backHandlers.components } })

  function toggle(id: string, on: boolean) {
    const p = PARTS.find(x => x.id === id)
    let next = sel.filter(v => v !== id)
    if (on) { if (p?.one) next = next.filter(v => PARTS.find(x => x.id === v)?.group !== p.group); next.push(id) }
    sel = next
  }
  function addTyped(text: string) {
    const l = verbList(text)
    if (!l) { toast('Names may only hold letters, digits, _ and .'); return }
    sel = [...sel, ...l.filter(v => !sel.includes(v))]
  }
  async function install() {
    if (!sel.length || busy || !ready) return
    showLog = false
    try { await api.tricksStart(g.id, sel) ; sel = [] } catch (e) { toast(String(e), 6000) }
  }
  const why = $derived.by(() => {
    switch (st?.why) {
      case 'no_prefix': return 'This game has no Windows folder yet. Start it once through Steam, so it runs with Proton and Steam creates the folder. Then come back.'
      case 'no_protontricks': return 'Steam games need protontricks to add Windows components.'
      case 'umu_missing': return 'umu-launcher is not installed. Settings, Extras shows how to get it.'
      case 'no_winetricks': return 'winetricks is not installed. Install the winetricks package from your distribution.'
      case 'game_running': return 'This game is running. Close it first, because it is using its Windows folder.'
      case 'not_linux': return 'Windows components are for Windows games on Linux.'
      case 'no_prefix_launcher': return 'This game\'s Windows folder is not there yet. Start the game once from its launcher, then come back.'
      case 'no_tools': return 'Nothing to run Windows programs with was found on this PC.'
      default: return ''
    }
  })
  const sub = $derived(st?.steam ? 'Steam keeps this game in its own Windows folder. protontricks adds the parts there.' : st?.who && st.who !== 'obsydyn' && st.who !== 'steamshortcut' ? 'The game keeps its own Windows folder. The parts are added there.' : 'Installed into this game\'s own Windows folder. Nothing else on the PC changes.')
</script>

<div class="wc lg-scrim">
  <div class="panel lg" data-ov role="dialog" aria-modal="true" aria-label={tr('Windows components')}>
    <header><span class="lg-orb"><Icon name="wrench" size={28} /></span>
      <div><div class="lg-cap cg">{g.title}</div><div class="lg-title">{tr('Windows components')}</div>
        <div class="lg-sub">{tr(sub)}</div></div></header>

    {#if busy && mine}
      <div class="wait"><ProgressBar value={null} label={tf('Installing: {0}', job.verbs.map(partName).join(', '))} detail={job.line || tr('Starting. The first time can take a while.')} /></div>
      <div class="acts"><button class="lg-pill sm" data-f data-default onclick={() => api.tricksCancel()}>{tr('Cancel')}</button></div>
    {:else if finished}
      <div class="res lg-inset">
        {#if job.cancelled}<div class="rt">{tr('Stopped')}</div><div class="rw">{tr('The install was stopped. Parts that were already finished stay.')}</div>
        {:else if job.ok}<div class="rt">{tr('Done')}</div><div class="rw">{tf('Installed: {0}', job.done.map(partName).join(', '))}</div>
        {:else}<div class="rt">{tr('Not everything was installed')}</div>
          {#if job.done.length}<div class="rw">{tf('Installed: {0}', job.done.map(partName).join(', '))}</div>{/if}
          {#if job.missing.length}<div class="rw">{tf('Not installed: {0}', job.missing.map(partName).join(', '))}</div>{/if}
          {#if job.error}<div class="rw">{tr(job.error)}</div>{/if}{/if}
        {#if showLog && job.tail.length}<pre class="log">{job.tail.slice(-14).join('\n')}</pre>{/if}
      </div>
      <div class="acts">
        <button class="lg-pill pri" data-f data-default onclick={() => { tk.job = { ...tk.job, game: '' }; setTimeout(() => focusFirst(), 60) }}><Icon name="check" size={26} />{tr('Back to the list')}</button>
        {#if job.tail.length}<button class="lg-pill sm" data-f onclick={() => (showLog = !showLog)}>{showLog ? tr('Hide the details') : tr('Show the details')}</button>{/if}
        <span class="sp"></span>
        <button class="lg-pill sm" data-f onclick={closeComponents}>{tr('Close')}</button>
      </div>
    {:else}
      {#if st?.steam_open && st.ready}<div class="warn lg-inset">{tr('Steam is open, so this game\'s Windows folder may be in use. Close Steam first, or the install can fail.')}</div>{/if}
      {#if st?.why === 'launcher'}
        <div class="warn lg-inset">{launcherText(st)}
          <div class="acts"><button class="lg-pill sm" data-f data-default onclick={() => api.tricksOpenLauncher(st!.launcher, st!.launcher_flatpak).catch(e => toast(String(e), 6000))}>{tf('Open {0}', launcherName(st.launcher))}</button></div></div>
      {:else if st?.steam && st.why === 'no_protontricks'}
        <div class="warn lg-inset">{tr(why)} {st.flatpak ? tr('It can be set up for you from Flathub, for your user only.') : tr('Install the protontricks package from your distribution.')}
          {#if st.flatpak}<div class="acts"><button class="lg-pill sm" data-f data-default onclick={openPtSetup}>{tr('Set up protontricks')}</button></div>{/if}</div>
      {:else if why}<div class="warn lg-inset">{tr(why)}</div>{/if}
      {#if busy && !mine}<div class="warn lg-inset">{tr('Something else is being installed. Wait for it to end.')}</div>{/if}
      <div class="list scroll">
        {#each GROUPS as grp}
          <div class="sub">{tr(grp)}</div>
          {#each PARTS.filter(p => p.group === grp) as p (p.id)}
            {#if have.includes(p.id)}
              <Row label={p.name} desc={tr(p.help)} kind="info" value="Installed" />
            {:else}
              <Row label={p.name} desc={tr(p.help)} kind="toggle" on={sel.includes(p.id)} disabled={!ready || busy} onchange={v => toggle(p.id, !!v)} />
            {/if}
          {/each}
        {/each}
        {#if typed.length}<div class="sub">{tr('Typed by you')}</div>
          {#each typed as v (v)}<Row label={v} kind="toggle" on={true} onchange={() => toggle(v, false)} />{/each}{/if}
      </div>
      <div class="acts">
        <button class="lg-pill pri" data-f data-default disabled={!sel.length || busy || !ready} onclick={install}><Icon name="download" size={26} />{sel.length ? tf('Install {0}', String(sel.length)) : tr('Choose what to install')}</button>
        <button class="lg-pill sm" data-f disabled={!ready || busy} onclick={() => (typing = true)}>{tr('Type other names')}</button>
        <span class="sp"></span>
        <button class="lg-pill sm" data-f onclick={closeComponents}>{tr('Close')}</button>
      </div>
    {/if}
  </div>
</div>
{#if typing}<AskText title="Other components" desc="winetricks names separated by spaces, for example vcrun2019 dotnet462. Only letters, digits, _ and . are allowed." value="" saveLabel="Add" onsave={addTyped} onclose={() => (typing = false)} />{/if}

<style>
  .wc { z-index: 76; }
  .panel { width: 1100px; max-width: calc(1920px - 64px); box-sizing: border-box; padding: 36px 44px; display: flex; flex-direction: column; gap: 16px; max-height: 960px; max-height: calc(1080px - 64px); }
  header { display: flex; align-items: center; gap: 22px; }
  .cg { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 820px; }
  .list { display: flex; flex-direction: column; gap: 10px; overflow-y: auto; padding: 4px; max-height: 560px; }
  .sub { margin: 14px 0 2px 6px; font-size: 0.95rem; letter-spacing: 0.08em; text-transform: uppercase; color: var(--faint); }
  .sub:first-child { margin-top: 0; }
  .wait { padding: 50px 20px; }
  .res, .warn { padding: 22px 28px; border-radius: 28px; display: flex; flex-direction: column; gap: 8px; }
  .warn { font-size: 1.0625rem; color: var(--dim); }
  .rt { font-size: 1.75rem; font-weight: 750; letter-spacing: -0.02em; }
  .rw { font-size: 1.125rem; color: var(--dim); }
  .log { margin: 8px 0 0; padding: 14px 16px; border-radius: 16px; background: rgba(0, 0, 0, 0.32); color: var(--dim); font-size: 0.85rem; line-height: 1.45; white-space: pre-wrap; word-break: break-word; max-height: 240px; overflow: auto; }
  .acts { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
  .sp { flex: 1; }
  /* shared panel rhythm: a quiet header rule, one clear primary, calmer secondary */
  header { padding-bottom: 22px; border-bottom: 1px solid rgba(255, 255, 255, 0.09); margin-bottom: 2px; }
  header :global(.lg-orb) { --s: 84px; flex: none; }
  .acts { padding-top: 22px; margin-top: 4px; border-top: 1px solid rgba(255, 255, 255, 0.09); }
  .acts :global(.lg-pill.pri) { height: 64px; padding: 0 34px; font-size: 1.1875rem; }
  .acts :global(.lg-pill.sm:not(.pri)) { height: 54px; padding: 0 24px; font-size: 1.0625rem; }
</style>
