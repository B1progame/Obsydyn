// The price alert for wishlist games from shops other than Steam, on the prices the app already gets.
export type ShopOffer = { store: string; cur: string; price: string; cents: number; off: number }
export type ShopWish = { store: string; cents: number; price: string; off: number; peak: number; soon: boolean; shopCur?: string }

/** The offer to watch: the wish's own shop, else the one the Buy button would open. */
export function shopOffer(store: string, offers: ShopOffer[], buy?: number | null): ShopOffer | null {
  const plain = (s: string) => s.toLowerCase().replace(/[^a-z]/g, '').replace(/(games)?store$/, '').replace(/games$/, '')
  return offers.find(o => plain(o.store) === plain(store)) ?? (buy !== null && buy !== undefined ? offers[buy] : undefined) ?? null
}

/**
 * The wish with today's price, and what to say. Prices are only compared in one currency: the first
 * look, and a change of currency, just remember the figure.
 */
export function shopStep<W extends ShopWish>(w: W, o: ShopOffer): { w: W; alert: 'cheaper' | 'free' | null } {
  if (o.cents < 0) return { w, alert: null }
  const same = w.shopCur === o.cur
  const next = { ...w, cents: o.cents, off: o.off, price: o.price, soon: false, shopCur: o.cur, peak: same ? Math.max(w.peak, o.cents) : o.cents }
  if (!same || w.cents <= 0 || o.cents >= w.cents) return { w: next, alert: null }
  return { w: next, alert: o.cents === 0 ? 'free' : 'cheaper' }
}
