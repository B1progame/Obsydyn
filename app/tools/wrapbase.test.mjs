// node --test tools/   (Node 22.6 or newer reads the .ts file directly)
import test from 'node:test'
import assert from 'node:assert/strict'
import { parseBase, makeBase, needsBase, yearlyTotals, baseKey, baseReady } from '../src/lib/wrapbase.ts'

const t = (y, m, d, h = 12) => new Date(y, m - 1, d, h).getTime() / 1000
const H = 3600
const store = (...bs) => y => bs.map(b => parseBase(JSON.stringify(b), new Date(b.at * 1000).getFullYear())).find(b => b && new Date(b.at * 1000).getFullYear() === y) ?? null

test('key and round trip', () => {
  assert.equal(baseKey(2027), 'wrap_base:2027')
  const b = makeBase({ a: 3600.4, b: 0, c: -5, d: NaN }, t(2027, 1, 2))
  assert.deepEqual(b.secs, { a: 3600 })
  assert.deepEqual(parseBase(JSON.stringify(b), 2027), b)
})

test('a baseline from another year, or broken, is not trusted', () => {
  const b = makeBase({ a: 100 }, t(2026, 12, 30))
  assert.equal(parseBase(JSON.stringify(b), 2027), null)
  assert.equal(parseBase('nonsense', 2027), null)
  assert.equal(parseBase('{"at":"x","secs":{}}', 2027), null)
  assert.equal(parseBase('{"at":0,"secs":{}}', 2027), null)
  assert.equal(parseBase(undefined, 2027), null)
})

test('a baseline is wanted until the current year has a good one', () => {
  assert.equal(needsBase(undefined, t(2027, 3, 1)), true)
  assert.equal(needsBase(JSON.stringify(makeBase({}, t(2027, 1, 1))), t(2027, 3, 1)), false)
  assert.equal(needsBase(JSON.stringify(makeBase({}, t(2026, 1, 1))), t(2027, 3, 1)), true)
})

test('this year: now minus the baseline taken at the start', () => {
  const base = makeBase({ sat: 100 * H, forts: 10 * H }, t(2027, 1, 2))
  const r = yearlyTotals(2027, t(2027, 12, 20), { sat: 165 * H, forts: 10 * H, vtol: 3 * H }, store(base))
  assert.deepEqual(r.secs, { sat: 65 * H, vtol: 3 * H })
  assert.equal(r.since, 0)
  assert.equal(r.until, 0)
})

test('a baseline from the first days of January counts as the start of the year', () => {
  const base = makeBase({ a: H }, t(2027, 1, 7, 23))
  assert.equal(yearlyTotals(2027, t(2027, 6, 1), { a: 5 * H }, store(base)).since, 0)
})

test('a late baseline says since when, and needs two weeks first', () => {
  const base = makeBase({ a: H }, t(2027, 3, 10))
  const r = yearlyTotals(2027, t(2027, 12, 1), { a: 4 * H }, store(base))
  assert.equal(r.since, base.at)
  assert.deepEqual(r.secs, { a: 3 * H })
  assert.equal(yearlyTotals(2027, t(2027, 3, 20), { a: 4 * H }, store(base)), null)
})

test('no baseline: nothing to say (all-time stays)', () => {
  assert.equal(yearlyTotals(2027, t(2027, 5, 1), { a: H }, store()), null)
})

test('a past year needs the baseline of the next year', () => {
  const b26 = makeBase({ a: 10 * H }, t(2026, 1, 1))
  assert.equal(yearlyTotals(2026, t(2027, 1, 20), { a: 30 * H }, store(b26)), null)
  const b27 = makeBase({ a: 25 * H, b: 2 * H }, t(2027, 1, 1))
  const r = yearlyTotals(2026, t(2027, 1, 20), { a: 30 * H, b: 9 * H }, store(b26, b27))
  assert.deepEqual(r.secs, { a: 15 * H, b: 2 * H })
  assert.equal(r.until, 0)
})

test('a past year closed late says until when', () => {
  const b26 = makeBase({ a: H }, t(2026, 1, 1))
  const b27 = makeBase({ a: 5 * H }, t(2027, 2, 3))
  const r = yearlyTotals(2026, t(2027, 6, 1), { a: 9 * H }, store(b26, b27))
  assert.equal(r.until, b27.at)
  assert.deepEqual(r.secs, { a: 4 * H })
})

test('a game added later counts from zero; totals that went down count as nothing', () => {
  const base = makeBase({ a: 50 * H, gone: 20 * H }, t(2027, 1, 1))
  const r = yearlyTotals(2027, t(2027, 8, 1), { a: 40 * H, gone: 20 * H, fresh: 7 * H }, store(base))
  assert.deepEqual(r.secs, { fresh: 7 * H })
})

test('a clock that went backwards gives no number', () => {
  const base = makeBase({ a: H }, t(2027, 1, 2))
  assert.equal(yearlyTotals(2027, t(2027, 1, 1), { a: 9 * H }, store(base)), null)
  assert.equal(yearlyTotals(2028, t(2027, 5, 1), { a: 9 * H }, store(base)), null)
})

test('a year with no growth is honestly empty, not all-time', () => {
  const base = makeBase({ a: 5 * H }, t(2027, 1, 1))
  assert.deepEqual(yearlyTotals(2027, t(2027, 6, 1), { a: 5 * H }, store(base)).secs, {})
})

test('a baseline waits until the launchers\' hours are merged for the active profile', () => {
  assert.equal(baseReady(0, 3), false)   // not merged yet, or Steam could not be read
  assert.equal(baseReady(2, 3), false)   // the totals belong to the profile that was active before
  assert.equal(baseReady(3, 3), true)
  assert.equal(baseReady(0, 0), false)
})
