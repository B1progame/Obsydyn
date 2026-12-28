import test from 'node:test'
import assert from 'node:assert/strict'
import { candidates, lastPlays, BIG } from '../src/lib/makespace.ts'
import { shopOffer, shopStep } from '../src/lib/shopwatch.ts'
import { nudge, clock } from '../src/lib/cliptime.ts'

const DAY = 86400, NOW = 1000 * DAY
const g = id => ({ id, title: id, source: 'steam' })

test('the latest play of any profile counts, and an end of 0 is not a time', () => {
  const m = lastPlays([['a', 10, 100], ['b', 5, 0]], [['a', 1, 300]])
  assert.equal(m.get('a'), 300)
  assert.equal(m.has('b'), false)
})

test('only big games not played for long; unknown is marked, not guessed', () => {
  const sizes = new Map([['old', { bytes: 40 * 1024 ** 3, partial: false }], ['new', { bytes: 90 * 1024 ** 3, partial: false }], ['small', { bytes: BIG - 1, partial: false }], ['never', { bytes: 20 * 1024 ** 3, partial: false }]])
  const last = new Map([['old', NOW - 200 * DAY], ['new', NOW - 2 * DAY], ['small', NOW - 400 * DAY], ['nosize', NOW - 100 * DAY]])
  const r = candidates(['old', 'new', 'small', 'never', 'nosize'].map(g), sizes, last, NOW, 90)
  assert.deepEqual(r.old.map(c => [c.id, c.bytes === null]), [['old', false], ['nosize', true]])
  assert.deepEqual(r.unknown.map(c => [c.id, c.last]), [['never', null]])
})

test('the watched offer is the wish\'s own shop, else the buy offer', () => {
  const offers = [{ store: 'Humble Store', cur: 'USD', price: '$5', cents: 500, off: 0 }, { store: 'GOG', cur: 'EUR', price: '7 €', cents: 700, off: 0 }]
  assert.equal(shopOffer('GOG', offers, 0).store, 'GOG')
  assert.equal(shopOffer('Epic', offers, 0).store, 'Humble Store')
  assert.equal(shopOffer('Epic', offers, null), null)
})

test('a drop is said only within one currency and not on the first look', () => {
  const w = { store: 'GOG', cents: 2000, price: '20 €', off: 0, peak: 2000, soon: false }
  const o = (cents, cur = 'EUR') => ({ store: 'GOG', cur, price: 'x', cents, off: 0 })
  const first = shopStep(w, o(1500))
  assert.equal(first.alert, null)
  assert.equal(shopStep(first.w, o(1200)).alert, 'cheaper')
  assert.equal(shopStep(first.w, o(0)).alert, 'free')
  assert.equal(shopStep(first.w, o(1600)).alert, null)
  assert.equal(shopStep(first.w, o(900, 'USD')).alert, null)
  assert.equal(shopStep(first.w, o(-1)).w, first.w)
})

test('the marks stay inside the clip and never cross', () => {
  assert.equal(nudge('from', -1, 0.2, 10, 30), 0)
  assert.equal(nudge('from', 20, 0, 10, 30), 9.5)
  assert.equal(nudge('to', 50, 0, 10, 30), 30)
  assert.equal(nudge('to', -50, 4, 10, 30), 4.5)
  assert.equal(clock(67.54), '1:07.5')
})
