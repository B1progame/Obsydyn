// What the controller settings do, wired up in one place: the vibration switch, the DualSense light
// bar, player lights, mute button, trigger click and touchpad mouse, the battery list and its low
// warnings, and the remapped virtual controller for games.
import { api, type PadBattery, type PadBatteryWarn, type PadConfig } from './api'
import { app, pbool, pv, toast, openOv, setP } from './state.svelte'
import { dndHolds } from './dnd.svelte'
import { THEMES, activeTheme, accentColor } from './theme'
import { layoutFor, layoutText, hasOwn } from './remap'
import { gameFx, gyroCfg, btModeOf, btGameKey } from './ctlfx'
import { playerNumber, players } from './players.svelte'
import { tr, tf } from './lang.svelte'
import { tick } from 'svelte'
import { getPads } from './padsrc.svelte'
import { decide, mayRemap, offerReset, isPsPad, risky, parseList, listed, type GameInput, type Listed } from './padrule'

export const fx = $state({ batteries: [] as PadBattery[] })
/** `feeding`: games get a remapped virtual controller right now */
export const remapState = $state({ feeding: false, status: null as import('./api').RemapStatus | null })
const pads = $state({ n: 0 })
/** a PlayStation pad over Bluetooth is connected, and whether it is in the enhanced report (games that read plain HID cannot see it) */
export const btNow = $state({ bt: false, enhanced: false })
const askBt = () => api.padBtStatus().then(s => { btNow.bt = s.bt; btNow.enhanced = s.enhanced }).catch(() => {})

const rgb = (hex: string): [number, number, number] => {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim())
  const v = m ? parseInt(m[1], 16) : 0x7aa2ff
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255]
}
const isPs = isPsPad

/** Rumbles for a moment if the person has vibration on. Obsydyn's own feedback goes through here. */
export async function buzz(strong = 0.3, weak = 0.15, ms = 160) {
  if (!pbool('haptics', true)) return false
  return api.padRumble(strong, weak, ms).catch(() => false)
}

function warn(w: PadBatteryWarn) {
  if (!pbool('low_batt', true)) return
  const title = w.level <= 10 ? tr('Battery almost empty') : tr('Battery low')
  const text = tf('{0}: about {1} percent left. Charge it soon.', w.name, w.pct)
  toast(`${w.name}: ${w.pct}%`, 6000)
  // over a running game: the same small card trophies use
  if (app.running.length && !dndHolds()) api.trophyPop({ name: title, desc: text, icon: '', tier: 'notice', game: '' }).catch(() => {})
  buzz(0.25, 0.1, 200)
}

let started = false
/** What each game can read, asked from the app when it first matters. null: not known. */
const inputs = $state<Record<string, GameInput | null>>({})
const asked = new Map<string, Promise<void>>()
export function loadInput(id: string): Promise<void> {
  let p = asked.get(id)
  if (!p) {
    p = api.padGameInput(id).then(i => { inputs[id] = i }, () => { inputs[id] = null }).finally(() => asked.delete(id))
    asked.set(id, p)
  }
  return p
}

// a newer list of games than the shipped one, fetched whole once a day (no game of this PC is ever sent)
const LIST_URL = 'https://raw.githubusercontent.com/B1progame/Obsydyn/master/app/src-tauri/data/controller.json'
let newer: Listed[] = []
async function refreshList() {
  try {
    newer = parseList(JSON.parse(localStorage.getItem('obs_padlist') || 'null'))
    if (Date.now() - Number(localStorage.getItem('obs_padlist_at') || 0) < 86400000) return
    const r = await fetch(LIST_URL, { cache: 'no-store' })
    if (!r.ok) return
    const j = await r.json()
    if (!parseList(j).length) return
    newer = parseList(j)
    localStorage.setItem('obs_padlist', JSON.stringify(j))
    localStorage.setItem('obs_padlist_at', String(Date.now()))
  } catch { /* offline: the shipped list stays */ }
}

/** What is known of a game, the fetched list before the shipped one. */
function knownInput(id: string): GameInput | null {
  const i = inputs[id] ?? null, g = app.games.find(g => g.id === id)
  const n = i && g ? listed(newer, g) : null
  return i && n ? { ...i, known: n } : i
}

export const psHere = () => btNow.bt || getPads().some(p => !!p && isPsPad(p.id))

/** The decision for one game, as its page shows it (on Linux the same facts drive Proton's switch). */
export function decisionFor(id: string) {
  const linux = app.platform === 'linux'
  return { ...decide({ windows: true, kbm: gameFx(id).kbm, choice: pv(btGameKey(id), ''), psPad: true, bt: linux || btNow.bt, everything: !linux && btModeOf(false) === 'everything', outside: false, input: knownInput(id) }), input: knownInput(id) }
}

export function wantsBridge(id: string | null, outside = false): boolean {
  const linux = app.platform === 'linux'
  return !!id && decide({ windows: app.platform === 'windows', linux, kbm: gameFx(id).kbm, choice: pv(btGameKey(id), ''), psPad: psHere(), bt: linux || btNow.bt, everything: !linux && btModeOf(false) === 'everything', outside, input: knownInput(id) }).out === 'xbox'
}

export const RISK = 'If this game has anti-cheat or online play, a translated controller can get your account blocked.'

export const KEPT = 'This online game gets your controller unchanged. Your button layout for all games is not used here.'

/** The last change of the virtual controller. */
let applying: Promise<unknown> = Promise.resolve()

/** A question before a start (PadFull.svelte): a pad left in the full report, or Steam left open. */
export const padAsk = $state({ kind: 'full' as 'full' | 'steam' | 'wait', answer: null as null | ((a: string | null) => void) })
/** Obsydyn closed Steam in this run: a pad left in full mode is then Steam's doing, and repaired without asking. */
let closedSteam = false
async function question(kind: 'full' | 'steam' | 'wait'): Promise<string | null> {
  padAsk.kind = kind
  // the question is answered with the controller: the window has to be the one in front
  api.gameBarFocus().catch(() => {})
  const a = await new Promise<string | null>(r => { padAsk.answer = r; openOv('padfull') })
  padAsk.answer = null
  return a
}

/** Steam left open keeps changing the pad in games from elsewhere (steampad.rs). False: the start was given up. */
async function steamFirst(id: string): Promise<boolean> {
  if (!psHere() || gameFx(id).kbm) return true
  let step = await api.padSteamStep(id, pv('steam_pads', '')).catch(() => 'go')
  if (step === 'ask') {
    const a = await question('steam')
    if (!a) return false
    setP('steam_pads', a)
    step = a === 'close' ? 'close' : 'go'
  }
  if (step === 'close') {
    toast(tr('Closing Steam, so it leaves your controller alone.'), 5000, 'pad')
    if (await api.padSteamClose().catch(() => false)) closedSteam = true
    else toast(tr('Steam did not close. The game starts anyway.'), 7000, 'pad')
    // Steam's closing windows may have taken the focus with them
    api.gameBarFocus().catch(() => {})
    await askBt()
  } else if (step === 'busy') toast(tr('Steam stays open: a game or a download is running. The controller may not work in this game.'), 9000, 'pad')
  else if (step === 'gamemode') toast(tr('In Game Mode Steam stays open, so this game is best started through Steam: add it to Steam as a non-Steam game.'), 10000, 'pad')
  return true
}

/** Before a game starts: what it can read is known and the virtual controller stands, so the game never sees
 *  the real pad first. False: the person chose to reset the controller (or went back) instead of starting. */
export async function padBefore(id: string): Promise<boolean> {
  const soon = (p: Promise<unknown>) => Promise.race([p.catch(() => {}), new Promise(r => setTimeout(r, 6000))])
  await soon(askBt())
  if (!(await steamFirst(id))) return false
  // asked again at every start: the folder may have changed (the app keeps its answer while it has not)
  await soon(loadInput(id))
  await tick()
  await soon(applying)
  // the person's own choice stands, but never without the word about the risk
  if (pv(btGameKey(id), '') === 'bridge' && risky(knownInput(id))) toast(tr(RISK), 9000, 'pad')
  else if (!gameFx(id).kbm && !mayRemap(knownInput(id), pv(btGameKey(id), ''), hasOwn(id)) && (Object.keys(layoutFor(id)).length || gyroCfg(id).mode === 'stick')) toast(tr(KEPT), 8000, 'pad')
  if (offerReset({ windows: app.platform === 'windows', kbm: gameFx(id).kbm, bt: btNow.bt, enhanced: btNow.enhanced, choice: pv(btGameKey(id), ''), bridge: wantsBridge(id) })) {
    // Obsydyn's own doing, or Steam's: reset at once and wait for the pad; anybody else's: ask first
    const ours = closedSteam || !!(await api.padBtStatus().catch(() => null))?.ours
    return (await question(ours ? 'wait' : 'full')) === 'start'
  }
  return true
}

export function initPadFx() {
  refreshList()
  if (started) return
  started = true
  let front = $state(typeof document === 'undefined' || document.hasFocus())
  const on = () => (front = true), off = () => (front = false)
  window.addEventListener('focus', on); window.addEventListener('blur', off)
  const seen = () => { pads.n++ }
  window.addEventListener('gamepadconnected', seen); window.addEventListener('gamepaddisconnected', seen); window.addEventListener('obs-pads', seen)

  $effect.root(() => {
    // what the settings ask of the controller
    askBt(); setInterval(askBt, 4000)
    // the first time a Bluetooth PlayStation pad is seen on Windows: one calm question; until it is answered the safe mode stays
    $effect(() => {
      if (app.platform === 'windows' && btNow.bt && pv('bt_mode', '') === '' && !pbool('bt_asked', false) && !app.running.length) { setP('bt_asked', 'true'); openOv('btmode') }
    })
    $effect(() => {
      void pads.n; void players.owner; void players.seats.length
      const list = getPads()
      const ps = list.find(p => isPs(p.id))
      const c: PadConfig = {
        rumble: pbool('haptics', true),
        light: pbool('ds_light', true) ? rgb(accentColor() || THEMES[activeTheme()].pal[2]) : null,
        leds: pbool('ds_leds', true) ? Math.max(1, ps ? playerNumber(ps.index) : 1) : 0,
        mute: pbool('ds_mute', false),
        click: pbool('ds_click', false) && front && !app.running.length,
        mouse: pbool('ds_mouse', false) && !app.running.length,
        fullBt: btModeOf(app.platform === 'linux') === 'everything',
      }
      api.padConfig(c).catch(() => {})
    })
    // the layout that applies to the game that is starting or running goes to the app, which makes a virtual controller of it
    let sent = '\u0000'
    $effect(() => {
      const own = app.launching?.id ?? app.running.find(r => !r.outside)?.game ?? null
      // a game started elsewhere only counts while it gets the virtual controller
      const outside = own ? null : app.external[0] ?? null
      const id = own ?? outside
      // what the game can read is asked once; the effect runs again with the answer
      if (id && inputs[id] === undefined) { loadInput(id); return }
      const wanted = wantsBridge(id, !own)
      const game = own ?? (wanted ? outside : null)
      // from here on (and until the game is gone, however it started) Obsydyn writes nothing to a Bluetooth pad
      api.padGameState(!!game).catch(() => {})
      // a game played with keyboard and mouse gets no virtual controller; the gyro as a stick needs one even with no layout
      const fx = gameFx(game)
      const gy = gyroCfg(game)
      // Linux: Steam translates its games itself, and a game already running would see two controllers
      const notOurs = (app.platform === 'linux' && (!own || !!inputs[own]?.steam)) || (!!game && !mayRemap(knownInput(game), pv(btGameKey(game), ''), hasOwn(game)))
      const l = game && !fx.kbm ? layoutFor(game) : {}
      const layout = notOurs ? null : Object.keys(l).length ? layoutText(l) : game && !fx.kbm && gy.mode === 'stick' ? '{}' : null
      const hide = pbool('remap_hide', false)
      // Windows, a PlayStation pad over Bluetooth in "Everything": games that cannot read its full report get a virtual controller instead,
      // started before the game and ended with it. The real pad is hidden so nothing is doubled; without that the bridge is not made.
      const choice = game ? pv(btGameKey(game), '') : ''
      const wantBridge = !!game && wanted
      const key = (layout ?? '') + '|' + hide + '|' + JSON.stringify(fx) + JSON.stringify(gy) + '|' + wantBridge + btNow.enhanced
      if (key === sent) return
      sent = key
      const bridgeLayout = layout ?? (wantBridge ? '{}' : null)
      // the game's trigger and rumble profile and the gyro settings go first, so the virtual controller starts with them
      applying = api.padGameFx(fx.trig, fx.rumble, fx.kbm)
        .then(() => api.padGyro(gy.mode, gy.hold, gy.sens, gy.invX, gy.invY))
        .then(async () => {
          let bridge = wantBridge
          if (bridge) {
            const st = await api.remapStatus()
            if (!st.vigem || !st.hidhide) {
              bridge = false
              toast(app.platform === 'linux' ? tr('Obsydyn has no access to /dev/uinput, so games see your controller unchanged.') : !(btNow.bt && btModeOf(false) === 'everything') ? tr('This game understands only Xbox controllers. Obsydyn needs ViGEmBus and HidHide to translate yours.') : !st.vigem ? tr('Everything over Bluetooth needs ViGEmBus. Install it, or choose Only buttons in Settings.') : tr('Everything over Bluetooth needs HidHide to hide the real controller. Install it, or choose Only buttons in Settings.'), 8000)
            }
          }
          let s = await api.remapApply(bridge ? bridgeLayout : layout, bridge ? true : hide, bridge)
          if (bridge && !(s.active && s.hidden)) {
            // never two controllers: when the real one could not be hidden the bridge is taken down again
            s = await api.remapApply(layout, hide, false)
            // Linux says why itself (Steam already translates, no access, no pad)
            toast(tr((app.platform === 'linux' && !s.active && s.why) || 'The real controller could not be hidden, so no virtual controller was made.'), 8000)
            bridge = false
          }
          if (outside && game && !bridge && btNow.bt && btNow.enhanced && choice !== 'original') toast(tr('The controller is in full mode. If the game does not see it, use Reset controller for games in Settings.'), 8000)
          return s
        })
        .then(s => { remapState.status = s; remapState.feeding = s.active }).catch(() => {})
    })
  })

  api.padBatteries().then(b => (fx.batteries = b)).catch(() => {})
  api.onPadEvent<PadBattery[]>('pad-battery', b => (fx.batteries = b))
  api.onPadEvent<PadBatteryWarn>('pad-battery-warn', warn)
  api.onPadEvent<boolean>('pad-mute', m => toast(m ? 'Microphone muted' : 'Microphone on', 2200))
}
