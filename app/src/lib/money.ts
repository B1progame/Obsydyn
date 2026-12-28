// One currency in the Store: the one of the person's region. Steam already answers in it; the other stores
// (CheapShark) answer in US dollars, which are converted with the European Central Bank's daily rate and
// marked with ≈. Without a rate they stay dollars and say so (US$).

import { api } from './api'

const REGION = 'obsydyn.region', FX = 'obsydyn.fx'
const EURO = 'de at fr es it nl be pt fi ie gr sk si lt lv ee lu cy mt hr'.split(' ')
const OTHER: Record<string, string> = { gb: 'GBP', ch: 'CHF', pl: 'PLN', se: 'SEK', no: 'NOK', dk: 'DKK', cz: 'CZK', hu: 'HUF', ro: 'RON', ca: 'CAD', au: 'AUD', nz: 'NZD', br: 'BRL', jp: 'JPY', in: 'INR', tr: 'TRY', mx: 'MXN' }
export const currencyOf = (cc: string) => (EURO.includes(cc) ? 'EUR' : OTHER[cc] ?? 'USD')

const read = (k: string) => { try { return localStorage.getItem(k) ?? '' } catch { return '' } }
const write = (k: string, v: string) => { try { localStorage.setItem(k, v) } catch {} }

/** The country from the system's region settings, as far as it is known yet. */
export const systemRegion = () => read(REGION)
export async function loadRegion() {
  const r = await api.userRegion().catch(() => null)
  if (r) write(REGION, r)
}
void loadRegion()

type Fx = { cur: string; rate: number; t: number }
function kept(cur: string): Fx | null {
  try { const f = JSON.parse(read(FX) || 'null') as Fx | null; return f && f.cur === cur && f.rate > 0 ? f : null } catch { return null }
}
/** Fetches the rate when the one kept is older than a day; an older one stays good while offline. */
export async function loadRate(cc: string) {
  const cur = currencyOf(cc)
  const old = kept(cur)
  if (cur === 'USD' || (old && Date.now() - old.t < 86_400_000)) return
  const rate = await api.usdRate(cur).catch(() => null)
  if (rate) write(FX, JSON.stringify({ cur, rate, t: Date.now() }))
}

/** The kept rate from US dollars into the region's currency (1 without one). */
export const rateOf = (cc: string) => kept(currencyOf(cc))?.rate ?? 1

const DOLLARS = /^(?:US)?\$\s?(\d+(?:\.\d{1,2})?)$/
/** A price as shown: dollar prices turned into the region's currency. Anything else stays as it is. */
export function price(text: string, cc: string): string {
  const cur = currencyOf(cc), m = DOLLARS.exec(text ?? '')
  if (!m || cur === 'USD') return text
  const f = kept(cur)
  if (!f) return text.startsWith('US') ? text : 'US' + text
  return '≈ ' + new Intl.NumberFormat(cc === 'de' || cc === 'at' ? 'de-DE' : 'en-' + cc.toUpperCase(), { style: 'currency', currency: cur }).format(Number(m[1]) * f.rate)
}

/** A list entry or offer with its prices (and cents, for sorting and "lowest") in the region's currency. */
export function inRegion<T extends { price?: string; was?: string; cents?: number; cur?: string }>(it: T, cc: string): T {
  const p = price(it.price ?? '', cc)
  if (p === (it.price ?? '') || !p.startsWith('≈')) return { ...it, price: p, was: price(it.was ?? '', cc) }
  const cur = currencyOf(cc), rate = kept(cur)!.rate
  return { ...it, price: p, was: price(it.was ?? '', cc), ...(it.cents != null && it.cents > 0 ? { cents: Math.round(it.cents * rate) } : {}), ...(it.cur ? { cur } : {}) }
}
