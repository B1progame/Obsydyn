// Which live landscapes there are, how much this graphics card can take, and whether one is on screen right now.
import type { Quality } from './kit'
import { begin, proven } from './pace'

const files = import.meta.glob<{ default: import('./kit').Build }>('./scenes/*.ts')
export const hasLand = (scene: string) => `./scenes/${scene}.ts` in files
export const loadLand = async (scene: string) => (await files[`./scenes/${scene}.ts`]()).default

/** True while a live landscape is on screen: the light fields and drifting specks of the drawn wallpapers then rest. */
export const land = $state({ on: false })

const KEY = 'obs-land'
export const onLinux = () => /Linux/.test(navigator.userAgent)
export const quality = () => begin(localStorage.getItem(KEY), Date.now(), onLinux())
/** A careful first start on Linux: the next one may be a step finer if this one was cheap. */
export function prove(q: Quality, ms: number) { const next = proven(localStorage.getItem(KEY), Date.now(), onLinux(), q, ms); if (next !== null) setQuality(next) }
export function setQuality(q: Quality | -1) { try { localStorage.setItem(KEY, `${q}|${Date.now()}`) } catch { /* asked again next time */ } }
