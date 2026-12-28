// Which pictures a picture style of the screensaver shows. Shipped pictures lie in public/saver (see CREDITS.md there).
import LIST from './saverlist.json'
import type { SaverStyle } from './savercalc'

/** file: the picture; front: a see-through layer in front of it that moves a little more (our own scenes). */
export interface Shipped { file: string; cat: 'landscapes' | 'earth' | 'space'; title: string; credit: string; front?: string }
export interface SaverPic { title: string; credit: string; front?: string; load: () => Promise<string> }
export const SHIPPED = LIST as Shipped[]

export const shippedFor = (style: SaverStyle, list: Shipped[] = SHIPPED): SaverPic[] =>
  list.filter(p => style === 'mix' || (style === 'landscapes' && p.cat === 'landscapes') || (style === 'space' && p.cat !== 'landscapes'))
    .map(p => ({ title: p.title, credit: p.credit, front: p.front && `/saver/${p.front}`, load: async () => `/saver/${p.file}` }))

export const shuffle = <T>(l: T[], rnd: () => number = Math.random) => l.map(x => [rnd(), x] as const).sort((a, b) => a[0] - b[0]).map(x => x[1])
