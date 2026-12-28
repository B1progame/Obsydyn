// The voice effect as the app's screens see it. On Windows the website's code (web/call/noise/) does all of it;
// on Linux the call engine does the sound and this side only keeps the choice.
import './web/call/mic.svelte' // tells noise.ts whose choice this is
import { EFFECTS, onNoise, setVoice, setVoiceRemember, voiceBroken, voiceEffect, voiceEnd, voiceLive, voiceRemember, voiceSupported, type Effect } from './web/call/noise/noise'
import { app as me } from './web/call/state.svelte'
import { remote } from './remote.svelte'

export type { Effect }
export const VOICES: Effect[] = ['', ...EFFECTS]
/** English names: the keys of the app's translations */
export const VOICE_NAMES: Record<string, string> = { '': 'Normal', deep: 'Deep', high: 'High', giant: 'Giant', robot: 'Robot', alien: 'Alien', radio: 'Walkie-talkie', cave: 'Cave', whisper: 'Whisper' }

// what localStorage and noise.ts know is not reactive by itself
const seen = $state({ changes: 0, engine: '' as Effect })
onNoise(() => seen.changes++)

const key = (what: string) => `voice.app.${what}:${me.user?.id ?? ''}`
const read = (what: string) => { try { return localStorage.getItem(key(what)) ?? '' } catch { return '' } }
const write = (what: string, value: string) => { try { value ? localStorage.setItem(key(what), value) : localStorage.removeItem(key(what)) } catch {} }
const look = () => (void seen.changes, void me.user?.id)

export const voiceHere = () => remote.on || voiceSupported()
export const voiceKept = () => (look(), remote.on ? read('keep') === '1' : voiceRemember())
/** what is chosen: none, unless picked for this call or kept on the person's word */
export function voiceChoice(): Effect {
  look()
  if (!remote.on) return voiceEffect()
  return voiceKept() ? (EFFECTS.find(e => e === read('pick')) ?? '') : seen.engine
}
/** do the others get a changed voice just now? */
export const voiceOn = () => (look(), remote.on ? remote.voiceLive : voiceLive())
export const voiceFailed = () => voiceChoice() !== '' && (look(), remote.on ? remote.voiceFailed : voiceBroken())

export function pickVoice(effect: Effect) {
  if (!remote.on) void setVoice(effect)
  else {
    seen.engine = effect
    remote.voiceFailed = false
    if (voiceKept()) write('pick', effect)
  }
  seen.changes++
}
export function keepVoice(on: boolean) {
  if (!remote.on) setVoiceRemember(on)
  else {
    const now = voiceChoice()
    write('keep', on ? '1' : '')
    write('pick', on ? now : '')
    seen.engine = now
  }
  seen.changes++
}
/** no call and no party any more */
export function voiceOver() {
  if (!remote.on) voiceEnd()
  else seen.engine = ''
  seen.changes++
}
