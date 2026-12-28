import type { Scene } from './types'
import { pv } from './state.svelte'
import { readableAccent } from './wallcontrast'

export type ThemeId = 'obsidian' | 'winter' | 'autumn' | 'spring' | 'summer' | 'neon' | 'aurora' | 'graphite' | 'dusk' | 'forest' | 'rose'
export const THEMES: Record<ThemeId, { name: string; pal: [string, string, string, string]; scene: Scene; fx: string }> = {
  obsidian: { name: 'Obsidian', pal: ['#06070c', '#1b2340', '#3b4a8a', '#9fb4ff'], scene: 'facets', fx: 'motes' },
  winter: { name: 'Winter', pal: ['#0a1426', '#2c4a78', '#8fb8e8', '#e8f4ff'], scene: 'snowpeaks', fx: 'snow' },
  autumn: { name: 'Autumn', pal: ['#14060a', '#5b1220', '#f97316', '#fde68a'], scene: 'ember', fx: 'leaves' },
  spring: { name: 'Spring', pal: ['#1a0a1c', '#6b2a5c', '#f472b6', '#fbcfe8'], scene: 'sakura', fx: 'petals' },
  summer: { name: 'Summer', pal: ['#04141c', '#0a4a63', '#38d6c8', '#fff4b0'], scene: 'ocean', fx: 'fireflies' },
  neon: { name: 'Neon', pal: ['#07020f', '#2a0b52', '#ff4fd8', '#7ef3ff'], scene: 'city', fx: 'stars' },
  aurora: { name: 'Aurora', pal: ['#030814', '#0a3350', '#5eead4', '#c4b5fd'], scene: 'aurora', fx: 'stars' },
  graphite: { name: 'Graphite', pal: ['#08090b', '#23262d', '#596070', '#d7dbe4'], scene: 'liquid', fx: 'off' },
  dusk: { name: 'Dusk', pal: ['#0d0918', '#33214d', '#a1628f', '#f3c9a8'], scene: 'dunes', fx: 'motes' },
  forest: { name: 'Forest', pal: ['#04100b', '#123528', '#3f8f6b', '#cfe9c9'], scene: 'forest', fx: 'fireflies' },
  rose: { name: 'Rose quartz', pal: ['#140b10', '#4a2436', '#c97d95', '#f6dde3'], scene: 'peaks', fx: 'motes' },
}
export const THEME_IDS = Object.keys(THEMES) as ThemeId[]
/** Backgrounds that are not drawn scenes (OwnWall.svelte). */
export const OWN_WALLS = ['gradient', 'picture', 'gameart']
export const WALL_NAMES: Record<string, string> = { gradient: 'Calm gradient', picture: 'My picture', gameart: 'Game art',
  facets: 'Obsidian shore', snowpeaks: 'Winter mountains', peaks: 'Rose mountains', forest: 'Misty forest', city: 'Neon city',
  space: 'Alien moon', ocean: 'Summer bay', dunes: 'Desert dunes', aurora: 'Northern lights', sakura: 'Cherry blossom',
  ember: 'Autumn lake', liquid: 'Ink mountains', galaxy: 'Milky Way', maple: 'Maple stairs', bamboo: 'Bamboo grove',
  fields: 'Golden fields', glacier: 'Glacier lagoon', lighthouse: 'Lighthouse', canyon: 'Red canyon', volcano: 'Volcano',
}
export const WALLS: (Scene | 'theme' | 'plain' | 'gradient' | 'picture' | 'gameart')[] = ['theme', 'gradient', 'picture', 'gameart', 'facets', 'snowpeaks', 'peaks', 'forest', 'city', 'space', 'ocean', 'dunes', 'aurora', 'sakura', 'ember', 'liquid', 'galaxy', 'maple', 'bamboo', 'fields', 'glacier', 'lighthouse', 'canyon', 'volcano', 'plain']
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
/** A colour the player chose for themselves (Colour and look): `accent` is "custom" and `accent_hex` holds it. */
export const HEX = /^#[0-9a-f]{6}$/i
export function accentColor(): string {
  if (pv('accent', 'theme') === 'custom' && HEX.test(pv('accent_hex'))) return readableAccent(pv('accent_hex'))
  const a = ACCENTS.find(x => x.id === pv('accent', 'theme'))
  return a?.c ?? ''
}
