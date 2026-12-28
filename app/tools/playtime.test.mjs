import test from 'node:test'
import assert from 'node:assert/strict'
import { hoursText, shownSecs, ownInYear, grownInYear, yearPlay, knownSince } from '../src/lib/playtime.ts'

test('one total per game, never added twice', () => {
  assert.equal(shownSecs(0, 0, 0), 0)
  // the launcher counted the sessions started through Obsydyn too
  assert.equal(shownSecs(500, 100, 0), 500)
  // hand-entered time is what was played before Obsydyn: it goes on top of Obsydyn's count, not the launcher's
  assert.equal(shownSecs(500, 100, 300), 500)
  assert.equal(shownSecs(100, 100, 300), 400)
  assert.equal(shownSecs(500, 100, NaN), 500)
})

test('whole hours are shown without zero minutes', () => {
  const duration = s => (s >= 3600 ? `${Math.floor(s / 3600)} Std. ${Math.floor((s % 3600) / 60)} Min.` : `${Math.floor(s / 60)} Min.`)
  assert.equal(hoursText(221 * 3600, duration), '221 Std.')
  assert.equal(hoursText(3660, duration), '1 Std. 1 Min.')
  assert.equal(hoursText(0, duration), '0 Min.')
})

const at = (y, m, d, h = 12) => new Date(y, m - 1, d, h).getTime() / 1000

test('a play across New Year is split at local midnight', () => {
  const log = [{ g: 'a', start: at(2026, 12, 31, 23), end: at(2027, 1, 1, 2), secs: 3 * 3600 }]
  assert.equal(ownInYear(log, 2026).a, 3600)
  assert.equal(ownInYear(log, 2027).a, 7200)
})

test('this year: own plays or launcher growth, the larger, never both', () => {
  const history = { a: [[at(2026, 12, 27), 1000], [at(2027, 1, 5), 9000]], b: [[at(2027, 2, 1), 500]], c: [[at(2027, 1, 2), 50], [at(2027, 3, 1), 40]] }
  const log = [{ g: 'a', start: at(2027, 1, 5), end: at(2027, 1, 5) + 3000, secs: 3000 }]
  assert.deepEqual(yearPlay(log, history, 2027), { a: 8000 })
  assert.deepEqual(yearPlay([], history, 2026), {})
  // a game first seen with its hours already there did not get them this year
  assert.equal(grownInYear(history, 2027).b, undefined)
})

test('recorded since', () => {
  assert.equal(knownSince([], at(2026, 12, 27), 2026), at(2026, 12, 27))
  assert.equal(knownSince([], at(2026, 12, 27), 2027), 0)
  assert.equal(knownSince([], 0, 2027), 0)
})
