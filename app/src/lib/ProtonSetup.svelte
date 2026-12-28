<script lang="ts">
  // "Set up with Proton" (Linux): adds a Windows game or runs a Windows installer in the game's own prefix
  // through umu-launcher, then lets the person pick the installed program. Nothing is downloaded silently.
  import Icon from './Icon.svelte'
  import Row from './Row.svelte'
  import ProgressBar from './ProgressBar.svelte'
  import { tr, tf, raw } from './lang.svelte'
  import { api, type ProtonStatus, type ProtonFound, type ProtonCand } from './api'
  import { app, closeOv, rescan, toast, byId, playGame } from './state.svelte'
  import { backHandlers, focusFirst } from './nav'
  import { offer } from './protonui.svelte'

  type Step = 'offer' | 'installing' | 'pick' | 'done'
  let step = $state<Step>('offer')
  let st = $state<ProtonStatus | null>(null)
  let found = $state<ProtonFound | null | undefined>(undefined)
  let busy = $state(false)
  let id = $state('')
  let cands = $state<ProtonCand[]>([])
  let gogId = $state<string | null>(null)
  let chosen = $state('')
  const installer = $derived(offer.installer)
  const title = $derived(offer.title || installer?.title || '')
  const soon = () => setTimeout(() => focusFirst(), 60)

  async function check() { st = await api.protonStatus().catch(() => null) }
  $effect(() => {
    check(); soon()
    api.protonLookup(title, null).then(v => (found = v)).catch(() => (found = null))
  })
  $effect(() => { backHandlers.protonsetup = () => (step === 'offer' ? closeOv('protonsetup') : undefined); return () => { delete backHandlers.protonsetup } })
  // the installer closed: the program that was installed is looked for
  $effect(() => {
    let off: (() => void) | undefined
    import('@tauri-apps/api/event').then(m => m.listen<{ id: string; what: string }>('obs-proton', e => { if (e.payload.id === id && e.payload.what === 'installer' && step === 'installing') installed() })).then(f => (off = f)).catch(() => {})
    return () => off?.()
  })

  async function add(install: boolean) {
    if (busy) return
    busy = true
    try {
      const r = await api.protonAdd(title, installer?.path ?? offer.exe, install, found?.umu_id ?? null, found?.store || null, null)
      id = r.id
      await rescan()
      if (install) { await api.protonRunInstaller(id); step = 'installing' }
      else { step = 'done' }
      soon()
    } catch (e) { toast(String(e)) }
    busy = false
  }
  async function installed() {
    const r = await api.protonCandidates(id).catch(() => null)
    cands = r?.candidates ?? []; gogId = r?.gog_id ?? null
    chosen = cands[0]?.exe ?? ''
    step = 'pick'; soon()
  }
  async function pickByHand() { const p = await api.pickPath(false, tr('The program that starts the game')).catch(() => null); if (p) { chosen = p; await finish() } }
  async function finish() {
    if (!chosen || busy) return
    busy = true
    try {
      // the GOG product id the installer left behind gives the exact umu entry
      const better = gogId ? await api.protonLookup(title, gogId).catch(() => null) : null
      await api.protonFinish(id, chosen, better?.umu_id ?? null, better?.store || null)
      await rescan()
      step = 'done'; soon()
    } catch (e) { toast(String(e)) }
    busy = false
  }
  async function without() {
    if (busy) return
    if (offer.without) { const f = offer.without; closeOv('protonsetup'); f(); return }
    busy = true
    try { await api.addGame(title, installer?.path ?? offer.exe, ''); await rescan(); toast(tf('{0} was added', title)); closeOv('protonsetup'); offer.after?.() } catch (e) { toast(String(e)) }
    busy = false
  }
  function play() { const g = byId(id); closeOv('protonsetup'); offer.after?.(); if (g) playGame(g) }
  function close() { closeOv('protonsetup'); offer.after?.() }
  const cancel = () => closeOv('protonsetup')
</script>

<div class="ps lg-scrim">
  <div class="panel lg" data-ov>
    <header><span class="lg-orb"><Icon name="wrench" size={28} /></span>
      <div><div class="lg-title">{tr('Set up with Proton')}</div>
        <div class="lg-sub">{tr(step === 'offer' ? 'Windows games run on Linux through umu-launcher, each in its own Windows folder.' : step === 'installing' ? 'The installer is open. Finish it there.' : step === 'pick' ? 'Choose the program that starts the game.' : 'The game is ready.')}</div></div></header>

    {#if step === 'offer'}
      <div class="res lg-inset">
        <div class="rt">{title || tr('This game')}</div>
        <div class="rp">{installer?.path ?? offer.exe}</div>
        <div class="rw">{installer ? tr('This is a Windows installer. Obsydyn runs it in a new Windows folder of its own, then you choose the installed program.') : tr('Obsydyn starts this Windows program through umu-launcher in a Windows folder of its own.')}</div>
      </div>
      {#if st && !st.umu}
        <div class="warn lg-inset"><b>{tr('umu-launcher is not installed.')}</b> {tr(st.install_hint)}
          <div class="acts"><button class="lg-pill sm" data-f onclick={check}>{tr('Check again')}</button></div></div>
      {:else if st}
        <Row label="Proton" desc={st.protons.length ? tf('Found: {0}. You can change it per game afterwards.', raw(st.protons[0].name)) : tr('None found. umu downloads GE-Proton by itself the first time the game starts, so that needs a network once.')} />
        <Row label="Game fixes" desc={found === undefined ? tr('Looking in the umu database') : found ? tf('Found in the umu database: {0} ({1}). Protonfixes applies the right dependencies.', raw(found.title), found.umu_id) : tr('Not in the umu database. The general settings are used.')} />
      {/if}
      <div class="acts">
        <button class="lg-pill pri" data-f data-default disabled={busy || !st?.umu} onclick={() => add(!!installer)}><Icon name={installer ? 'download' : 'play'} size={26} />{installer ? tr('Run the installer') : tr('Set up with Proton')}</button>
        <button class="lg-pill sm" data-f disabled={busy} onclick={without}>{tr('Add without Proton setup')}</button>
        <span class="sp"></span>
        <button class="lg-pill sm" data-f onclick={cancel}>{tr('Cancel')}</button>
      </div>

    {:else if step === 'installing'}
      <div class="wait"><ProgressBar value={null} label={tr('Waiting for the installer')} detail={tr('The first start can take a while: umu prepares its runtime and Proton.')} /></div>
      <div class="acts"><button class="lg-pill sm" data-f data-default onclick={installed}>{tr('The installer is finished')}</button></div>

    {:else if step === 'pick'}
      {#if cands.length}
        <div class="list">{#each cands as c (c.exe)}<Row label={c.name} desc={c.exe + ' · ' + tr(c.why)} kind="button" value={chosen === c.exe ? tr('Chosen') : tr('Use this')} onclick={() => { chosen = c.exe }} />{/each}</div>
      {:else}<div class="lg-sub">{tr('No program was found in the new Windows folder. Choose it by hand.')}</div>{/if}
      <div class="acts">
        <button class="lg-pill pri" data-f data-default disabled={!chosen || busy} onclick={finish}><Icon name="play" size={26} />{tr('Use the chosen program')}</button>
        <button class="lg-pill sm" data-f onclick={pickByHand}><Icon name="folder" size={22} />{tr('Choose by hand')}</button>
      </div>

    {:else}
      <div class="res lg-inset"><div class="rt">{title}</div><div class="rw">{tr('It is in your library now. Its Proton settings are on its game page.')}</div></div>
      <div class="acts">
        <button class="lg-pill pri" data-f data-default onclick={play}><Icon name="play" size={26} />{tr('Play')}</button>
        <button class="lg-pill sm" data-f onclick={close}>{tr('Close')}</button>
      </div>
    {/if}
  </div>
</div>

<style>
  .ps { z-index: 75; }
  .panel { width: 1100px; max-width: calc(1920px - 64px); box-sizing: border-box; padding: 40px 44px; display: flex; flex-direction: column; gap: 18px; max-height: 960px; max-height: calc(1080px - 64px); }
  header { display: flex; align-items: center; gap: 22px; }
  .list { display: flex; flex-direction: column; gap: 10px; max-height: 380px; overflow-y: auto; padding: 4px; }
  .wait { padding: 50px 20px; }
  .res, .warn { padding: 24px 28px; border-radius: 28px; display: flex; flex-direction: column; gap: 8px; }
  .warn { font-size: 1.0625rem; color: var(--dim); }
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
