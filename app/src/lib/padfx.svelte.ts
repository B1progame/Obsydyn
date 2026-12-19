// What the controller settings do, wired up in one place: the vibration switch, the DualSense light
// bar, player lights, mute button, trigger click and touchpad mouse, the battery list and its low
// warnings, and the remapped virtual controller for games.
import { api, type PadBattery, type PadBatteryWarn, type PadConfig } from './api'
import { app, pbool, pv, toast, openOv, setP } from './state.svelte'
import { dndHolds } from './dnd.svelte'
import { THEMES, activeTheme, accentColor } from './theme'
import { layoutFor, layoutText } from './remap'
import { gameFx, gyroCfg, btModeOf, btGameKey } from './ctlfx'
import { playerNumber, players } from './players.svelte'
import { tr, tf } from './lang.svelte'
import { getPads } from './padsrc.svelte'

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
const isPs = (id: string) => /054c|dualsense|dualshock|wireless controller|playstation/i.test(id)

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
export function initPadFx() {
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
      const game = app.launching?.id ?? app.running[0]?.game ?? null
      // from here on (and until the game is gone, however it started) Obsydyn writes nothing to a Bluetooth pad
      api.padGameState(!!game).catch(() => {})
      // a game played with keyboard and mouse gets no virtual controller; the gyro as a stick needs one even with no layout
      const fx = gameFx(game)
      const gy = gyroCfg()
      const l = game && !fx.kbm ? layoutFor(game) : {}
      const layout = Object.keys(l).length ? layoutText(l) : game && !fx.kbm && gy.mode === 'stick' ? '{}' : null
      const hide = pbool('remap_hide', false)
      // Windows, a PlayStation pad over Bluetooth in "Everything": games that cannot read its full report get a virtual controller instead,
      // started before the game and ended with it. The real pad is hidden so nothing is doubled; without that the bridge is not made.
      const choice = game ? pv(btGameKey(game), '') : ''
      const wantBridge = app.platform === 'windows' && !!game && !fx.kbm && btModeOf(false) === 'everything' && btNow.bt && choice !== 'original'
      const key = (layout ?? '') + '|' + hide + '|' + JSON.stringify(fx) + JSON.stringify(gy) + '|' + wantBridge + btNow.enhanced
      if (key === sent) return
      sent = key
      const bridgeLayout = layout ?? (wantBridge ? '{}' : null)
      // the game's trigger and rumble profile and the gyro settings go first, so the virtual controller starts with them
      api.padGameFx(fx.trig, fx.rumble, fx.kbm)
        .then(() => api.padGyro(gy.mode, gy.hold, gy.sens, gy.invX, gy.invY))
        .then(async () => {
          let bridge = wantBridge
          if (bridge) {
            const st = await api.remapStatus()
            if (!st.vigem || !st.hidhide) {
              bridge = false
              toast(!st.vigem ? tr('Everything over Bluetooth needs ViGEmBus. Install it, or choose Only buttons in Settings.') : tr('Everything over Bluetooth needs HidHide to hide the real controller. Install it, or choose Only buttons in Settings.'), 8000)
            }
          }
          let s = await api.remapApply(bridge ? bridgeLayout : layout, bridge ? true : hide, bridge)
          if (bridge && !(s.active && s.hidden)) {
            // never two controllers: when the real one could not be hidden the bridge is taken down again
            s = await api.remapApply(layout, hide, false)
            toast(tr('The real controller could not be hidden, so no virtual controller was made.'), 8000)
            bridge = false
          }
          if (game && !bridge && btNow.bt && btNow.enhanced && choice !== 'original') toast(tr('The controller is in full mode. If the game does not see it, use Reset controller for games in Settings.'), 8000)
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
