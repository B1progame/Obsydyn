/** "9,99" or "9.99" or "10" in cents; null when it is not a price above zero. */
export function parseTarget(text: string): number | null {
  const m = /^\s*(\d{1,7})(?:[.,](\d{1,2}))?\s*$/.exec(text)
  if (!m) return null
  const cents = Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0'))
  return cents > 0 ? cents : null
}

/** Tells once when the price is at or under the target; rising above it arms the alert again. */
export function targetHit(w: { target?: number; told?: boolean; cents: number; soon: boolean; targetCur?: string }, cur?: string): { told: boolean; alert: boolean } {
  // no price this time, or a target set in another currency: say nothing, and do not arm it again
  if (w.cents < 0 || (w.targetCur && cur && w.targetCur !== cur)) return { told: !!w.told, alert: false }
  const under = !!w.target && !w.soon && w.cents <= w.target
  return { told: under, alert: under && !w.told }
}
