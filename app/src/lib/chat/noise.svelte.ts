// The switch "Remove background noise": each account's own choice on this device, off by default. The work is
// the website's (web/call/noise/); on Linux the call engine does it and this side only keeps the choice.
import './web/call/mic.svelte' // tells noise.ts whose choice this is
import { noiseState, noiseSupported, noiseWanted, onNoise, setNoise } from './web/call/noise/noise'
import { app as me } from './web/call/state.svelte'
import { remote } from './remote.svelte'

// what localStorage and noise.ts know is not reactive by itself
const seen = $state({ changes: 0, failed: false })
onNoise(() => (seen.failed = noiseState() === 'failed'))

export const noiseHere = () => remote.on || noiseSupported()
export const noiseOn = () => (void seen.changes, void me.user?.id, noiseWanted())
export const noiseFailed = () => noiseOn() && (remote.on ? remote.noiseFailed : seen.failed)
export function toggleNoise() {
  seen.failed = false
  remote.noiseFailed = false
  void setNoise(!noiseWanted())
  seen.changes++
}
