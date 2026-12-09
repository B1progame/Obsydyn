import type { Scene } from './types'
import { pv } from './state.svelte'

export type ThemeId = 'obsidian' | 'winter' | 'autumn' | 'spring' | 'summer' | 'neon' | 'aurora'
export const THEMES: Record<ThemeId, { name: string; pal: [string, string, string, string]; scene: Scene; fx: string }> = {
  obsidian: { name: 'Obsidian', pal: ['#06070c', '#1b2340', '#3b4a8a', '#9fb4ff'], scene: 'facets', fx: 'motes' },
  winter: { name: 'Winter', pal: ['#0a1426', '#2c4a78', '#8fb8e8', '#e8f4ff'], scene: 'snowpeaks', fx: 'snow' },
  autumn: { name: 'Autumn', pal: ['#14060a', '#5b1220', '#f97316', '#fde68a'], scene: 'ember', fx: 'leaves' },
  spring: { name: 'Spring', pal: ['#1a0a1c', '#6b2a5c', '#f472b6', '#fbcfe8'], scene: 'sakura', fx: 'petals' },
  summer: { name: 'Summer', pal: ['#04141c', '#0a4a63', '#38d6c8', '#fff4b0'], scene: 'ocean', fx: 'fireflies' },
  neon: { name: 'Neon', pal: ['#07020f', '#2a0b52', '#ff4fd8', '#7ef3ff'], scene: 'city', fx: 'stars' },
  aurora: { name: 'Aurora', pal: ['#030814', '#0a3350', '#5eead4', '#c4b5fd'], scene: 'aurora', fx: 'stars' },
}
export const THEME_IDS = Object.keys(THEMES) as ThemeId[]
export const WALLS: (Scene | 'theme' | 'plain')[] = ['theme', 'facets', 'snowpeaks', 'peaks', 'forest', 'city', 'space', 'ocean', 'dunes', 'aurora', 'sakura', 'ember', 'liquid', 'galaxy', 'plain']
export const FX_MODES = ['theme', 'motes', 'snow', 'petals', 'leaves', 'fireflies', 'stars', 'embers', 'off']
export const ACCENTS: { id: string; c: string }[] = [
  { id: 'theme', c: '' }, { id: 'blue', c: '#7aa2ff' }, { id: 'violet', c: '#b69cff' }, { id: 'rose', c: '#ff8fb1' },
  { id: 'amber', c: '#ffb454' }, { id: 'mint', c: '#5eead4' }, { id: 'lime', c: '#b6f06a' },
]

export function seasonTheme(d = new Date()): ThemeId {
  const m = d.getMonth()
  return m === 11 || m < 2 ? 'winter' : m < 5 ? 'spring' : m < 8 ? 'summer' : 'autumn'
}
export function activeTheme(): ThemeId {
  if (pv('auto_season', 'false') === 'true') return seasonTheme()
  const t = pv('theme', 'obsidian') as ThemeId
  return t in THEMES ? t : 'obsidian'
}
export function activeFx(): string {
  const f = pv('fx', 'theme')
  return f === 'theme' ? THEMES[activeTheme()].fx : f
}
export function accentColor(): string {
  const a = ACCENTS.find(x => x.id === pv('accent', 'theme'))
  return a?.c ?? ''
}
