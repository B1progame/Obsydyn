<script lang="ts">
  import TextCaret from './TextCaret.svelte'
  import Icon from './Icon.svelte'
  import { sfx, SOUND_PACKS } from './sfx'
  import { playStartup } from './jingle'
  import { sentenceCount } from './sentences'
  import Row from './Row.svelte'
  import RahmenRows from './RahmenRows.svelte'
  import FamilyAccounts from './FamilyAccounts.svelte'
  import OnlineAccount from './OnlineAccount.svelte'
  import ManageOnline from './ManageOnline.svelte'
  import WeekLimits, { switchWeek } from './WeekLimits.svelte'
  import BedtimeWeek, { switchBed } from './BedtimeWeek.svelte'
  import { openHistory } from './playhist.svelte'
  import { isAdmin, acct, nameOf } from './roles.svelte'
  import AdBlock from './AdBlock.svelte'
  import Reports from './Reports.svelte'
  import Credits from './Credits.svelte'
  import { SUPPORT_URL } from './catalog'
  import UpdateExtras from './UpdateExtras.svelte'
  import VersionInfo from './VersionInfo.svelte'
  import ExtrasTools from './ExtrasTools.svelte'
  import RecorderSettings from './RecorderSettings.svelte'
  import ParentReports from './ParentReports.svelte'
  import LimitRecorder from './LimitRecorder.svelte'
  import StartTimes from './StartTimes.svelte'
  import Streaming from './Streaming.svelte'
  import BackupSettings from './BackupSettings.svelte'
  import { checkUpdates, installUpdate, betaOn, updMode, selfOn } from './state.svelte'
  import { desk } from './desk.svelte'
  import { appUpd, checkApps, updateApp, updateAll, appMode, forGames, updStep, updDetail, updBar } from './appupdates.svelte'
  import { app, closeOv, openOv, gs, gbool, setG, pv, pbool, setP, toast, profile, pid, srcLabel, enrichArt, applyAge, fillAges } from './state.svelte'
  import { askOwn, famSet, lockText } from './parent.svelte'
  import { COLOR_MODES } from './access.svelte'
  import LivingRoom from './LivingRoom.svelte'
  import { CATS, SET_GROUPS, SET_ORDER } from './settings-data'
  import { THEMES, THEME_IDS, WALLS, WALL_NAMES, FX_MODES, ACCENTS } from './theme'
  import NightRows from './NightRows.svelte'
  import WallRows from './WallRows.svelte'
  import { netName, walls } from './wallnet.svelte'
  import Rooms from './Rooms.svelte'
  import StorageDrive from './StorageDrive.svelte'
  import CloudSaves from './CloudSaves.svelte'
  import { gb as storageGb } from './storage-calc'
  import { api, type StorageOverview, type DisplayInfo, type AudioInfo, type Mode, type UpscaleCaps, type SteamAccount, type PadBt } from './api'
  import Pin from './Pin.svelte'
  import AskText from './AskText.svelte'
  let tokArm = $state(false)
  import AvatarPicker from './AvatarPicker.svelte'
  import XboxSignIn from './XboxSignIn.svelte'
  import Avatar from './Avatar.svelte'
  import { trophyAccounts, loadTrophies } from './trophies.svelte'
  import { pads, net, watchDevices } from './devices.svelte'
  import { fx } from './padfx.svelte'
  import { changes, globalLayout } from './remap'
  import { LANG_CHOICES, LANG_INFO, setLanguage, tr, tf, raw } from './lang.svelte'
  import { city, weatherOn } from './weather.svelte'
  import Keys from './Keys.svelte'
  import FKeys from './FKeys.svelte'
  import { backHandlers, tabHandlers, focusFirst } from './nav'
  import { pairs, opts } from './Opt'
import { btModeOf } from './ctlfx'
  import { t } from './i18n'
  import { st as startSt, handheld as handheldOn } from './start.svelte'
  import { MUSIC_PACKS } from './music'

  const cat = $derived(app.settingsCat)
  // Obsydyn itself (updates and extras) belongs to the PC admin
  const ADMIN_ONLY = ['updates', 'extras']
  // search and the "Advanced" fold-outs: a search shows every row it finds, also the hidden ones
  let q = $state('')
  let searching = $state(false)
  let adv = $state<Record<string, boolean>>({})
  let paneEl = $state<HTMLElement | null>(null)
  const qn = $derived(q.trim().toLowerCase())
  const CATBY = Object.fromEntries(CATS.map(c => [c.id, c])) as Record<string, (typeof CATS)[number]>
  // also by the names of rows inside, in the app's language
  const rowNames = (id: string) => ((CATBY[id] as { rows?: readonly string[] }).rows ?? []).map(r => tr(r)).join(' ')
  const catHit = (id: string) => !qn || (t(CATBY[id].key) + ' ' + CATBY[id].kw + ' ' + rowNames(id)).toLowerCase().includes(qn)
  const anyHit = $derived(SET_ORDER.some(catHit))
  $effect(() => { if (qn && !catHit(app.settingsCat) && anyHit) app.settingsCat = SET_ORDER.find(catHit) ?? app.settingsCat })
  $effect(() => {
    if (!paneEl) return
    const el = paneEl
    const run = () => {
      const own = qn && t(CATBY[app.settingsCat]?.key ?? '').toLowerCase().includes(qn)
      const kids = (Array.from(el.children) as HTMLElement[]).filter(c => !c.classList.contains('ph'))
      const hit = (c: HTMLElement) => (c.textContent ?? '').toLowerCase().includes(qn)
      // a category found by a keyword only (no row says it) shows all its rows, not an empty page
      const some = kids.some(hit)
      for (const c of kids) c.style.display = qn && !own && some && !hit(c) ? 'none' : ''
    }
    run()
    const mo = new MutationObserver(run)
    mo.observe(el, { childList: true, subtree: true, characterData: true })
    return () => mo.disconnect()
  })
  // a new category starts at its top, not where the last one was scrolled to
  $effect(() => { app.settingsCat; if (paneEl) paneEl.scrollTop = 0 })
  type Ask = { title: string; desc?: string; value: string; placeholder?: string; secret?: boolean; qr?: string; save: (v: string) => void }
  let ovStatus = $state({ state: 'off', message: '', found: 0, ms: 0 })
  $effect(() => {
    if (app.settingsCat !== 'controllers' || !gbool('prompt_overlay', false)) return
    let alive = true
    const tick = () => api.promptOverlayStatus().then(s => { if (alive) ovStatus = s }).catch(() => {})
    tick(); const t = setInterval(tick, 1500)
    return () => { alive = false; clearInterval(t) }
  })
  let ask = $state<Ask | null>(null)
  let apiSt = $state<{ mode: string; port: number; token: string; url: string; guarded?: boolean; young?: boolean }>({ mode: 'off', port: 47810, token: '', url: '' })
  // where a child profile exists the parent PIN shows and changes the API; kept only while this page is open
  let apiPin: string | undefined
  $effect(() => { if (cat === 'pc') { apiPin = undefined; api.apiGet().then(a => (apiSt = a)).catch(() => {}) } })
  async function apiParent() {
    if (!apiSt.guarded || apiPin !== undefined) return true
    const p = await (await import('./parent.svelte')).askParent('Parent PIN')
    if (p !== null) apiPin = p || undefined
    return p !== null
  }
  async function apiShow() { if (await apiParent()) try { apiSt = await api.apiGet(apiPin) } catch (e) { toast(tr(String(e))) } }
  async function apiMode(m: string) { if (m !== 'off' && !(await apiParent())) return; try { apiSt = await api.apiSet(m, apiPin) } catch (e) { toast(tr(String(e))) } }
  let picking = $state(false)
  let xbox = $state({ ready: false, tag: '', open: false })
  // what upscaling this PC can use: only that is offered
  let caps = $state<UpscaleCaps | null>(null)
  $effect(() => { if (cat === 'display' && !caps) api.upscaleCaps().then(c => (caps = c)).catch(() => {}) })
  function upDesc(v: string) {
    const gpu = caps?.gpu ? caps.gpu + '. ' : ''
    if (v === 'dlss') return gpu + tr(app.platform === 'linux' ? 'Games Obsydyn starts get what DLSS needs and its newest version. Choose DLSS in the game.' : 'Choose DLSS in the game itself; it then looks and runs better than other upscaling.')
    if (v === 'fsr') return gpu + tr('Games Obsydyn starts through Proton are upscaled with FSR when they run below your screen size.')
    if (v === 'lossless') return gpu + tr(app.platform === 'linux' ? 'Games Obsydyn starts get frame generation from lsfg-vk.' : 'Lossless Scaling starts with your game and scales it once it is in front. It needs windowed or borderless mode. Its maker cannot promise that every game with anti-cheat accepts it.')
    return gpu + tr('Only what this PC supports is offered.')
  }
  let epic = $state({ name: '', busy: false })
  let gog = $state({ name: '', busy: false, galaxy: false })
  let steamAcc = $state<SteamAccount[]>([])
  const steamOpts = $derived([{ v: '', l: tr('Whatever Steam is signed in as') }, ...steamAcc.filter(a => a.remembered).map(a => ({ v: a.account, l: a.persona === a.account ? a.account : `${a.persona} (${a.account})` }))])
  // GOG's own sign-in page opens in a window; when it is done the account's name comes back
  $effect(() => {
    let off = () => {}
    api.onGog(async (name, error) => {
      gog.busy = false
      if (!name) { toast('GOG sign-in did not work: ' + error); return }
      gog.name = name; await setG('trocache:gog', ''); loadTrophies(true); toast(`Signed in to GOG as ${name}`)
    }).then(f => (off = f))
    return () => off()
  })
  async function gogIn() { try { gog.busy = true; await api.gogSignin() } catch (e) { gog.busy = false; toast(String(e)) } }
  async function gogOut() { await api.gogSignout(); gog.name = ''; await setG('trocache:gog', ''); loadTrophies(true); toast('Signed out of GOG') }
  $effect(() => {
    if (cat !== 'accounts') return
    api.xboxReady(gs('xbox_client_id')).then(r => (xbox.ready = r)).catch(() => {})
    api.gogAccount().then(a => (gog.name = a ?? '')).catch(() => {})
    api.gogGalaxy().then(r => (gog.galaxy = r)).catch(() => {})
    api.steamAccounts().then(a => (steamAcc = a)).catch(() => {})
    api.xboxAccount().then(a => (xbox.tag = a ?? '')).catch(() => {})
    api.epicAccount().then(a => (epic.name = a ?? '')).catch(() => {})
  })
  // Epic's own sign-in page opens in a window; when it is done the account's name comes back
  $effect(() => {
    let off = () => {}
    api.onEpic(async (name, error) => {
      epic.busy = false
      if (!name) { toast('Epic sign-in did not work: ' + error); return }
      epic.name = name; await setG('trocache:epic', ''); loadTrophies(true); toast(`Signed in to Epic as ${name}`)
    }).then(f => (off = f))
    return () => off()
  })
  async function epicIn() { try { epic.busy = true; await api.epicSignin() } catch (e) { epic.busy = false; toast(String(e)) } }
  async function epicOut() { await api.epicSignout(); epic.name = ''; await setG('trocache:epic', ''); loadTrophies(true); toast('Signed out of Epic') }
  async function xboxOut() { await api.xboxSignout(); xbox.tag = ''; await setG('trocache:xbox', ''); loadTrophies(true); toast('Signed out of Xbox') }
  function renameMe() {
    const p = profile(); if (!p || p.id == null) return
    const id = p.id
    ask = { title: 'Your name', desc: 'Shown on the profile picker and the top bar', value: p.name, placeholder: 'Name', save: async v => {
      const n = v.trim(); if (!n) { toast('A name needs at least one letter'); return }
      try { await api.renameProfile(id, n); p.name = n; toast('Name saved') } catch (e) { toast(String(e)) }
    } }
  }
  const saved = (k: string) => async (v: string) => { await setG(k, v); await setG('trocache:' + (k === 'xbl_key' ? 'xbox' : 'retro'), ''); loadTrophies(true); toast(v ? 'Saved. Trophies are being read.' : 'Removed') }
  const num = (k: string, d: number) => parseFloat(pv(k, String(d)))
  const P = (k: string) => (v: any) => setP(k, String(v))
  /** a family setting: with a parent PIN set up, it asks for it first */
  const F = (k: string) => async (v: any) => { if (await famSet(pid(), k, String(v))) applyAge() }
  const G = (k: string) => (v: any) => setG(k, String(v))
  const cap = (s: string) => s[0].toUpperCase() + s.slice(1)

  $effect(watchDevices)
  // a Bluetooth PlayStation pad in the enhanced report may not be seen by games until it reconnects
  let btst = $state<PadBt>({ bt: false, enhanced: false, full: false, known: false })
  $effect(() => {
    if (!hasPs && pads.list.length) return
    const ask = () => api.padBtStatus().then(s => (btst = s)).catch(() => {})
    ask(); const t = setInterval(ask, 3000)
    return () => clearInterval(t)
  })
  const btMode = $derived(btModeOf(app.platform === 'linux'))
  const btReset = () => api.padBtReset().then(m => toast(tr(m)), m => toast(tr(String(m)), 7000))
  const hasPs = $derived(pads.list.some(p => /054c|dualsense|dualshock|wireless controller|playstation/i.test(p.name)))
  const battText = (b: { pct: number | null; charging: boolean; wired: boolean }) => (b.wired ? tr('Wired') : (b.charging ? tf('{0}%, charging', b.pct ?? '?') : (b.pct ?? '?') + '%'))
  const full = $derived(profile()?.kind.kind === 'full')

  // Storage shows an overview here (drives and the biggest games); the button row opens the full window
  let sto = $state<StorageOverview | null>(null)
  $effect(() => {
    if (app.settingsCat !== 'storage') return
    const load = () => api.storageOverview().then(v => (sto = v)).catch(() => {})
    load(); api.storageScan(false).catch(() => {})
    const iv = setInterval(() => { if (sto?.scanning || sto?.games.some(g => g.counting)) load() }, 2000)
    return () => { clearInterval(iv); api.storageCancel().catch(() => {}) }
  })
  function pickCat(id: string) { app.settingsCat = id }
  // the small sheets inside Settings have the focus while they are open, and Back closes only them
  $effect(() => { if (searching || keyEdit || pinPad) setTimeout(() => focusFirst(), 60) })
  function back() {
    if (searching || keyEdit || pinPad) {
      const from = searching ? '.st .sfield' : '.cat.on'
      searching = keyEdit = pinPad = false
      setTimeout(() => (document.querySelector(from) as HTMLElement | null)?.focus(), 60)
      return
    }
    const a = document.activeElement as HTMLElement | null
    if (a?.closest('[data-col="pane"]')) { (document.querySelector('.cat.on') as HTMLElement | null)?.focus(); return }
    closeOv('settings')
  }
  $effect(() => { backHandlers.settings = back; tabHandlers.settings = (d) => { const list = SET_ORDER.filter(catHit); if (!list.length) return; const i = list.indexOf(app.settingsCat); app.settingsCat = list[(i + d + list.length) % list.length] }; return () => { delete backHandlers.settings; delete tabHandlers.settings } })
  // Wake on LAN: PCs the person added, woken with one press
  type Wol = { name: string; mac: string }
  const wolList = (): Wol[] => { try { return JSON.parse(gs('wol_pcs', '[]')) } catch { return [] } }
  async function wake(w: Wol) { try { await api.wolSend(w.mac); toast(`Sent the wake signal to ${w.name}`) } catch (e) { toast(String(e)) } }
  function addWol() {
    ask = { title: 'MAC address of the PC', desc: 'Like AA:BB:CC:DD:EE:FF. On the other PC: Settings, Network, the adapter, Physical address.', value: '', placeholder: 'AA:BB:CC:DD:EE:FF', save: async v => {
      const mac = String(v).trim().toUpperCase().replace(/[-.]/g, ':')
      if (!/^([0-9A-F]{2}:){5}[0-9A-F]{2}$/.test(mac)) { toast('That is not a MAC address'); return }
      const l = wolList().filter(x => x.mac !== mac)
      await setG('wol_pcs', JSON.stringify([...l, { name: 'PC ' + (l.length + 1), mac }]))
      toast('PC added')
    } }
  }
  async function dropWol() { const l = wolList(); l.pop(); await setG('wol_pcs', JSON.stringify(l)); toast('Removed') }
  async function saveLog() {
    try { const n = await api.saveSupportLog(app.notes.map(x => new Date(x.at).toISOString() + ' ' + x.text).join('\n')); toast(`Saved ${n}. The folder is open.`, 6000) } catch (e) { toast(String(e)) }
  }
  let gm = $state({ on: false, can_add: false })
  api.gameMode().then(v => (gm = v ?? gm)).catch(() => {})
  async function autostart(v: unknown) {
    try { await api.setAutostart(!!v) } catch (e) { toast(String(e), 7000); return }
    await setG('autostart', String(v)); toast(v ? 'Obsydyn starts with the system' : 'Autostart off')
  }
  async function homekey(v: unknown) { await setG('homekey', String(v)); await api.setHomeKey(!!v); toast(v ? 'The Windows key now opens Obsydyn' : 'Windows key is back to normal') }
  async function eschold(v: unknown) { await setG('esc_hold', String(v)); await api.setEscHold(!!v); toast(v ? 'Hold Esc for 3 seconds opens the control center in a game' : 'Holding Esc no longer opens the control center') }
  async function fullscreen(v: unknown) { await setG('fullscreen', String(v)); await api.setFullscreen(!!v) }
  async function lang(v: string) { await setG('lang', v); await setLanguage(v); app.lang = v }
  let keyEdit = $state(false)
  let reports = $state(false)
  let credits = $state(false)
  let keyVal = $state('')
  let artBusy = $state(false)
  async function saveKey() {
    keyEdit = false; await setG('sgdb_key', keyVal.trim())
    if (!keyVal.trim()) { toast('Artwork key removed'); return }
    artBusy = true; toast('Fetching artwork from SteamGridDB'); const n = await enrichArt(true); artBusy = false
    toast(n ? `Artwork for ${n} games` : 'No new artwork found')
  }
  const HOURS = pairs(Array.from({ length: 24 }, (_, h) => { const t = String(h).padStart(2, '0') + ':00'; return [t, t] as [string, string] }))
  let pinPad = $state(false)
  let legacy = $state<string | null>(null)
  $effect(() => { api.updateLegacy().then(p => (legacy = p)).catch(() => {}) })
  $effect(() => { if (cat === 'updates' && appUpd.list === null) checkApps() })
  // yt-dlp for YouTube trailers
  let ytdlp = $state<string | null>(null)
  let ytBusy = $state(false)
  $effect(() => { api.ytDlpStatus().then(p => (ytdlp = p)).catch(() => {}) })
  async function getYtDlp() {
    if (ytdlp || ytBusy) return
    ytBusy = true
    try { ytdlp = await api.ytDlpInstall(); toast('yt-dlp is ready: trailers can come from YouTube') } catch (e) { toast('Could not download yt-dlp: ' + e) }
    ytBusy = false
  }
  async function setPin(v: unknown) {
    const p = profile(); if (!p) return
    if (v) { pinPad = true; return }
    const cur = await askOwn(p.id!, 'Enter the current PIN')
    if (cur === null) return
    const r = await api.pinSet(p.id!, '', cur)
    if (!r.ok) { toast(lockText(r) || 'Wrong PIN'); return }
    p.pin = null; toast('PIN removed')
  }
  async function savePin(pin: string) {
    const p = profile(); pinPad = false; if (!p) return
    const r = await api.pinSet(p.id!, pin)
    if (!r.ok) { toast(lockText(r) || 'Wrong PIN'); return }
    p.pin = 'set'; toast('PIN set')
    setTimeout(() => focusFirst('[data-pane] [data-f]'), 60)
  }

  // real screen and sound, read from the system when the page opens
  let disp = $state<DisplayInfo | null>(null)
  let aud = $state<AudioInfo | null>(null)
  let pending = $state<{ old: Mode; now: Mode; left: number } | null>(null)
  let tick: ReturnType<typeof setInterval> | undefined
  $effect(() => {
    if (cat === 'display' && !disp) api.displayInfo().then(d => (disp = d)).catch(() => {})
    if (cat === 'sound' && !aud) api.audioInfo().then(a => (aud = a)).catch(() => {})
  })
  const label = (m: Mode) => `${m.w} x ${m.h}`
  const sizes = $derived([...new Map((disp?.modes ?? []).map(m => [`${m.w}x${m.h}`, m])).values()])
  const rates = $derived((disp?.modes ?? []).filter(m => disp?.current && m.w === disp.current.w && m.h === disp.current.h).map(m => m.hz))
  async function tryMode(m: Mode) {
    if (!disp?.current) return
    const old = pending?.old ?? disp.current
    try { await api.setDisplayMode(m, false) } catch (e) { toast(String(e)); return }
    disp.current = m
    clearInterval(tick)
    pending = { old, now: m, left: 15 }
    tick = setInterval(async () => {
      if (!pending) return clearInterval(tick)
      if (--pending.left <= 0) { clearInterval(tick); const o = pending.old; pending = null; await api.setDisplayMode(o, true).catch(() => {}); if (disp) disp.current = o; toast('Screen switched back') }
    }, 1000)
  }
  async function keepMode() { if (!pending) return; clearInterval(tick); const m = pending.now; pending = null; try { await api.setDisplayMode(m, true) } catch (e) { toast(String(e)); return } toast(`Kept ${label(m)} at ${m.hz} Hz`) }
  function pickSize(v: string) {
    const [w, h] = v.split('x').map(Number); const hz = disp?.current?.hz ?? 60
    const list = (disp?.modes ?? []).filter(m => m.w === w && m.h === h)
    tryMode(list.find(m => m.hz === hz) ?? list.sort((a, b) => b.hz - a.hz)[0])
  }
  let volT: ReturnType<typeof setTimeout> | undefined
  function sysVol(v: number) { if (!aud) return; aud.volume = v; clearTimeout(volT); volT = setTimeout(() => api.setVolume(v).catch(() => {}), 60) }
  async function output(id: string) { await api.setAudioOutput(id).catch(e => toast(String(e))); aud = await api.audioInfo() }
  /** The first lines of release notes, without Markdown marks. */
  const notesLine = (n: string) => n.replace(/[#*_`>]/g, '').split(/\r?\n/).map(l => l.trim()).filter(Boolean).slice(0, 2).join(' · ').slice(0, 160) || 'A newer version is ready'
  const updText = $derived(app.upd === 'checking' ? 'Checking…' : app.upd === 'installing' ? 'Downloading…' : app.upd === 'current' ? 'Up to date' : app.upd === 'error' ? 'Could not check' : '')
  let first = true
  $effect(() => { cat; if (first) { first = false; return } })
</script>

<div class="st" data-ov>
  {#if keyEdit}
    <div class="pinov lg-scrim"><div class="keybox lg" data-ov>
      <div class="h2">SteamGridDB key</div>
      <p class="muted">Free: sign in at steamgriddb.com, open Preferences, API, and copy the key. Paste it here with Ctrl+V.</p>
      <div class="kfield lg-field"><TextCaret value={keyVal ? keyVal.replace(/.(?=.{4})/g, '•') : ''} placeholder="Paste or type the key" /></div>
      <div class="kacts">
        <button class="lg-pill sm pri" data-f data-default onclick={saveKey}><Icon name="check" size={22} />Save</button>
        <button class="lg-pill sm" data-f onclick={() => api.openUrl('https://www.steamgriddb.com/profile/preferences/api')}><Icon name="external" size={22} />Get a free key</button>
        {#if keyVal}<button class="lg-pill sm" data-f onclick={() => (keyVal = '')}>Clear</button>{/if}
        <button class="lg-pill sm" data-f onclick={() => (keyEdit = false)}>Cancel</button>
      </div>
      <Keys bind:value={keyVal} onenter={saveKey} max={64} phone={false} secret />
    </div></div>
  {/if}
  {#if searching}
    <div class="pinov lg-scrim"><div class="keybox lg" data-ov>
      <div class="h2">{tr('Search settings')}</div>
      <div class="kfield lg-field"><TextCaret value={q} placeholder={tr('Type what you look for')} /></div>
      <div class="kacts">
        <button class="lg-pill sm pri" data-f data-default onclick={() => (searching = false)}><Icon name="check" size={22} />{tr('Done')}</button>
        {#if q}<button class="lg-pill sm" data-f onclick={() => (q = '')}>{tr('Clear')}</button>{/if}
      </div>
      <Keys bind:value={q} onenter={() => (searching = false)} max={40} label={tr('Search settings')} />
    </div></div>
  {/if}
  {#if pinPad}<div class="pinov lg-scrim"><div class="keybox lg" data-ov><Pin title="Choose a 4-digit PIN for {profile()?.name}" onsubmit={savePin} oncancel={() => (pinPad = false)} /></div></div>{/if}
  <div class="blob b1"></div><div class="blob b2"></div>
  <div class="shell">
    <nav class="cats" data-col="cats">
      <div class="big">{t('settings')}</div>
      <button class="sfield lg-pill quiet" class:has={!!q} data-f onclick={() => (searching = true)}><Icon name="search" size={24} /><span>{q || tr('Search settings')}</span></button>
      {#if q}<button class="sfield clearq lg-pill quiet" data-f onclick={() => (q = '')}><Icon name="x" size={22} /><span>{tr('Clear')}</span></button>{/if}
      <div class="catscroll">
        {#each SET_GROUPS as g (g.key)}
          {@const list = g.ids.filter(catHit)}
          {#if list.length}
            <div class="grp">{tr(g.key)}</div>
            {#each list as id (id)}
              {@const c = CATBY[id]}
              <button class="cat lg-pill quiet" style:--h={SET_ORDER.indexOf(id) * 27 + 205} class:on={cat === c.id} data-f data-default={cat === c.id ? '' : undefined} onclick={() => pickCat(c.id)}><span class="ci"><Icon name={c.icon} size={22} /></span>{t(c.key)}</button>
            {/each}
          {/if}
        {/each}
        {#if !anyHit}<div class="none">{tr('No setting found')}</div>{/if}
        <button class="cat close lg-pill quiet" data-f onclick={back}><span class="ci plainci"><Icon name="left" size={22} /></span>{t('close')}</button>
      </div>
    </nav>
    <div class="pane scroll" class:found={!!qn} data-pane data-col="pane" data-stay bind:this={paneEl}>
      <div class="ph">{t(CATS.find(c => c.id === cat)?.key ?? '')}</div>

      {#if ADMIN_ONLY.includes(cat) && !isAdmin(pid())}
        <div class="locked"><span class="lki"><Icon name="lock" size={34} sw={1.3} /></span><p>{tr('Only the PC admin can change this.')}</p><p class="dim">{tr('The PC admin is an adult who looks after Obsydyn on this PC. Other adults keep their own profile and data.')}</p>{#if acct.admin !== null && nameOf(acct.admin)}<p class="dim">{tf('The PC admin here is {0}. Switch to that profile with the picture at the top, then open this page again.', nameOf(acct.admin))}</p><button class="lg-pill" data-f data-default type="button" onclick={() => { closeOv('settings'); openOv('who') }}>{tr('Switch profile')}</button>{/if}</div>
      {:else if cat === 'look'}
        <div class="sub">{tr('Night')}</div>
        <Row label="Night mode" desc="In these hours Obsydyn is darker and warmer, and its sounds and music are softer." kind="toggle" on={pbool('night', false)} onchange={P('night')} />
        {#if pbool('night', false)}
          <Row label="Night from" kind="cycle" value={pv('night_from', '21:00')} options={HOURS} onchange={P('night_from')} />
          <Row label="Night until" kind="cycle" value={pv('night_to', '07:00')} options={HOURS} onchange={P('night_to')} />
        {/if}
        <NightRows full />
        <div class="sub">Theme</div>
        <div class="themes">
          {#each THEME_IDS as id}
            <button class="th lg-inset" class:on={pv('theme', 'obsidian') === id} data-f onclick={() => setP('theme', id)} style="--a:{THEMES[id].pal[1]};--b:{THEMES[id].pal[2]};--c:{THEMES[id].pal[3]}"><i></i>{THEMES[id].name}</button>
          {/each}
        </div>
        <Row label="Follow the seasons" desc="Winter, spring, summer and autumn by date" kind="toggle" on={pbool('auto_season')} onchange={P('auto_season')} />
        <Row label="Wallpaper" kind="cycle" value={pv('wall', 'theme')} options={[...WALLS.map(w => ({ v: w as string, l: WALL_NAMES[w] ?? cap(w) })), ...walls.list.filter(w => !(WALLS as readonly string[]).some(x => 'live/' + x === w.id)).map(w => ({ v: 'gh:' + w.id, l: raw(netName(w)) }))]} onchange={P('wall')} />
        <Row label="All wallpapers" desc="With a preview of each, also the ones that arrived later." kind="button" value="Browse" onclick={() => openOv('wallpick')} />
        <Row label="Get new wallpapers by itself" desc="Every two hours from Obsydyn's page on GitHub, never while a game runs." kind="toggle" value={pv('wall_net', 'true')} onchange={P('wall_net')} />
        <WallRows />
        {#if pv('wall', 'theme') === 'theme'}<Row label="Soft light" desc="Slow glowing light behind Home, Media and Store, in your accent or the colors of the game in focus" kind="toggle" on={pv('lightfield', 'on') !== 'off'} onchange={(v) => setP('lightfield', v ? 'on' : 'off')} />{/if}
        <div class="sub">Accent colour</div>
        <div class="swatches">{#each ACCENTS as a}<button class="swc" class:on={pv('accent', 'theme') === a.id} data-f style:background={a.c || 'conic-gradient(#7aa2ff,#b69cff,#ff8fb1,#ffb454,#5eead4,#7aa2ff)'} aria-label={a.id} onclick={() => setP('accent', a.id)}></button>{/each}</div>
        <Row label="Glass style" kind="cycle" value={pv('glass', 'clear')} options={pairs([['clear', 'Clear glass'], ['frosted', 'Frosted'], ['tinted', 'Tinted']])} onchange={P('glass')} />
        <div class="sub">On Home</div>
        <Row label="Weather" desc="The real weather in your city. Data by Open-Meteo.com" kind="toggle" on={weatherOn()} onchange={G('wx_on')} />
        {#if weatherOn()}
          <Row label="City" kind="button" value={city()?.name ?? 'Choose'} onclick={() => openOv('weather')} />
          <Row label="Temperature" kind="cycle" value={gs('wx_unit', 'auto')} options={pairs([['auto', 'As in your region'], ['c', 'Celsius'], ['f', 'Fahrenheit']])} onchange={G('wx_unit')} />
        {/if}
        <Row label="Game background" desc="Behind the selected game on Home. Trailers start after a moment, muted." kind="cycle" value={pv('bg_motion', 'drift')} options={pairs([['still', 'Still'], ['drift', 'Slow motion'], ['trailer', 'Trailer'], ['scene', 'Living scene']])} onchange={P('bg_motion')} />
        {#if pv('bg_motion', 'drift') === 'trailer'}
          <Row label="Trailers from" desc="Steam's trailer, or YouTube for games Steam has none for (and for every game, if you pick YouTube first)." kind="cycle" value={pv('trailer_src', 'steam')} options={pairs([['steam', 'Steam, then YouTube'], ['youtube', 'YouTube, then Steam']])} onchange={P('trailer_src')} />
          <Row label="YouTube trailers" desc={ytdlp ? 'yt-dlp is ready. It finds the trailer on YouTube when a game is selected.' : 'Needs yt-dlp, a free tool that finds the video. Obsydyn downloads the official release from GitHub.'} kind="button" value={ytdlp ? 'Ready' : ytBusy ? 'Downloading…' : 'Get yt-dlp'} disabled={!!ytdlp || ytBusy} onclick={getYtDlp} />
        {/if}
        <Row label="Sentence of the day" desc={tf('A short, friendly sentence under your name. {0} on this PC; new ones arrive once a day.', sentenceCount())} kind="cycle" value={pv('sentence', 'day')} options={pairs([['day', 'A new one every day'], ['start', 'A new one at every start'], ['off', 'Off']])} onchange={P('sentence')} />
        <Row label="Top row length" desc="Games shown in your top row on Home" kind="cycle" value={pv('top_row', '9')} options={opts('5', '7', '9', '12', '15')} onchange={P('top_row')} />
        <div class="sub">Screensaver</div>
        <RahmenRows />
        <div class="sub">Accessibility</div>
        <Row label="Text size" kind="cycle" value={pv('text_scale', '1')} options={pairs([['0.9', 'Small'], ['1', 'Normal'], ['1.2', 'Large'], ['1.4', 'Extra large']])} onchange={P('text_scale')} />
        <Row label="High contrast" kind="toggle" on={pv('contrast', 'normal') === 'high'} onchange={(v) => setP('contrast', v ? 'high' : 'normal')} />
        <Row label="Reduce effects" desc="Solid panels instead of frosted glass. Smoother on weak graphics. Auto switches it on for software graphics or when the screen runs slowly." kind="cycle" value={pv('reduce_fx', 'auto')} options={pairs([['auto', 'Auto'], ['on', 'On'], ['off', 'Off']])} onchange={P('reduce_fx')} />
        <Row label="Reduce motion" desc="Calmer transitions and no moving background" kind="toggle" on={pbool('reduce_motion')} onchange={P('reduce_motion')} />
        <Row label="Colour vision" desc="Accent and status colours that stay apart for protanopia, deuteranopia or tritanopia." kind="cycle" value={pv('cvd', 'off')} options={COLOR_MODES} onchange={P('cvd')} />
        <Row label="Large text" desc="One step for everything: bigger text and bigger buttons." kind="toggle" on={parseFloat(pv('text_scale', '1')) >= 1.2} onchange={(v) => setP('text_scale', v ? '1.4' : '1')} />
        <Row label="Read aloud" desc="Speaks what is selected. Uses the voice of this system." kind="toggle" on={pbool('read_aloud')} onchange={P('read_aloud')} />
        <Row label="Advanced" desc="Settings most people never need" kind="toggle" on={adv['look'] ?? false} onchange={v => (adv['look'] = !!v)} />
        {#if adv['look'] || q}
        <Row label="Rotate trailers on Home" desc="After a trailer ends and you have not touched anything for 10 seconds, Home shows the trailers or art of up to 10 other games. Any input stops it." kind="toggle" on={pbool('rotate_trailers')} onchange={P('rotate_trailers')} />
        <Row label="Music of the highlighted game" desc="Plays the game's own music quietly while it is highlighted on Home: from your soundtrack folder, or the sound of its Steam trailer. The calm music waits meanwhile." kind="toggle" on={pv('game_music', 'off') === 'on'} onchange={(v: any) => setP('game_music', v ? 'on' : 'off')} />
        {#if pv('game_music', 'off') === 'on'}
          <Row label="Soundtrack folder" desc="Folders named like the game, each with its music files (mp3, ogg, wav, flac, m4a). Empty: trailer sound only." value={gs('soundtrack_dir') || 'Not set'} kind="button" onclick={() => (ask = { title: tr('Soundtrack folder'), desc: tr('The full path of the folder'), value: gs('soundtrack_dir'), placeholder: 'D:\\Music\\Game soundtracks', save: async (v: string) => { await setG('soundtrack_dir', v) } })} />
        {/if}
        <Row label="Effects" desc="Snow, petals, fireflies and more. They react to the mouse." kind="cycle" value={pv('fx', 'theme')} options={FX_MODES.map(w => ({ v: w, l: cap(w) }))} onchange={P('fx')} />
        <Row label="Snow settles on bars" desc="It builds up slowly. Wipe it with the mouse, or flick the right stick to shake it off." kind="toggle" on={pv('snow_settle', 'true') === 'true'} onchange={P('snow_settle')} />
        <div class="sub">Do not disturb</div>
        <Row label="While a game runs" desc="Holds notices, pop-ups and interface sounds while you play. Trophies still show. Time and bedtime warnings are never held." kind="toggle" on={pbool('dnd_game')} onchange={P('dnd_game')} />
        <Row label="On a schedule" desc="Holds them between two times, also past midnight." kind="toggle" on={pbool('dnd_sched')} onchange={P('dnd_sched')} />
        {#if pbool('dnd_sched')}
          <Row label="From" kind="cycle" value={pv('dnd_from', '22:00')} options={HOURS} onchange={P('dnd_from')} />
          <Row label="To" kind="cycle" value={pv('dnd_to', '07:00')} options={HOURS} onchange={P('dnd_to')} />
        {/if}
        <Row label="Do not disturb now" desc="No cards over your games, not even trophies, until you switch it off." kind="toggle" on={pbool('dnd')} onchange={P('dnd')} />
        {/if}
      {:else if cat === 'sound'}
        <Row label="Volume per game" desc="Each game gets the volume it had when you last closed it; Obsydyn's volume comes back after it ends." kind="toggle" on={gs('game_volume', 'true') === 'true'} onchange={G('game_volume')} />
        {#if aud?.volume != null}<Row label="System volume" desc="The volume of this PC" kind="slider" pct={aud.volume} onchange={(v) => sysVol(Number(v))} />{/if}
        {#if aud?.outputs.length}
          <Row label="Output" kind="cycle" value={aud.outputs.find(o => o[2])?.[0] ?? ''} options={pairs(aud.outputs.map(o => [o[0], o[1]]))} onchange={(v) => output(String(v))} />
        {:else}
          <Row label="Output" desc="Speakers, TV or headphones" kind="button" value="Sound settings" onclick={() => api.openOs('sound').catch(e => toast(String(e)))} />
        {/if}
        <Row label="Obsydyn volume" desc="Music and interface sounds" kind="slider" pct={num('vol_main', 0.8)} onchange={P('vol_main')} />
        <Row label="Interface sounds" desc="Moving, selecting and opening. Never random pitch." kind="slider" pct={num('vol_ui', 0.6)} onchange={P('vol_ui')} />
        <Row label="Notification sounds" kind="slider" pct={num('vol_note', 0.5)} onchange={P('vol_note')} />
        <Row label="Background music" desc="Calm music made live. It pauses while a game is running." kind="cycle" value={pv('music_pack', 'aurora')} options={pairs(MUSIC_PACKS.map(p => [p[0], p[1]]))} onchange={P('music_pack')} />
        <Row label="Music volume" kind="slider" pct={num('vol_music', 0.35)} onchange={P('vol_music')} />
        <Row label="Sound pack" desc="How the menus sound. Each choice plays once so you can hear it." kind="cycle" value={pv('sound_pack', 'soft')} options={pairs(SOUND_PACKS)} onchange={async v => { await setP('sound_pack', String(v)); sfx('open') }} />
        <Row label="Startup sound" desc="A short, calm sound when Obsydyn starts, together with the start animation. Needs the start animation on." kind="toggle" on={gbool('startup_sound', true)} onchange={async v => { await setG('startup_sound', String(v)); if (v) playStartup() }} />

      {:else if cat === 'controllers'}
        <Row label="Hold [a] to confirm" desc="On the controller, [a] has to be held this long, so nothing starts by accident. For this profile; mouse and keyboard stay as they are." kind="cycle" value={pv('hold_ms', '0')} options={pairs([['0', 'Off'], ['300', '0.3 seconds'], ['600', '0.6 seconds'], ['1000', '1 second']])} onchange={P('hold_ms')} />
        {#each pads.list as p, i (p.index)}<Row label={p.name} desc="Connected" value="Player {i + 1}" />{:else}<Row label="No controller connected" desc={btst.locked ? 'A controller is connected, but Obsydyn has no permission to open it.' : 'Connect one with a cable or over Bluetooth, then press a button on it'} />{/each}
        <Row label="Test buttons" desc="See every button, stick and trigger live, and try the rumble" kind="button" value="Open test" onclick={() => openOv('padtest')} />
        <Row label="Use a phone as a controller" desc="Scan a code with the phone's camera. Sideways it is a full controller, upright a remote with a keyboard." kind="button" value="Connect" onclick={() => openOv('phone')} />
        <Row label="Button style" desc="Which buttons games should show. Each game can have its own on its game page. Automatic follows the controller you hold." kind="cycle" value={gs('buttons', 'auto')} options={pairs([['auto', 'Automatic'], ['xbox', 'Xbox'], ['playstation', 'PlayStation'], ['nintendo', 'Nintendo']])} onchange={G('buttons')} />
        <Row label="Set button style automatically for all games" desc="Before a game starts, Obsydyn sets its button style where the game has a safe setting for it. Games with anti-cheat or online play are never touched." kind="toggle" on={gbool('buttons_auto', true)} onchange={G('buttons_auto')} />
        <Row label="Button style for your games" desc="Every game checked: which Obsydyn sets, which pick themselves, and which Steam Input can do" kind="button" value="Open" onclick={() => openOv('buttons')} />
        {#each fx.batteries as b (b.id)}<Row label={b.name} desc="Battery" value={battText(b)} />{/each}
        <Row label="Vibration" desc="Rumble from Obsydyn: the test, warnings, and a game's rumble that is passed on through a remap" kind="toggle" on={pbool('haptics', true)} onchange={P('haptics')} />
        <Row label="Low battery warning" desc="A calm notice at about 20 and again at about 10 percent, also over a running game" kind="toggle" on={pbool('low_batt', true)} onchange={P('low_batt')} />
        {#if app.platform === 'linux'}<FKeys />{/if}
        <div class="sub">Remap</div>
        <Row label="Remap buttons" desc={changes(globalLayout()).length ? app.platform === 'linux' ? `${changes(globalLayout()).length} changed. In Obsydyn, and in games Obsydyn starts.` : `${changes(globalLayout()).length} changed. In Obsydyn, and in games with ViGEmBus on Windows.` : 'Change what a button does, for you or for one game'} kind="button" value="Open" onclick={() => openOv('remap')} />
        <Row label="Hold [y] for help" desc="Hold [y] on any screen to see what the buttons do there. A short press still opens the options." kind="toggle" on={pbool('help_hold', true)} onchange={P('help_hold')} />
        <Row label="[guide] shows the bar over the game" desc="While a game runs, a short press opens the control center over it and [guide] or [b] goes back. A game that owns the whole screen cannot be covered: Obsydyn comes to the front then. Off: as before, nothing over the game." kind="toggle" on={gs('ps_game', 'bar') !== 'old'} onchange={v => setG('ps_game', v ? 'bar' : 'old')} />
        {#if hasPs}
          <div class="sub">DualSense and DualShock</div>
          <Row label="Light bar in my color" desc="The light bar shows this profile's color" kind="toggle" on={pbool('ds_light', true)} onchange={P('ds_light')} />
          <Row label="Player lights" desc="Shows which player this controller is" kind="toggle" on={pbool('ds_leds', true)} onchange={P('ds_leds')} />
          <Row label="Mute button" desc="Mutes and unmutes the microphone of this PC, and its light shows it" kind="toggle" on={pbool('ds_mute', false)} onchange={P('ds_mute')} />
          <Row label="Trigger click" desc="A soft click in L2 and R2 while Obsydyn is in front. DualSense only." kind="toggle" on={pbool('ds_click', false)} onchange={P('ds_click')} />
          <Row label="Touchpad as a mouse" desc={app.platform === 'linux' ? 'Your Linux system moves the pointer with this touchpad by itself. Where it does not, Obsydyn does it. Tap to click, two fingers scroll.' : 'Moves the pointer on the desktop and in web apps, when no game runs. Tap to click, two fingers scroll.'} kind="toggle" on={pbool('ds_mouse', false)} onchange={P('ds_mouse')} />
          {#if btst.bt}
            <Row label="Controller over Bluetooth" desc={app.platform === 'linux' ? 'Everything: light, rumble, motion and touchpad. The Linux driver already uses the full mode, so games see the controller either way.' : btMode === 'everything' ? 'Everything: light, rumble, motion and touchpad. While a game runs, a virtual controller passes your input on (needs ViGEmBus and HidHide), so games that cannot read the full mode still work. Without it, some games do not see the controller until it is switched off and on.' : 'Only buttons: Obsydyn leaves the controller alone, so every game sees it. No light color, rumble, motion or touchpad from Obsydyn.'} kind="cycle" value={btMode} options={pairs([['buttons', 'Only buttons'], ['everything', 'Everything']])} onchange={P('bt_mode')} />
            {#if app.platform !== 'linux' && btMode === 'everything'}
              <Row label="ViGEmBus and HidHide" desc="Both are free drivers from their own projects; Obsydyn never installs them by itself. Open the download page, then install and restart Obsydyn." kind="button" value="Open" onclick={() => { api.openUrl('https://github.com/nefarius/ViGEmBus/releases'); api.openUrl('https://github.com/nefarius/HidHide/releases') }} />
            {/if}
          {/if}
          {#if btst.bt && btst.enhanced}
            <Row label="Reset controller for games" desc="Disconnects the controller (it stays paired). Press the PS button afterwards to connect it again." kind="button" value="Reset" onclick={btReset} />
            <Row label="Steam and controllers in other games" desc="Steam left open keeps changing your PlayStation controller. Before a game from elsewhere starts, Obsydyn can close Steam. Steam games are not affected." kind="cycle" value={pv('steam_pads', '')} options={[{ v: '', l: tr('Ask') }, { v: 'close', l: tr('Close Steam first') }, { v: 'leave', l: tr('Leave it open') }]} onchange={v => setP('steam_pads', String(v))} />
          {/if}
        {/if}
        <Row label="Advanced" desc="Settings most people never need" kind="toggle" on={adv['controllers'] ?? false} onchange={v => (adv['controllers'] = !!v)} />
        {#if adv['controllers'] || q}
        <!-- the live overlay needs the picture of the game: Windows only -->
        {#if app.platform !== 'linux'}
        <Row label="Button overlay for every game" desc={tr('Experimental. Obsydyn watches the picture of a running game and draws the buttons of your controller over its button prompts, even in games that only show Xbox or Nintendo buttons. Nothing in the game is changed or read; it is a separate window on top. Use borderless or windowed mode.')} kind="toggle" on={gbool('prompt_overlay', false)} onchange={G('prompt_overlay')} />
        {#if gbool('prompt_overlay', false)}
          <Row label="Overlay status" desc={ovStatus.message ? tr(ovStatus.message) : ''} value={tr(ovStatus.state === 'running' ? 'Watching' : ovStatus.state === 'exclusive' ? 'Not possible' : ovStatus.state === 'error' ? 'Problem' : ovStatus.state === 'unsupported' ? 'Not available' : 'Waiting for a game')} />
        {/if}
        <Row label="Test the button overlay" desc="Shows the buttons of the controller you hold, drawn by the overlay, for a few seconds" kind="button" value="Test it" onclick={() => api.promptOverlayTest(gs('buttons', 'auto'), tr('Button overlay'), tr('These are the buttons it draws in games')).catch(e => toast(String(e)))} />
        {/if}
        <Row label="Join with a controller" desc="Press [a] or [menu] on a second controller on the Home screen to add a player, like on a console." kind="toggle" on={gbool('pad_join', true)} onchange={G('pad_join')} />
        <Row label="Couch co-op helper" desc="See every controller, give each player one and remember it per game" kind="button" value="Open" onclick={() => openOv('couch')} />
        {#if app.platform !== 'linux'}<Row label="Hold Esc for the control center" desc="During a game, holding Esc for 3 seconds opens the control center, like [guide]. A short press still goes to the game." kind="toggle" on={gbool('esc_hold', true)} onchange={eschold} />{/if}
        {/if}
      {:else if cat === 'profiles'}
        <div class="me">
          <span class="mepic"><Avatar id={profile()?.id} name={profile()?.name ?? ''} /></span>
          <div class="mewho"><div class="mename">{profile()?.name ?? ''}</div><div class="medesc">{full ? 'Full profile' : 'Guest'}, active</div></div>
        </div>
        <div class="sub">Manage my profile</div>
        <Row label="Picture" desc="120 drawn pictures, or a photo from this PC. Photos stay on this PC." kind="button" value="Change" onclick={() => (picking = true)} />
        <Row label="Name" desc={raw(profile()?.name ?? '')} kind="button" value="Rename" onclick={renameMe} />
        <Row label="Use my profile name in games" desc="Where a game or emulator has a player name setting, Obsydyn sets it to your profile name before the game starts. Games that use a store account keep the account name." kind="toggle" on={pbool('pname_use', true)} onchange={P('pname_use')} />
        <Row label="Look" desc="Theme, accent color, wallpaper and sounds belong to this profile" kind="button" value="Open" onclick={() => pickCat('look')} />
        <FamilyAccounts />
        <ManageOnline />
        <ParentReports />
        <div class="sub">Family</div>
        <Row label="PIN" desc="Asks for a PIN when this profile is chosen" kind="toggle" on={!!profile()?.pin} onchange={setPin} />
        <Row label="Daily time limit" desc="Per profile. Parent PIN can add time." kind="cycle" value={pv('limit', 'off')} options={pairs([['off', 'Off'], ['60', '1 hour'], ['120', '2 hours'], ['180', '3 hours']])} onchange={F('limit')} />
        <Row label="A time for each weekday" desc="Set a different daily time for every day, for example more on the weekend. Each day starts with the daily time above." kind="toggle" on={pbool('limit_wd')} onchange={(v) => switchWeek(!!v)} />
        {#if pbool('limit_wd')}<WeekLimits />{/if}
        <LimitRecorder />
        <Row label="Bedtime" desc="Games end for the day at this time, with a calm card 10 and 1 minutes before, so the game can save. After it, starting a game needs the parent PIN. The app keeps the time of day and today's play time, so closing Obsydyn does not reset it." kind="cycle" value={pv('bedtime', 'off')} options={pairs([['off', 'Off'], ['19:30', '19:30'], ['20:00', '20:00'], ['20:30', '20:30'], ['21:00', '21:00'], ['21:30', '21:30'], ['22:00', '22:00'], ['23:00', '23:00'], ['00:00', '00:00'], ['00:30', '00:30']])} onchange={F('bedtime')} />
        <Row label="A bedtime for each night" desc="Set a different bedtime for every night, for example later on Friday and Saturday. Each night starts with the bedtime above. A parent can free one evening." kind="toggle" on={pbool('bedtime_wd')} onchange={async (v) => { if (await switchBed(pid(), pv('bedtime', 'off'), !!v, (k, x) => { app.ps[k] = x })) applyAge() }} />
        {#if pbool('bedtime_wd')}<BedtimeWeek profile={pid()} get={(k) => pv(k, '')} put={(k, v) => famSet(pid(), k, v)} />{/if}
        <Row label="Hide games by age" desc="Family controls decide which games show up" kind="cycle" value={pv('age', 'all')} options={pairs([['all', 'Show all'], ['6', 'Up to 6'], ['12', 'Up to 12'], ['16', 'Up to 16']])} onchange={(v) => F('age')(v).then(fillAges)} />
        <Row label="Parent dashboard" desc="A week per child, extra time and games allowed above the age limit. Needs the parent PIN." kind="button" value="Open" onclick={() => { closeOv('settings'); openOv('parental') }} />
        <Row label="Play history" desc="When which game was played and for how long, with the pictures taken during it. You can delete entries and pictures." kind="button" value="Open" onclick={() => openHistory(null, 'timeline')} />
        <Row label="Compare at home" desc="See time and trophies next to the other players on this PC. Only people who allowed it show up." kind="button" value="Open" onclick={() => openHistory(null, 'compare')} />
        <Row label="Time codes" desc="Make a code that gives a child minutes for one game or any game. The child types it on the TV. Needs the parent PIN." kind="button" value="Open" onclick={() => { closeOv('settings'); openOv('kidtime') }} />
        <Row label="Enter a time code" desc="Got a code from a parent? Type it here." kind="button" value="Open" onclick={() => { closeOv('settings'); openOv('kidcode') }} />
        <Row label="Advanced" desc="Settings most people never need" kind="toggle" on={adv['profiles'] ?? false} onchange={v => (adv['profiles'] = !!v)} />
        {#if adv['profiles'] || q}
        <Row label="When the limit is reached" kind="cycle" value={pv('limit_mode', 'quit')} options={pairs([['warn', 'Warn only'], ['quit', 'Warn, then quit'], ['hard', 'Hard stop']])} onchange={F('limit_mode')} />
        <Row label="Games without an age rating" desc="Ratings (PEGI, USK, ESRB) come from the Steam store. Games outside Steam usually have none." kind="cycle" value={gs('age_unknown', 'hide')} options={pairs([['hide', 'Hide unknown'], ['allow', 'Allow unknown']])} onchange={async (v) => { if (await famSet(null, 'age_unknown', String(v))) applyAge() }} />
        <div class="sub">Sharing</div>
        <Row label="Sharing default" desc="Whether others can start the games you own" kind="cycle" value={gs('share_default', 'always_allow')} options={pairs([['always_allow', 'Always allow'], ['ask_owner', 'Ask owner (PIN)'], ['block', 'Block']])} onchange={G('share_default')} />
        <Row label="Switching profile during a game" desc="Blocked by default, because the running game belongs to the current player." kind="toggle" on={gbool('allow_switch')} onchange={G('allow_switch')} />
        <Row label="Guests" desc="Guests are temporary and removed when you are done, unless you keep them." kind="button" value="Manage" onclick={() => { closeOv('settings'); openOv('who') }} />
        <Row label="Add a profile" kind="button" value="Open" onclick={() => { closeOv('settings'); openOv('who') }} />
        <div class="sub">{tr('Profiles')}</div>
        {#each app.profiles as p (p.id)}
          <Row label={raw(p.name)} desc={tr('Removes the profile with its own data. You are asked first.')} kind="button" value={tr('Remove')} onclick={() => { app.removeAsk = p.id!; closeOv('settings'); openOv('who') }} />
        {/each}
        {/if}
      {:else if cat === 'accounts'}
        <OnlineAccount />
        <Row label="Steam" desc="One shared default account for the whole family. Protected games always go through Steam." value={gs('steam_acc', 'Shared account')} />
        <Row label="Steam games start" desc="Automatic uses Steam, except for a game that another Steam account on this PC installed. Without Steam there are no cloud saves or achievements." kind="cycle" value={gs('steamstart', '')} options={[{ v: '', l: tr('Automatic') }, { v: 'without', l: tr('Without Steam') }, { v: 'with', l: tr('With Steam') }]} onchange={v => setG('steamstart', String(v))} />
        <Row label="Personal Steam accounts" desc="Each profile can use its own Steam account. When a profile starts a Steam game and Steam is signed in as someone else, Obsydyn closes Steam, signs in the profile's account and starts Steam again. Obsydyn never sees a password." kind="toggle" on={gbool('steam_personal')} onchange={G('steam_personal')} />
        {#if gbool('steam_personal')}
        <Row label={tf('Steam account of {0}', profile()?.name ? raw(profile()!.name) : tr('this profile'))} desc={steamAcc.some(a => a.remembered) ? 'Steam remembers these accounts on this PC. Changing it needs the family PIN when one is set.' : 'Steam does not remember any account yet. Open Steam, sign in with "Remember me" ticked, then come back.'} kind="cycle" value={pv('steam_user', '')} options={steamOpts} onchange={v => setP('steam_user', String(v))} />
        <Row label="Add a Steam account" desc="Opens Steam. Sign in with &quot;Remember me&quot; ticked once, then close Steam. The account shows up in the list above." kind="button" value="Open Steam" onclick={() => { api.steamOpen().then(() => toast('Steam is opening')).catch(e => toast(String(e))); setTimeout(() => api.steamAccounts().then(a => (steamAcc = a)).catch(() => {}), 60000) }} />
        {/if}
        <Row label="Epic Games" desc={epic.name ? 'Your Epic achievements, read every 6 hours. Unofficial: Epic can change this without notice.' : 'Sign in on Epic\'s own page for your Epic achievements. Obsydyn never sees your password. Unofficial: Epic can change this without notice.'} value={epic.name ? `${epic.name}, sign out` : epic.busy ? 'Signing in...' : 'Sign in'} kind="button" onclick={() => (epic.name ? epicOut() : epicIn())} />
        <Row label="GOG" desc={gog.name ? 'Your GOG achievements, read every 6 hours' : gog.galaxy ? 'GOG Galaxy is on this PC: its achievements are read from it. Sign in on GOG\'s own page to cover the rest. Obsydyn never sees your password.' : 'Sign in on GOG\'s own page for your GOG achievements. Obsydyn never sees your password.'} value={gog.name ? `${gog.name}, sign out` : gog.busy ? 'Signing in...' : 'Sign in'} kind="button" onclick={() => (gog.name ? gogOut() : gogIn())} />
        <Row label="Steam Web API key" desc="For your friends and what they play. steamcommunity.com/dev/apikey, any domain name works." value={gs('steam_key') ? 'Key saved' : 'Not set'} kind="button" onclick={async () => (ask = { title: tr('Your Steam Web API key'), desc: tr('Scan the code with your phone, or open steamcommunity.com/dev/apikey. Sign in on Steam\'s own page, use any domain name, and copy the key here.'), qr: await api.qrFor('https://steamcommunity.com/dev/apikey'), value: gs('steam_key'), secret: true, placeholder: 'The key', save: async v => { await setG('steam_key', v); toast(v ? 'Saved. Friends are in the Control Center.' : 'Removed') } })} />
        <Row label="Obsydyn trophies" desc="Trophies for playing, for every game that has no achievements of its own" kind="toggle" on={gbool('own_trophies', true)} onchange={async v => { await setG('own_trophies', String(v)); loadTrophies(true) }} />
        <Row label="Trophy pop-ups while playing" desc="A small card at the top right when you earn a trophy. Needs the game in borderless or windowed mode." kind="toggle" on={gbool('trophy_pop', true)} onchange={G('trophy_pop')} />
        <Row label="Picture of the moment" desc="When a trophy pops up, keep a picture of the game for its card in the trophy room. On a game in borderless or windowed mode." kind="toggle" on={gbool('trophy_shot', true)} onchange={G('trophy_shot')} />
        {#if app.platform === 'linux'}<Row label="Keep recording in games" desc="Linux: start the recorder buffer when a game starts, so the last 30 seconds can be saved at any time. Needs gpu-screen-recorder." kind="toggle" on={gbool('clip_auto', false)} onchange={G('clip_auto')} />{/if}
        <Row label="Friends on Home" desc="A small strip under the greeting: who is playing what, here and on Steam" kind="toggle" on={gs('friends_strip', 'false') === 'true'} onchange={G('friends_strip')} />
        <Row label="Advanced" desc="Settings most people never need" kind="toggle" on={adv['accounts'] ?? false} onchange={v => (adv['accounts'] = !!v)} />
        {#if adv['accounts'] || q}
        <div class="sub">Trophies from other places</div>
        <Row label="Xbox app ID" desc={xbox.ready ? 'Your own Microsoft app. Obsydyn signs in to Xbox through it.' : 'Microsoft asks every app to be registered once, free. 1. Open Azure, App registrations, New registration. 2. Name it Obsydyn, choose personal Microsoft accounts only. 3. Open Authentication, add a Mobile and desktop platform with the first address, and turn on Allow public client flows. 4. Copy the Application (client) ID and paste it here.'} value={gs('xbox_client_id') ? (xbox.ready ? 'ID saved' : 'Check the ID') : 'Not set'} kind="button" onclick={() => (ask = { title: 'Your Microsoft app ID', desc: 'The Application (client) ID of your Azure app registration, like 3f2b8c1e-5a4d-4e9f-8a1b-0c2d3e4f5a6b', value: gs('xbox_client_id'), placeholder: 'Application (client) ID', save: async v => { await setG('xbox_client_id', v.trim()); xbox.ready = await api.xboxReady(v); toast(v ? (xbox.ready ? 'Saved. You can sign in now.' : 'That does not look like an app ID.') : 'Removed') } })} />
        {#if !xbox.ready && !xbox.tag}<Row label="Open Azure" desc="App registrations, where the app ID is made" kind="button" value="Open" onclick={() => api.openUrl('https://portal.azure.com/#view/Microsoft_AAD_RegisteredApps/ApplicationsListBlade').catch(e => toast(String(e)))} />{/if}
        {#if xbox.ready || xbox.tag}<Row label="Xbox" desc={xbox.tag ? 'Your Xbox achievements, read every 6 hours' : 'Sign in with a code on your phone. No key needed.'} value={xbox.tag ? `${xbox.tag}, sign out` : 'Sign in'} kind="button" onclick={() => (xbox.tag ? xboxOut() : (xbox.open = true))} />{/if}
        {#if !xbox.tag}
        <Row label="Xbox achievements" desc="Through OpenXBL: sign in at xbl.io with your Xbox account and copy your API key here. Read every 6 hours." value={gs('xbl_key') ? (trophyAccounts.xbox || 'Key saved') : 'Not set'} kind="button" onclick={() => (ask = { title: 'Your OpenXBL key', desc: 'xbl.io, sign in with Xbox, then copy the key from your profile.', value: gs('xbl_key'), secret: true, placeholder: 'The key', save: saved('xbl_key') })} />
        <Row label="Get an OpenXBL key" desc="Opens xbl.io" kind="button" value="Open" onclick={() => api.openUrl('https://xbl.io/').catch(e => toast(String(e)))} />
        {/if}
        <Row label="RetroAchievements user" desc="Achievements for emulated games" value={gs('ra_user') || 'Not set'} kind="button" onclick={() => (ask = { title: 'Your RetroAchievements user name', value: gs('ra_user'), placeholder: 'User name', save: saved('ra_user') })} />
        <Row label="RetroAchievements web API key" desc="retroachievements.org, Settings, Keys" value={gs('ra_key') ? (trophyAccounts.retro || 'Key saved') : 'Not set'} kind="button" onclick={() => (ask = { title: 'Your RetroAchievements web API key', value: gs('ra_key'), secret: true, placeholder: 'The key', save: saved('ra_key') })} />
        {/if}
      {:else if cat === 'storage'}
        {#if sto?.drives.length}
          <div class="stdrives">{#each sto.drives as d (d.mount)}<StorageDrive {d} games={sto.games} compact />{/each}</div>
        {:else if !sto}<div class="sub">{tr('Counting the games…')}</div>{/if}
        {#if sto?.games.length}
          <Row label="Make space" desc="Big games you have not played for a long time." kind="button" value="Open" onclick={() => openOv('makespace')} />
          <Row label="Full storage window" desc={sto.scanning || sto.games.some(g => g.counting) ? tf('Counting the games: {0} of {1}', sto.games.filter(g => !g.counting).length, sto.games.length) : tf('{0} games, {1} together', sto.games.length, storageGb(sto.games.reduce((a, g) => a + (g.bytes ?? 0), 0)))} kind="button" value="Open" onclick={() => openOv('storage')} />
          <div class="sub">Biggest games</div>
          {#each sto.games.slice(0, 5) as g (g.id)}
            <Row label={raw(g.title)} desc={g.partial ? tr('Partly readable: the real size is larger') : g.parts.length > 1 ? tf('{0} places counted', g.parts.length) : ''} kind="button" value={g.bytes === null ? '…' : storageGb(g.bytes) + (g.partial ? ' +' : '')} onclick={() => openOv('storage')} />
          {/each}
        {:else if sto}
          <Row label="Make space" desc="Big games you have not played for a long time." kind="button" value="Open" onclick={() => openOv('makespace')} />
          <Row label="Full storage window" desc="Free and used space per drive, and how much each game takes." kind="button" value="Open" onclick={() => openOv('storage')} />
        {/if}
        <CloudSaves />

      {:else if cat === 'library'}
        <Row label="Party mode" desc="Home shows only games for playing together on one screen. Also in the Control Center." kind="toggle" on={gs('party', 'false') === 'true'} onchange={G('party')} />
        <Row label="Check this PC" desc="Which launchers and apps are installed, and whether every game can start" kind="button" value="Check" onclick={() => { closeOv('settings'); openOv('analyze') }} />
        <Row label="Find games now" kind="button" value="Scan" onclick={() => { closeOv('settings'); openOv('scan') }} />
        <Row label="When you add a game" desc="Leave it where it is, or bring it into Obsydyn's games folder" kind="cycle" value={gs('add_where', 'ask')} options={pairs([['ask', 'Ask every time'], ['stay', 'Leave it'], ['copy', 'Copy'], ['move', 'Move']])} onchange={G('add_where')} />
        <Row label="Scan folders" desc={gs('scan_roots', '').split('\n').filter(Boolean).join(', ') || 'None added yet'} kind="button" value="Add" onclick={() => { closeOv('settings'); openOv('scan') }} />
        <Row label="Game artwork" desc={gs('sgdb_key') ? 'SteamGridDB covers, backgrounds and logos for every game' : 'Steam games use Steam artwork. Add a free SteamGridDB key for Epic, Xbox and apps too.'} kind="button" value={artBusy ? 'Fetching...' : gs('sgdb_key') ? 'Change key' : 'Add key'} onclick={() => { keyVal = gs('sgdb_key', ''); keyEdit = true }} />
        <Row label="Scan on every start" kind="toggle" on={gbool('scan_start', true)} onchange={G('scan_start')} />
        <Row label="Advanced" desc="Settings most people never need" kind="toggle" on={adv['library'] ?? false} onchange={v => (adv['library'] = !!v)} />
        {#if adv['library'] || q}
        <Row label="Tell me about new free games" desc="Once a day: a note when Epic or Steam gives away a new game" kind="toggle" on={gs('free_alert', 'true') === 'true'} onchange={G('free_alert')} />
        <Row label="Wishlist price alerts" desc="Once a day: a note when a game on your wishlist gets cheaper" kind="toggle" on={gs('wish_alert', 'true') === 'true'} onchange={G('wish_alert')} />
        {#if gs('wish_alert', 'true') === 'true'}<Row label="Keep checking while Obsydyn is open" desc="Looks at the prices every six hours, from the same store as before." kind="toggle" on={gbool('wish_watch')} onchange={G('wish_watch')} />{/if}
        <Row label="Update launchers before a game" desc="Right before a game starts, its launcher (Steam, Epic, the EA app…) is updated through winget if an update is waiting. Makes starting slower." kind="toggle" on={gs('launcher_upd', 'false') === 'true'} onchange={G('launcher_upd')} />
        <Row label="Obsydyn games folder" desc={gs('games_dir', '') || 'Games, Obsydyn in your home folder'} kind="button" value="Change" onclick={() => (ask = { title: 'Obsydyn games folder', desc: 'Where copied and moved games go. Empty: Games, Obsydyn in your home folder.', value: gs('games_dir'), placeholder: 'For example D:\Games', save: async v => { await setG('games_dir', v.trim()); toast('Saved') } })} />
        {#if gs('sgdb_key')}<Row label="Fetch artwork again" kind="button" value="Refresh" onclick={async () => { artBusy = true; const n = await enrichArt(true); artBusy = false; toast(`Artwork for ${n} games`) }} />{/if}
        <Row label="Watch for new PC ports" desc="Obsydyn finds ports installed with RecompLauncher and starts their programs directly." kind="toggle" on={gbool('watch_ports', true)} onchange={G('watch_ports')} />
        <BackupSettings />
        {/if}
      {:else if cat === 'pc'}
        <div class="sub">{tr('Streaming')}</div>
        <Streaming />
        <div class="sub">{tr('This PC')}</div>
        <Row label="Network" desc="Wi-Fi and cable: pick a network and connect" kind="button" value={net.online ? 'Connected' : 'No connection'} onclick={() => openOv('network')} />
        <Row label="Bluetooth" desc="Pair a controller or headphones, and remove devices" kind="button" value="Open" onclick={() => openOv('bluetooth')} />
        <Row label={tr('Set up Apple Home')} desc={tr('A guided setup with a code to scan. Start your games from the Home app, with Siri or a scene.')} kind="button" value={tr('Set up')} onclick={() => openOv('applesetup')} />
        <Row label={tr('Set up Google Home')} desc={tr('A guided setup with Home Assistant and the local API.')} kind="button" value={tr('Set up')} onclick={() => openOv('googlesetup')} />
        <Row label="Apple Home" desc="Games, pairing and bridge settings" kind="button" value="Manage" onclick={() => openOv('applehome')} />
        <div class="note sep">{app.native ? 'Managed by your system.' : 'Preview. In the Obsydyn app these control the real hardware.'}</div>
        <Row label="Open websites in" desc="Media, web apps and web games. Obsydyn's browser is fullscreen with a small bar at the top; your browser opens on the desktop." kind="cycle" value={gs('web_in', 'obsydyn')} options={pairs([['obsydyn', "Obsydyn's browser"], ['system', 'Your browser']])} onchange={G('web_in')} />
        <Row label="Offline mode" desc="Shows a badge and hides online features" kind="toggle" on={app.offline} onchange={(v) => (app.offline = !!v)} />
        <Row label="Advanced" desc="Settings most people never need" kind="toggle" on={adv['pc'] ?? false} onchange={v => (adv['pc'] = !!v)} />
        {#if adv['pc'] || q}
        {#if apiSt.young && apiSt.guarded}
        <Row label={tr('Local API')} desc={tr('A parent manages this profile.')} />
        {:else}
        <Row label={tr('Local API')} desc={apiSt.mode === 'off' ? tr('Lets a phone app, Stream Deck or Home Assistant list and start your games. Off until you turn it on.') : apiSt.mode === 'lan' ? tr('On, and reachable from your home network. Anyone on it who has the token can start games. Use only on a network you trust.') : tf('On, this PC only: http://127.0.0.1:{0}', apiSt.port)} kind="cycle" value={apiSt.mode} options={pairs([['off', tr('Off')], ['local', tr('This PC only')], ['lan', tr('Home network')]])} onchange={(m: string | number | boolean) => apiMode(String(m))} />
        {#if apiSt.mode !== 'off' && !apiSt.token}
        <Row label={tr('API token')} kind="button" value="Show" onclick={apiShow} />
        {:else if apiSt.mode !== 'off'}
        <Row label={tr('API token')} desc={apiSt.token} kind="button" value={tokArm ? tr('Press again to replace it') : tr('New token')} onclick={async () => { if (!tokArm) { tokArm = true; toast(tr('The old token stops working. Press again to replace it.')); setTimeout(() => (tokArm = false), 6000); return } tokArm = false; apiSt = await api.apiNewToken(apiPin); toast(tr('New token. The old one stopped working.')) }} />
        {/if}
        {/if}
        <Row label={tr('Home Assistant and Google Home')} desc={apiSt.mode === 'lan' ? tr('Copies a ready configuration for Home Assistant. It holds the address of this PC and a place for the token, never the token itself. Home Assistant can then show your games to Google Home.') : tr('Needs the home network option above. Then Home Assistant can start games and show them to Google Home.')} kind="button" value={tr('Copy for Home Assistant')} onclick={async () => { if (apiSt.mode !== 'lan') { toast(tr('Turn on the home network above first.')); return } try { await navigator.clipboard.writeText(await api.apiHaConfig()); toast(tr('Copied. Paste it into the Home Assistant configuration and add your token to secrets.yaml.')) } catch (e) { toast(String(e)) } }} />
        <Row label={tr('Videos in YouTube TV')} desc={tr('Trailers and videos of a game open in YouTube\'s TV view, which is made for a controller. Turn it off to get the normal website.')} kind="toggle" on={gbool('web_yt_tv', true)} onchange={G('web_yt_tv')} />
        <AdBlock />
        {#each wolList() as w, i (w.mac)}<Row label={w.name} desc={w.mac} kind="button" value="Wake" onclick={() => wake(w)} />{/each}
        <Row label="Add a PC to wake" desc="Wake on LAN: type its MAC address (AA:BB:CC:DD:EE:FF). The other PC must allow waking by network in its BIOS and network card settings." kind="button" value="Add" onclick={addWol} />
        {#if wolList().length}<Row label="Forget the last PC to wake" kind="button" value="Remove" onclick={dropWol} />{/if}
        {/if}
      {:else if cat === 'display'}
        <Row label="Set up picture" desc="Black, white and colours by eye, with test pictures. Nothing changes unless you apply it." kind="button" value="Open" onclick={() => openOv('calib')} />
        {#if desk.borderless}<Row label="Fullscreen windowed" desc="What Obsydyn starts opens without a frame, covering the screen. Each game can change this on its page." kind="cycle" value={gs('borderless', 'all')} options={pairs([['all', 'Apps and games'], ['apps', 'Apps'], ['off', 'Off']])} onchange={G('borderless')} />{/if}
        {#if pending}<Row label="Keep this screen mode?" desc="Switching back in {pending.left} s" kind="button" value="Keep" onclick={keepMode} />{/if}
        {#if disp?.current && sizes.length}
          <Row label="Resolution" desc="Switches back by itself after 15 seconds if you do not keep it" kind="cycle" value={`${disp.current.w}x${disp.current.h}`} options={pairs(sizes.map(m => [`${m.w}x${m.h}`, label(m)]))} onchange={(v) => pickSize(String(v))} />
          <Row label="Refresh rate" kind="cycle" value={String(disp.current.hz)} options={pairs(rates.map(h => [String(h), `${h} Hz`]))} onchange={(v) => disp?.current && tryMode({ ...disp.current, hz: Number(v) })} />
        {:else}
          <Row label="Screen mode" desc={disp?.output === 'gamescope' ? 'Set by gamescope in this session' : 'Not available here'} kind="button" value="Display settings" onclick={() => api.openOs('display').catch(e => toast(String(e)))} />
        {/if}
        <Row label="HDR" desc="Turn it on where the system keeps it" kind="button" value="Open" onclick={() => api.openOs('hdr').catch(e => toast(String(e)))} />
        <Rooms />
        <Row label="Upscaling" desc={upDesc(gs('upscale', 'off'))} kind="cycle" value={gs('upscale', 'off')} options={pairs([['off', 'Off'], ...(caps?.dlss ? [['dlss', 'DLSS']] : []), ...(caps?.fsr ? [['fsr', 'FSR']] : []), ...(caps?.lossless ? [['lossless', 'Lossless Scaling']] : [])] as [string, string][])} onchange={G('upscale')} />
        {#if caps?.lossless && gs('upscale', 'off') === 'lossless'}
          {#if app.platform !== 'linux'}
            <Row label="Lossless Scaling mode" desc="Frame generation adds frames in between for smoother motion. Upscaling sharpens a game that runs below your screen size." kind="cycle" value={gs('ls_mode', 'frame')} options={pairs([['frame', 'Frame generation'], ['upscale', 'Upscaling'], ['both', 'Both']])} onchange={G('ls_mode')} />
            {#if gs('ls_mode', 'frame') !== 'frame'}<Row label="Scaling type" kind="cycle" value={gs('ls_type', 'LS1')} options={pairs([['LS1', 'LS1'], ['FSR', 'FSR']])} onchange={G('ls_type')} />{/if}
          {/if}
          {#if app.platform === 'linux' || gs('ls_mode', 'frame') !== 'upscale'}<Row label="Frame generation" kind="cycle" value={gs('ls_mult', '2')} options={pairs([['2', 'x2'], ['3', 'x3']])} onchange={G('ls_mult')} />{/if}
        {/if}
        {#if caps && !caps.lossless && app.platform !== 'linux'}<Row label="Lossless Scaling" desc="Not installed. It is a paid program on Steam that adds frame generation and upscaling to games." kind="button" value="Open store page" onclick={() => api.openUrl('https://store.steampowered.com/app/993090/')} />{/if}
        {#if caps?.lossless && app.platform !== 'linux'}<Row label="Remove Lossless Scaling profiles" desc="Takes out only the profiles Obsydyn added. A copy of the file from before the first change stays next to it." kind="button" value="Remove" onclick={() => api.losslessRestore().then(() => toast(tr('Removed'))).catch(e => toast(tr(String(e))))} />{/if}
        {#if caps?.dlss && caps.nvidia_app}<Row label="Newest DLSS for every game" desc="In the NVIDIA app: Graphics, Global settings, DLSS Override. Games with DLSS then use the latest, sharper model." kind="button" value="Open NVIDIA app" onclick={() => api.openNvidiaApp().catch(e => toast(String(e)))} />{/if}
        <Row label="FPS counter" kind="toggle" on={pbool('fps')} onchange={P('fps')} />

      {:else if cat === 'startup'}
        {#if !gm.on}
          <Row label="Start with the system" desc="Obsydyn opens when you sign in to the Family user" kind="toggle" on={gbool('autostart')} onchange={autostart} />
        {:else if gm.can_add}
          <Row label="Start in Game Mode" desc="Game Mode does not start apps by itself. Add Obsydyn to Steam once, then start it from your library." kind="button" value="Add to Steam" onclick={() => api.steamAddSelf().then(() => toast('Steam was asked to add Obsydyn.')).catch(e => toast(String(e), 7000))} />
        {:else}
          <Row label="Start in Game Mode" desc="Game Mode does not start apps by itself. In the desktop, open Steam, choose Add a non-Steam game and pick Obsydyn." kind="info" />
        {/if}
        {#if app.platform !== 'linux'}<Row label="Windows key opens Obsydyn" desc="Home, or the control center during a game. Shortcuts like Win+D pause meanwhile." kind="toggle" on={gbool('homekey')} onchange={homekey} />{/if}
        <Row label="Fullscreen" kind="toggle" on={gbool('fullscreen', true)} onchange={fullscreen} />
        <Row label="Startup animation" kind="cycle" value={gs('startup_anim', 'calm')} options={pairs([['calm', 'Calm, about 4 seconds'], ['fast', 'Fast, about 2 seconds'], ['off', 'Off']])} onchange={G('startup_anim')} />
        <Row label="Log in automatically" desc="Opens straight into the last profile. Profiles with a PIN still ask for it." kind="toggle" on={gbool('auto_login', false)} onchange={G('auto_login')} />
        <Row label="Language" desc={LANG_INFO[app.lang]?.machine ? 'Translated by machine, still to be checked by native speakers' : 'Names of games and messages from other programs stay as they are'} kind="cycle" value={app.lang} options={pairs(LANG_CHOICES)} onchange={(v) => lang(String(v))} />
        <Row label="Family account and sign-in" desc="Which account this PC opens into, and whether it signs in by itself" kind="button" value="Set up" onclick={() => { closeOv('settings'); app.guideAt = 'pc'; openOv('guide') }} />
        <Row label="Family members" desc="Manager PIN, children and their daily time" kind="button" value="Open" onclick={() => { closeOv('settings'); app.guideAt = 'family'; openOv('guide') }} />
        <Row label="Run the guide again" kind="button" value="Start" onclick={() => { closeOv('settings'); openOv('guide') }} />
        <Row label="Advanced" desc="Settings most people never need" kind="toggle" on={adv['startup'] ?? false} onchange={v => (adv['startup'] = !!v)} />
        {#if adv['startup'] || q}
        <Row label="When waking from sleep" kind="cycle" value={gs('wake', 'resume')} options={pairs([['resume', 'Resume'], ['home', 'Go to Home']])} onchange={G('wake')} />
        <RecorderSettings />
        <div class="sub">{tr('Start times')}</div>
        <StartTimes />
        <Row label="Return to Obsydyn when a game closes" desc="Brings Obsydyn to the front with a short card. On the Steam Deck session the system does this itself." kind="toggle" on={gbool('return_front', true)} onchange={G('return_front')} />
        <Row label="Handheld layout" desc={startSt.model ? 'This looks like a ' + startSt.model + '. Denser layout, battery in the top bar, touch swipes.' : 'Denser layout, battery in the top bar, touch swipes. Automatic turns it on for known handhelds.'} kind="cycle" value={gs('handheld', 'auto')} options={pairs([['auto', 'Automatic'], ['on', 'On'], ['off', 'Off']])} onchange={G('handheld')} />
        {/if}
        <LivingRoom />
      {:else if cat === 'extras'}
        <ExtrasTools />

      {:else if cat === 'updates'}
        {#if app.updRel}
          <Row label="Obsydyn {app.version}" desc={app.upd === 'installing' ? tr('Downloading…') : tf('Update available: {0}{1}', app.updRel.version, app.updRel.prerelease ? ' (beta)' : '')} kind="button" value={app.upd === 'installing' ? tr('Updating…') : tf('Update to {0}', app.updRel.version)} disabled={app.upd === 'installing'} onclick={installUpdate} />
          {#if notesLine(app.updRel.notes)}<Row label="What is new in {app.updRel.version}" desc={notesLine(app.updRel.notes)} />{/if}
        {:else}
          <Row label="Obsydyn {app.version}" desc="{betaOn() ? 'Beta' : 'Stable'} updates{updText ? ' · ' + updText : ''}" kind="button" value="Check now" onclick={() => checkUpdates()} />
        {/if}
        <Row label="Beta updates" desc="Also get pre-releases: new things earlier, sometimes less finished. Turning it off waits for the next stable version." kind="toggle" on={betaOn()} onchange={v => { setG('upd_beta', String(v)); app.updRel = null; checkUpdates(true) }} />
        <UpdateExtras />
        <Row label="Install updates by themselves" desc="A new version downloads quietly and installs when Obsydyn is idle on Home or when it closes, never during a game. If a new version stops responding, Obsydyn goes back to the one before." kind="toggle" on={selfOn()} onchange={G('upd_self')} />
        <Row label="Install updates" desc={({ ask: 'Obsydyn tells you about a new version and waits for you.', start: 'A new version installs when Obsydyn starts, before you see Home.', play: 'Downloads during a game you usually play longer than the download takes, then installs when you close it.', both: 'When Obsydyn starts, and during long games.' } as Record<string, string>)[updMode()]} kind="cycle" value={updMode()} options={pairs([['play', 'While I play'], ['start', 'When Obsydyn starts'], ['both', 'Both'], ['ask', 'Ask me']])} onchange={G('upd_mode')} />
        <Row label="Check every day" desc="Looks for a new version once a day and tells you" kind="toggle" on={gbool('upd_auto', true)} onchange={G('upd_auto')} />
        <div class="sub">Apps on this PC</div>
        <Row label="Keep apps up to date" desc={app.platform === 'linux' ? 'Through Flatpak, once a day when no game runs.' : 'Through winget, the app installer built into Windows, once a day when no game runs.'} kind="cycle" value={appMode()} options={pairs([['games', 'Apps for playing'], ['all', 'All apps'], ['off', 'Off']])} onchange={G('appupd_mode')} />
        <Row label={appUpd.checking ? 'Looking for app updates…' : appUpd.list === null ? 'App updates' : appUpd.list.length ? appUpd.list.length + (appUpd.list.length === 1 ? ' app has an update' : ' apps have an update') : 'All apps are up to date'} desc={appUpd.err || 'Modrinth, launchers, emulators and the rest of your apps'} kind="button" value={appUpd.busy.length ? `${appUpd.busy.length + appUpd.queued.length} updating` : appUpd.list?.length ? 'Update all' : 'Check now'} onclick={() => (appUpd.list?.length ? updateAll(appUpd.list) : checkApps())} />
        {#each (appUpd.list ?? []).slice().sort((a, b) => Number(forGames(b)) - Number(forGames(a))) as a (a.id)}
          <Row label={a.name} desc={appUpd.busy.includes(a.id) ? updDetail(a.id) : appUpd.queued.includes(a.id) && appUpd.failed[a.id] ? 'Waiting for the other updates, then it tries again' : appUpd.failed[a.id] ? `Not updated: ${tr(appUpd.failed[a.id])}` : `${a.version || 'Installed'} to ${a.available}${forGames(a) ? ' · for playing' : ''}`} bar={appUpd.busy.includes(a.id) ? updBar(a.id) : undefined} kind="button" value={appUpd.busy.includes(a.id) ? updStep(a.id) : appUpd.queued.includes(a.id) ? 'Waiting' : appUpd.reinstall[a.id] ? 'Reinstall' : appUpd.failed[a.id] ? 'Try again' : 'Update'} disabled={appUpd.queued.includes(a.id)} onclick={() => updateApp(a)} />
        {/each}
        {#if legacy}
          <Row label="Remove the old copy" desc="Updates now install Obsydyn for your account, without administrator rights. The older copy for all accounts is still there; removing it asks for permission once." kind="button" value="Remove" onclick={async () => { try { await api.updateRemoveLegacy(); legacy = null; toast('The old copy is removed') } catch (e) { toast(String(e)) } }} />
        {/if}

            {:else if cat === 'about'}
        <Row label="Help with common problems" desc="Controller, sound, a game that does not start, internet: checked, with a fix where it is safe." kind="button" value="Open" onclick={() => { closeOv('settings'); openOv('help') }} />
        <Row label="Obsydyn" value={app.version} />
        <VersionInfo />
        <Row label="Backend" value={app.native ? 'Obsydyn app' : 'Browser preview'} />
        <Row label="Games" value={String(app.games.length)} />
        <Row label="Profiles" value={String(app.profiles.length)} />
        <Row label="Anonymous reports" desc="Once a week: which launchers were found and how many of their games can start. No names, titles, folders or IDs." kind="toggle" on={gs('telemetry', '') === 'on'} onchange={v => { setG('telemetry', v ? 'on' : 'off'); if (v) api.telemetryTick().catch(() => {}) }} />
        <Row label="See what a report holds" kind="button" value="Show" onclick={() => (reports = true)} />
        <Row label="Save a log for support" desc="A zip with Obsydyn's logs, version and system info. Your user name and folders are removed. Opens the folder; you send the file yourself." kind="button" value="Save" onclick={saveLog} />
        <Row label="Made by B1progame (aka Benji)" />
        <Row label="GitHub" desc="github.com/B1progame/Obsydyn" kind="button" value="Open" onclick={() => api.openUrl('https://github.com/B1progame/Obsydyn').catch(e => toast(String(e)))} />
        <Row label="License" desc="Source-available: free for personal use. Sharing builds or selling needs permission." value="Obsydyn License 1.0" />
        <Row label="Third-party software" desc="Open-source parts inside Obsydyn and their licences" kind="button" value="Show" onclick={() => (credits = true)} />
        {#if SUPPORT_URL}<Row label="Support Obsydyn" desc="If you like it, a coffee keeps it going" kind="button" value="Open" onclick={() => api.openUrl(SUPPORT_URL).catch(() => {})} />{/if}
      {/if}
    </div>
  </div>
</div>
{#if reports}<Reports onclose={() => (reports = false)} />{/if}
{#if credits}<Credits onclose={() => (credits = false)} />{/if}
{#if picking}{@const me = profile()}<AvatarPicker value={me ? gs('avatar:' + me.id, '') : ''} oncancel={() => (picking = false)} onpick={async v => { picking = false; if (me) { await setG('avatar:' + me.id, v); toast('Picture saved') } }} />{/if}
{#if xbox.open}<XboxSignIn onclose={() => (xbox.open = false)} ondone={tag => { xbox.open = false; xbox.tag = tag; toast(`Signed in as ${tag}`); loadTrophies(true) }} />{/if}
{#if ask}<AskText title={ask.title} desc={ask.desc} value={ask.value} placeholder={ask.placeholder} secret={ask.secret} qr={ask.qr} onsave={ask.save} onclose={() => (ask = null)} />{/if}

<style>
  .stdrives { display: grid; grid-template-columns: 1fr; gap: 12px; margin-bottom: 6px; }
  .keybox { width: 980px; padding: 44px 52px 40px; display: flex; flex-direction: column; gap: 20px; align-items: center; text-align: center; }
  .kfield { width: 760px; height: 76px; min-height: 0; border-radius: 38px; padding: 0 34px; font-size: 1.5rem; font-weight: 600; letter-spacing: 0.08em; justify-content: center; word-break: normal; }
  .kacts { display: flex; gap: 14px; }
  .pinov { z-index: 20; }
  .st { position: absolute; inset: 0; z-index: 62; background: radial-gradient(120% 90% at 20% 0%, #151a33 0%, #080a14 60%, #04050a 100%); animation: in 0.45s var(--ease); overflow: hidden; }
  @keyframes in { from { opacity: 0; transform: scale(1.03); } }
  .blob { position: absolute; border-radius: 50%; filter: blur(110px); opacity: 0.5; pointer-events: none; animation: blobdrift 24s ease-in-out infinite alternate; }
  .b1 { width: 760px; height: 760px; left: -180px; top: 300px; background: color-mix(in srgb, var(--ac) 60%, transparent); }
  .b2 { width: 640px; height: 640px; right: -120px; top: -160px; background: color-mix(in srgb, var(--ac2) 50%, transparent); animation-delay: -9s; }
  @keyframes blobdrift { to { transform: translate(90px, -60px) scale(1.15); } }
  .shell { position: absolute; inset: 0; display: grid; grid-template-columns: 600px 1fr; }
  .cats { padding: 34px 36px 22px 84px; display: flex; flex-direction: column; gap: 4px; min-height: 0; }
  .big { font-size: 3rem; font-weight: 800; letter-spacing: -0.04em; margin: 0 0 8px 4px; }
  .sfield { justify-content: flex-start; gap: 16px; height: 56px; padding: 0 24px; border-radius: 40px; font-size: 1.1875rem; font-weight: 560; color: var(--dim); margin-bottom: 8px; flex: none; }
  .sfield.has { color: var(--ink); }
  .clearq { height: 48px; }
  .sfield span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .catscroll { flex: 1; min-height: 0; overflow-y: auto; scrollbar-width: none; display: flex; flex-direction: column; gap: 3px; padding: 6px 34px 30px; margin: -6px -34px -22px; } /* room for the glow and the growth of the focused row, which the scroll box would cut */
  .catscroll::-webkit-scrollbar { display: none; }
  .catscroll > :global(*) { flex-shrink: 0; }
  .grp { font-size: 0.875rem; font-weight: 700; letter-spacing: 0.14em; text-transform: uppercase; color: var(--dim); margin: 10px 0 2px 18px; }
  .grp:first-child { margin-top: 4px; }
  .none { color: var(--dim); font-size: 1.125rem; padding: 14px 18px; }
  .cat { justify-content: flex-start; gap: 16px; height: 48px; padding: 0 20px 0 7px; border-radius: 40px; font-size: 1.25rem; font-weight: 600; }
  .ci { width: 34px; height: 34px; border-radius: 12px; display: grid; place-items: center; color: #fff; background: linear-gradient(145deg, hsl(var(--h) 78% 62%), hsl(calc(var(--h) + 30) 70% 42%)); box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.45), 0 6px 18px hsl(var(--h) 80% 30% / 0.5); flex: none; }
  .ci.plainci { background: rgba(255, 255, 255, 0.12); box-shadow: none; }
  .cat.on:not(:focus) { background: linear-gradient(180deg, rgba(255, 255, 255, 0.2), rgba(255, 255, 255, 0.07)); color: var(--ink); box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.4), inset 0 -1px 0 rgba(0, 0, 0, 0.22); }
  .cat:focus { transform: scale(1.015); }
  .cat.on::before { opacity: 1; }
  .cat.close { margin-top: 18px; }
  .pane { margin-left: -28px; padding: 64px 110px 70px 48px; display: flex; flex-direction: column; gap: 0; max-width: 1208px; }
  /* rows keep their own height: in a column that scrolls they would otherwise be squeezed and clip */
  .pane > :global(*) { flex-shrink: 0; }
  .ph { font-size: 2.75rem; font-weight: 760; letter-spacing: -0.03em; margin: 0 0 26px 6px; }
  .pane :global(.srow) { border-radius: 0; min-height: 88px; margin-top: 2px; }
  .pane :global(.srow::before) { opacity: 0.55; }
  .pane :global(.srow:not(.srow + .srow)) { border-radius: 30px 30px 0 0; margin-top: 0; }
  .pane :global(.srow:not(:has(+ .srow))) { border-radius: 0 0 30px 30px; }
  .pane :global(.srow:not(.srow + .srow):not(:has(+ .srow))) { border-radius: 30px; }
  .pane :global(.srow:focus) { border-radius: 30px; transform: scale(1.02); z-index: 3; }
  /* while searching, hidden rows break up the groups: every row shown is its own rounded card */
  .pane.found :global(.srow) { border-radius: 30px; margin-top: 8px; }
  .pane :global(.srow .l) { font-size: 1.4375rem; }
  .pane :global(.sw) { transform: scale(1.12); }
      .locked { display: flex; flex-direction: column; align-items: center; gap: 10px; text-align: center; padding: 70px 24px; color: var(--dim); }
      .locked p { margin: 0; font-size: 1.125rem; max-width: 52ch; }
      .locked .dim { font-size: 0.9375rem; opacity: 0.8; }
      .lki { width: 72px; height: 72px; border-radius: 50%; display: grid; place-items: center; background: var(--lg-fill, rgba(255,255,255,0.06)); margin-bottom: 8px; }
      .sub { font-size: 0.9375rem; font-weight: 700; letter-spacing: 0.12em; text-transform: uppercase; color: var(--dim); margin: 40px 6px 14px; }
  .note { font-size: 1.0625rem; color: var(--dim); padding: 0 6px 6px; }
  .note.sep { padding: 12px 22px 16px; }
  .themes { display: grid; grid-template-columns: repeat(4, 1fr); gap: 12px; margin-bottom: 24px; }
  .th { height: 112px; border-radius: 30px; display: flex; flex-direction: column; justify-content: flex-end; gap: 8px; padding: 14px 18px; font-size: 1.125rem; font-weight: 650; position: relative; overflow: hidden; background: linear-gradient(160deg, var(--a), #05060a); }
  .th i { position: absolute; right: -20px; top: -20px; width: 90px; height: 90px; border-radius: 50%; background: radial-gradient(var(--c), var(--b) 60%, transparent 70%); opacity: 0.8; }
  .th.on { box-shadow: inset 0 0 0 3px var(--ink); }
  .th:focus { color: var(--ink); background: linear-gradient(160deg, var(--a), #05060a); box-shadow: 0 0 0 3px rgba(255, 255, 255, 0.5), 0 0 46px color-mix(in srgb, var(--ac) 58%, transparent); }
  .swatches { display: flex; gap: 14px; padding: 6px; margin-bottom: 18px; }
  .swc { width: 58px; height: 58px; border-radius: 50%; border: 3px solid transparent; }
  .swc.on { border-color: #fff; }
  .swc:focus { transform: scale(1.15); }
  .me { display: flex; align-items: center; gap: 26px; padding: 8px 6px 14px; }
  .mepic { position: relative; width: 112px; height: 112px; border-radius: 50%; overflow: hidden; flex: none; box-shadow: 0 0 0 3px rgba(255, 255, 255, 0.14); font-size: 3rem; font-weight: 750; }
  .mename { font-size: 2.25rem; font-weight: 760; letter-spacing: -0.02em; }
  .medesc { color: var(--dim); font-size: 1.125rem; margin-top: 4px; }
</style>
