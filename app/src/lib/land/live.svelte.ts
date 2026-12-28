// Which live landscapes there are, how much this graphics card can take, and whether one is on screen right now.
import type { Quality } from './kit'
import { recall } from './pace'

const files = import.meta.glob<{ default: import('./kit').Build }>('./scenes/*.ts')
export const hasLand = (scene: string) => `./scenes/${scene}.ts` in files
export const loadLand = async (scene: string) => (await files[`./scenes/${scene}.ts`]()).default

/** True while a live landscape is on screen: the light fields and drifting specks of the drawn wallpapers then rest. */
export const land = $state({ on: false })

const KEY = 'obs-land'
// Linux draws through more layers: it begins one step lower
const best = (): Quality => (/Linux/.test(navigator.userAgent) ? 1 : 2)
export const quality = () => recall(localStorage.getItem(KEY), Date.now(), best())
export function setQuality(q: Quality | -1) { try { localStorage.setItem(KEY, `${q}|${Date.now()}`) } catch { /* asked again next time */ } }
