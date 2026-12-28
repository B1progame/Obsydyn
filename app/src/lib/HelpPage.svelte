<script lang="ts">
  // Common problems: each is checked now, and fixed with one press only where that cannot break anything.
  import { isHeroic } from './types'
  import Row from './Row.svelte'
  import Icon from './Icon.svelte'
  import { app, closeOv, openOv, rescan, pv, setP, toast } from './state.svelte'
  import { backHandlers, focusFirst } from './nav'
  import { api, type AudioInfo } from './api'
  import { getPads, padsrc } from './padsrc.svelte'
  import { net } from './devices.svelte'
  import { tr, tf } from './lang.svelte'
  import { onMount } from 'svelte'

  let aud = $state<AudioInfo | null>(null), pads = $state(0), busy = $state(false)
  const loadSound = () => api.audioInfo().then(v => (aud = v)).catch(() => {})
  const loadPads = () => (pads = getPads().length)
  onMount(() => {
    loadSound(); loadPads()
    const t = setInterval(loadPads, 1000)
    setTimeout(() => focusFirst(), 60)
    return () => clearInterval(t)
  })
  const close = () => closeOv('help')
  $effect(() => { backHandlers.help = close; return () => { delete backHandlers.help } })
  const go = (ov: 'padtest' | 'bluetooth' | 'network') => { close(); openOv(ov) }
  const silent = $derived(!!aud && (aud.muted || aud.volume === 0))
  const quiet = $derived(Number(pv('vol_main', '0.8')) === 0 || Number(pv('vol_ui', '0.6')) === 0)
  const missing = $derived(app.games.filter(g => !g.installed && !isHeroic(g)).length)
  async function unmute() { try { await api.setVolume(aud?.volume || 0.4); await loadSound(); toast(tr('Sound is on again')) } catch (e) { toast(String(e)) } }
  async function look() { busy = true; try { const n = await rescan(); toast(tf('{0} games found', n)) } catch (e) { toast(String(e)) } busy = false }
</script>

<div class="hp lg-scrim">
  <div class="panel lg scroll" data-ov>
    <header><span class="title">{tr('Help with common problems')}</span><button class="lg-pill sm" data-f onclick={close}>{tr('Close')}</button></header>

    <div class="sub"><span class="pic lg-inset"><Icon name="pad" size={48} sw={1.4} /></span>{tr('Controller')}</div>
    <p class="note">{pads || padsrc.native ? tf('Obsydyn sees {0} controller(s). If a game ignores it, try the button test and the controller settings of the game.', Math.max(pads, 1)) : tr('No controller is seen. Press a button on it; a wireless one may have to be paired again.')}</p>
    <Row label="Test buttons" kind="button" value="Open test" onclick={() => go('padtest')} />
    <Row label="Bluetooth" kind="button" value="Open" onclick={() => go('bluetooth')} />

    <div class="sub"><span class="pic lg-inset"><Icon name="volume" size={48} sw={1.4} /></span>{tr('Sound')}</div>
    <p class="note">{silent ? tr('The system volume is off.') : quiet ? tr('Obsydyn’s own sounds are turned down to zero.') : aud?.outputs.length ? tf('Sound plays on: {0}. Choose another output in the Control Center if that is not the one.', aud.outputs.find(o => o[2])?.[0] === undefined ? '?' : aud.outputs.find(o => o[2])![1]) : tr('The system volume is on.')}</p>
    {#if silent}<Row label="Turn sound on" kind="button" value="Fix" onclick={unmute} />{/if}
    {#if quiet}<Row label="Restore Obsydyn’s sounds" kind="button" value="Fix" onclick={async () => { await setP('vol_main', '0.8'); await setP('vol_ui', '0.6') }} />{/if}

    <div class="sub"><span class="pic lg-inset"><Icon name="play" size={48} sw={1.4} /></span>{tr('A game does not start')}</div>
    <p class="note">{missing ? tf('{0} games of the library were not found on disk.', missing) : tr('All games of the library were found on disk.')} {tr('For one game: open its page and use “Starts as found again”, or start it once in its own launcher so it can update and sign in.')}</p>
    <Row label="Look for games again" kind="button" value={busy ? 'Working' : 'Start'} onclick={() => { if (!busy) look() }} />

    <div class="sub"><span class="pic lg-inset"><Icon name="wifi" size={48} sw={1.4} /></span>{tr('Internet')}</div>
    <p class="note">{app.offline ? tr('Offline mode is on.') : net.online ? tr('This PC is connected.') : tr('This PC has no connection.')}</p>
    {#if app.offline}<Row label="Turn offline mode off" kind="button" value="Fix" onclick={() => (app.offline = false)} />{/if}
    <Row label="Network" kind="button" value="Open" onclick={() => go('network')} />
  </div>
</div>

<style>
  .hp { position: absolute; inset: 0; z-index: 66; display: grid; place-items: center; }
  .panel { width: min(860px, 1804.8px); max-height: 993.6px; overflow: auto; border-radius: 36px; padding: 28px 32px; display: flex; flex-direction: column; gap: 8px; }
  header { display: flex; align-items: center; justify-content: space-between; }
  .title { font-size: 1.75rem; font-weight: 740; }
  .sub { font-size: 0.9375rem; font-weight: 700; letter-spacing: 0.12em; text-transform: uppercase; color: var(--faint); margin: 16px 4px 0; display: flex; align-items: center; gap: 18px; }
  .pic { width: 84px; height: 84px; flex: none; display: grid; place-items: center; border-radius: 26px; color: var(--ink); }
  .note { color: var(--dim); font-size: 1.0625rem; margin: 2px 8px; line-height: 1.45; }
</style>
