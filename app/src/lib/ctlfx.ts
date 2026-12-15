// Per-game controller extras and gyro aiming: what is saved in the profile's settings and what the app is told.
import { pv, pbool } from './state.svelte'

/** The adaptive trigger presets of a DualSense, chosen per game. Off (nothing set) is the default. */
export const TRIGGERS: [string, string][] = [['off', 'Off'], ['soft', 'Soft resistance'], ['weapon', 'Weapon'], ['bow', 'Bow']]
/** Rumble strength in percent for a game; '' leaves the game's own rumble alone. */
export const RUMBLES: [string, string][] = [['', 'As the game asks'], ['0', 'Off'], ['50', 'Gentle'], ['100', 'Normal'], ['150', 'Strong']]

export const trigKey = (id: string) => 'trig:' + id
export const rumbleKey = (id: string) => 'rumble:' + id
export const kbmKey = (id: string) => 'kbm:' + id

export type GameFx = { trig: string; rumble: number; kbm: boolean }
export const NO_FX: GameFx = { trig: 'off', rumble: 100, kbm: false }
export function gameFx(id: string | null | undefined): GameFx {
  if (!id) return NO_FX
  const t = pv(trigKey(id)), r = pv(rumbleKey(id))
  return { trig: TRIGGERS.some(x => x[0] === t) ? t : 'off', rumble: r === '' ? 100 : Math.max(0, Math.min(150, Number(r) || 0)), kbm: pbool(kbmKey(id), false) }
}

/** The buttons that can be held to switch the gyro on (names of the remap list). */
export const GYRO_HOLD = ['', 'lb', 'rb', 'lt', 'rt', 'l3', 'r3'] as const
export const GYRO_SENS: [string, string][] = [['0.5', '0.5x'], ['0.75', '0.75x'], ['1', '1x'], ['1.5', '1.5x'], ['2', '2x'], ['3', '3x']]

export type GyroCfg = { mode: 'off' | 'mouse' | 'stick'; hold: string; sens: number; invX: boolean; invY: boolean }
/** `gyro` is the switch, `gyro_mode` says what it steers, `gyro_hold` is the button that has to be held. */
export function gyroCfg(): GyroCfg {
  const on = pbool('gyro', false)
  const m = pv('gyro_mode', 'mouse')
  const hold = pv('gyro_hold', '')
  const s = Number(pv('gyro_sens', '1'))
  return { mode: on ? (m === 'stick' ? 'stick' : 'mouse') : 'off', hold: (GYRO_HOLD as readonly string[]).includes(hold) ? hold : '', sens: Number.isFinite(s) && s > 0 ? s : 1, invX: pbool('gyro_invx', false), invY: pbool('gyro_invy', false) }
}
