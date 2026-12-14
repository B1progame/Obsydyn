<script lang="ts">
  import { onMount } from 'svelte'
  import { setMusic, resolvePack } from './lib/music'
  import { initSfx, sfx } from './lib/sfx'
  import { initScrollFade } from './lib/fade'
  import { playStartup, startupSoundOn, JINGLE_SECS } from './lib/jingle'
  import Fx from './lib/Fx.svelte'
  import WeatherPanel from './lib/WeatherPanel.svelte'
  import Wallpaper from './lib/Wallpaper.svelte'
  import TrophyRoom from './lib/TrophyRoom.svelte'
  import TopBar from './lib/TopBar.svelte'
  import Home from './lib/Home.svelte'
  import Toasts from './lib/Toasts.svelte'
  import PadTest from './lib/PadTest.svelte'
  import Phone from './lib/Phone.svelte'
  import Network from './lib/Network.svelte'
  import Bluetooth from './lib/Bluetooth.svelte'
  import Voice from './lib/Voice.svelte'
  import Remap from './lib/Remap.svelte'
  import PadJoin from './lib/PadJoin.svelte'
  import { initPadFx } from './lib/padfx.svelte'
  import Hud from './lib/Hud.svelte'
  import PromptBridge from './lib/PromptBridge.svelte'
  import Notices from './lib/Notices.svelte'
  import Captures from './lib/Captures.svelte'
  import Library from './lib/Library.svelte'
  import GamePage from './lib/GamePage.svelte'
  import ButtonOverview from './lib/ButtonOverview.svelte'
  import ButtonHelper from './lib/ButtonHelper.svelte'
  import Minecraft from './lib/Minecraft.svelte'
  import Modrinth from './lib/Modrinth.svelte'
  import Media from './lib/Media.svelte'
  import Store from './lib/Store.svelte'
  import StoreItem from './lib/StoreItem.svelte'
  import Who from './lib/Who.svelte'
  import Find from './lib/Find.svelte'
  import Scan from './lib/Scan.svelte'
  import Analyze from './lib/Analyze.svelte'
  import Approve from './lib/Approve.svelte'
  import ControlCenter from './lib/ControlCenter.svelte'
  import Settings from './lib/Settings.svelte'
  import Guide from './lib/Guide.svelte'
  import Startup from './lib/Startup.svelte'
  import Launch from './lib/Launch.svelte'
  import Reports from './lib/Reports.svelte'
  import GameWiki from './lib/GameWiki.svelte'
  import StoreFind from './lib/StoreFind.svelte'
  import LookPicker from './lib/LookPicker.svelte'
  import UpdateScreen from './lib/UpdateScreen.svelte'
  import Downloads from './lib/Downloads.svelte'
  import { initDownloads } from './lib/dl.svelte'
  import UpdateNote from './lib/UpdateNote.svelte'
  import { autoAppUpdates } from './lib/appupdates.svelte'
  import ScanBar from './lib/ScanBar.svelte'
  import News from './lib/News.svelte'
  import { startBackground } from './lib/state.svelte'
  import { app, boot, pv, gs, gbool, pollNow, hasOv, openOv, profile, autoUpdates, setG, updateArrived, toast } from './lib/state.svelte'
  // development only: lets tests open cards and set state from the browser console
  if (import.meta.env.DEV) import('./lib/trophies.svelte').then(t => ((window as any).__obs = { app, openOv, tro: t.tro }))
  import { api } from './lib/api'
  import { THEMES, activeTheme, activeFx, accentColor } from './lib/theme'
  import { initNav, focusFirst, lastFocusKey, focusKey, goHome } from './lib/nav'
  import { t } from './lib/i18n'
  import { fly } from 'svelte/transition'
  import { cubicOut } from 'svelte/easing'

  let k = $state(1)
  let ox = $state(0), oy = $state(0)
  function fit() {
    k = Math.min(window.innerWidth / 1920, window.innerHeight / 1080)
    ox = (window.innerWidth - 1920 * k) / 2
    oy = (window.innerHeight - 1080 * k) / 2
  }

  const theme = $derived(activeTheme())
  const th = $derived(THEMES[theme])
  const wall = $derived(pv('wall', 'theme'))
  const wallScene = $derived((wall === 'theme' ? th.scene : wall) as import('./lib/types').Scene)
  const ac = $derived(accentColor())

  // the anonymous-reports question: once, after the first start is done, when nothing else is open
  let askReports = $state(false)
  async function maybeAsk() {
    if (!app.native || !gbool('guide_done') || gs('telemetry', '')) { api.telemetryTick().catch(() => {}); return }
    if (!(await api.telemetryReady().catch(() => false))) return
    if (app.ov.length) { setTimeout(maybeAsk, 20000); return }
    askReports = true
  }

  let back = $state(false)
  let started = false
  function afterStart() {
    app.intro = ''
    if (started) return
    started = true
    startBackground()
    api.appVersion().then(v => (app.version = v)).catch(() => {})
    autoUpdates()
    autoAppUpdates()
    import('./lib/alerts.svelte').then(m => m.dailyAlerts())
    setTimeout(maybeAsk, 6000)
    if (!gbool('guide_done') && !app.profiles.length) openOv('guide')
    else if (!gbool('guide_done') && !app.games.length) openOv('guide')
    // like the console: open straight into the last profile unless auto login is off or that profile has a PIN
    else if (!app.profiles.length || !gbool('auto_login', true) || profile()?.pin) openOv('who')
    setTimeout(() => focusFirst(), 150)
  }

  // whatever goes wrong with the start video (missing, stalled, never shown): on after 9 seconds
  $effect(() => { if (!app.intro) return; const t = setTimeout(afterStart, 9000); return () => clearTimeout(t) })

  let detailKey = ''
  $effect.pre(() => { const d = app.detailFor; if (d) detailKey = lastFocusKey(); else if (detailKey) { const k = detailKey; detailKey = ''; setTimeout(() => focusKey(k), 70) } })
  let ovN = 0
  // calm background music: starts after the first key, click or button press, pauses while a game runs
  let gesture = $state(false)
  $effect(() => { const on = () => (gesture = true); for (const e of ['keydown', 'pointerdown']) window.addEventListener(e, on, { once: true, capture: true }); const t = setInterval(() => { if ([...(navigator.getGamepads?.() ?? [])].some(p => p?.buttons.some(b => b.pressed))) { gesture = true; clearInterval(t) } }, 300); return () => clearInterval(t) })
  // music only while Obsydyn is in front and no game runs (a game started through its own
  // launcher is not always seen as running, but it always takes the front)
  let front = $state(typeof document === 'undefined' || document.hasFocus())
  $effect(() => {
    const on = () => (front = true), off = () => (front = false)
    const vis = () => (front = !document.hidden && document.hasFocus())
    window.addEventListener('focus', on); window.addEventListener('blur', off); document.addEventListener('visibilitychange', vis)
    return () => { window.removeEventListener('focus', on); window.removeEventListener('blur', off); document.removeEventListener('visibilitychange', vis) }
  })
  // the start sound plays with the start animation; the music comes in after it. Where the browser still blocks
  // sound it plays at the first key, click or button, if the start screen is still up.
  let hush = $state(false), pend = $state(false), chimed = false
  function hushFor() { hush = true; setTimeout(() => (hush = false), JINGLE_SECS * 1000 + 200) }
  async function chime() {
    if (chimed) return
    chimed = true
    if (!startupSoundOn()) return
    hushFor()
    if (!(await playStartup())) pend = true
  }
  $effect(() => { if (pend && gesture) { pend = false; if (app.intro || back) { hushFor(); playStartup() } } })
  $effect(() => { setMusic(resolvePack(pv('music_pack', 'aurora'), theme), parseFloat(pv('vol_music', '0.35')) * parseFloat(pv('vol_main', '0.8')), gesture && front && !hush && !app.running.length) })
  $effect(() => { const n = app.ov.length; if (n > ovN) { sfx('open'); setTimeout(() => focusFirst(), 90) } ovN = n })

  onMount(() => {
    initSfx(); initScrollFade()
    fit(); window.addEventListener('resize', fit)
    initNav()
    boot().catch(e => { app.ready = true; toast(String(e), 8000) }).then(() => {
      initPadFx()
      initDownloads().catch(() => {})
      if (app.native) { api.setFullscreen(gbool('fullscreen', true)); api.setHomeKey(gbool('homekey')); api.setEscHold(gbool('esc_hold', true)) }
      const m = gs('startup_anim', 'calm')
      // just updated: the update screen comes back instead of the start animation
      updateArrived().catch(() => false).then(ok => { if (ok) { back = true; chime() } else if (m === 'off') afterStart(); else { app.intro = m as 'calm' | 'fast'; chime() } })
    })
    let unHome = () => {}
    api.onHome(goHome).then(u => (unHome = u))
    api.onProgress(p => (app.progress = p))
    const poll = setInterval(pollNow, 1000)
    return () => { unHome(); window.removeEventListener('resize', fit); clearInterval(poll) }
  })
</script>

<div class="frame" style:left="{ox}px" style:top="{oy}px" style:transform="scale({k})">
  <div class="stage" data-theme={theme} data-glass={pv('glass', 'clear')} data-motion={pv('reduce_motion', 'false') === 'true' ? 'reduced' : 'full'} data-contrast={pv('contrast', 'normal')} style:--ac={ac || undefined} style:--ac2={ac ? `color-mix(in srgb, ${ac} 55%, #fff)` : undefined} style="--ts:{pv('text_scale', '1')}">
    <div class="wall">
      {#if wall !== 'plain'}{#key wallScene + th.pal.join('')}<Wallpaper scene={wallScene} pal={th.pal} still={pv('reduce_motion', 'false') === 'true' || app.running.length > 0 || !!app.intro} />{/key}{/if}
      <div class="wallshade"></div>
    </div>
    <div class="blobs"><i></i><i></i><i></i></div>
    <Fx mode={app.intro ? 'off' : activeFx()} settle={pv('snow_settle', 'true') === 'true'} />

    {#if app.ready && !app.intro}
      <main>
       {#key app.tab + (app.detailFor ? 'd' : '')}
       <div class="pgw" in:fly={{ y: 18, duration: 480, easing: cubicOut }}>
        {#if app.detailFor}<GamePage />
        {:else if app.tab === 'home'}<Home />
        {:else if app.tab === 'library'}<Library />
        {:else if app.tab === 'minecraft'}<Minecraft />
        {:else if app.tab === 'modrinth'}<Modrinth />
        {:else if app.tab === 'media'}<Media />
        {:else if app.tab === 'captures'}<Captures />
        {:else if app.tab === 'store'}<Store />
        {:else}<Home />{/if}
       </div>
       {/key}
      </main>
      <TopBar />
      {#if hasOv('control')}<ControlCenter />{/if}
      {#if hasOv('settings')}<Settings />{/if}
      {#if hasOv('news')}<News />{/if}
      {#if hasOv('wiki')}<GameWiki />{/if}
      {#if hasOv('storefind')}<StoreFind />{/if}
      {#if hasOv('look') && app.pic}<LookPicker />{/if}
      {#if hasOv('find')}<Find />{/if}
      {#if hasOv('scan')}<Scan />{/if}
      {#if hasOv('analyze')}<Analyze />{/if}
      {#if hasOv('storeitem')}<StoreItem />{/if}
      {#if hasOv('approve')}<Approve />{/if}
      {#if hasOv('who')}<Who />{/if}
      {#if hasOv('launch')}<Launch />{/if}
      {#if hasOv('guide')}<Guide />{/if}
      {#if hasOv('padoff')}<Notices kind="padoff" />{/if}
      {#if hasOv('crash')}<Notices kind="crash" />{/if}
      {#if hasOv('signin')}<Notices kind="signin" />{/if}
      {#if hasOv('padtest')}<PadTest />{/if}
      {#if hasOv('phone')}<Phone />{/if}
      {#if hasOv('network')}<Network />{/if}
      {#if hasOv('bluetooth')}<Bluetooth />{/if}
      {#if hasOv('voice')}<Voice />{/if}
      {#if hasOv('remap')}<Remap />{/if}
      {#if hasOv('buttons')}<ButtonOverview />{/if}
      {#if hasOv('bhelper')}<ButtonHelper />{/if}
      {#if hasOv('padjoin')}<PadJoin />{/if}
      {#if hasOv('trophies')}<TrophyRoom />{/if}
      {#if hasOv('updnote')}<UpdateNote />{/if}
      {#if hasOv('weather')}<WeatherPanel />{/if}
      {#if hasOv('downloads')}<Downloads />{/if}
      <Hud />
      <PromptBridge />
      {#if askReports}<Reports ask onclose={() => (askReports = false)} />{/if}
      <Toasts />
      <ScanBar />
      {#if app.upd === 'installing'}<UpdateScreen mode="out" />{/if}
      {#if back}<UpdateScreen mode="back" ondone={() => { back = false; afterStart() }} />{/if}
    {/if}
    <!-- outside the block above: that one waits until the start video is over -->
    {#if app.intro}<Startup mode={app.intro} ondone={afterStart} />{/if}
    <div class="grain"></div>
  </div>
</div>

<style>
  .frame { position: absolute; width: 1920px; height: 1080px; transform-origin: 0 0; }
  .stage { position: absolute; inset: 0; overflow: hidden; background: var(--bg0); }
  .wall { position: absolute; inset: 0; filter: saturate(1.05); }
  .wallshade { position: absolute; inset: 0; background: radial-gradient(120% 90% at 50% 20%, rgba(4, 5, 9, 0.2), rgba(4, 5, 9, 0.78)); }
  main { position: absolute; inset: 0; }
  .pgw { position: absolute; inset: 0; }
  .grain { position: absolute; inset: 0; pointer-events: none; z-index: 99; opacity: 0.05; background-image: url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='200' height='200'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='.9' numOctaves='2' stitchTiles='stitch'/><feColorMatrix values='0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0 0 0 1 0'/></filter><rect width='200' height='200' filter='url(%23n)'/></svg>"); mix-blend-mode: overlay; }
</style>
