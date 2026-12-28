import test from 'node:test'
import assert from 'node:assert/strict'
import { frameDue, mayShow, playlist, parseOwners } from '../src/lib/framecalc.ts'

test('off by default, never while something is going on', () => {
  assert.equal(frameDue(10 ** 9, 0, 0, false), false)
  assert.equal(frameDue(600_000, 0, 10, false), true)
  assert.equal(frameDue(599_999, 0, 10, false), false)
  assert.equal(frameDue(10 ** 9, 0, 5, true), false)
})

test('a picture belongs to who took it', () => {
  const owners = { a: 1, b: 2 }
  const child = { id: 2, adult: false, alone: false, claimOld: true }
  const adult = { id: 1, adult: true, alone: false, claimOld: false }
  assert.equal(mayShow('a', owners, child), false)
  assert.equal(mayShow('b', owners, child), true)
  assert.equal(mayShow('old', owners, child), false)
  assert.equal(mayShow('old', owners, adult), false)
  assert.equal(mayShow('old', owners, { ...adult, claimOld: true }), true)
  assert.equal(mayShow('b', owners, { ...adult, claimOld: true }), false)
  assert.equal(mayShow('old', owners, { ...adult, alone: true }), true)
  assert.deepEqual(parseOwners('[1]'), {})
})

test('playlist takes turns', () => {
  assert.deepEqual(playlist([1], [2, 3], () => 0), [1, 2, 1, 3])
  assert.deepEqual(playlist([], [2], () => 0), [2])
  assert.deepEqual(playlist([], []), [])
})
