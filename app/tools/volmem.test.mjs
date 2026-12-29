import test from 'node:test'
import assert from 'node:assert/strict'
import { keep, release } from '../src/lib/volmem.ts'

test('one game: the old volume comes back', () => {
  const l = []
  keep(l, 'a', 0.5, ['a'])
  assert.deepEqual(release(l, 'a'), { own: true, back: 0.5 })
})

test('two games, the newer one closes first', () => {
  const l = []
  keep(l, 'a', 0.5, ['a'])
  keep(l, 'b', 0.8, ['a', 'b'])
  assert.deepEqual(release(l, 'b'), { own: true, back: 0.8 })
  assert.deepEqual(release(l, 'a'), { own: true, back: 0.5 })
})

test('two games, the older one closes first', () => {
  const l = []
  keep(l, 'a', 0.5, ['a'])
  keep(l, 'b', 0.8, ['a', 'b'])
  assert.deepEqual(release(l, 'a'), { own: false, back: null })
  assert.deepEqual(release(l, 'b'), { own: true, back: 0.5 })
})

test('a start that never ran leaves nothing wrong behind, a repeated start keeps the first volume', () => {
  const l = []
  keep(l, 'a', 0.5, [])
  keep(l, 'b', 0.3, ['b'])
  assert.deepEqual(release(l, 'b'), { own: true, back: 0.5 })
  keep(l, 'c', 0.5, ['c'])
  keep(l, 'c', 0.9, ['c'])
  assert.deepEqual(release(l, 'c'), { own: true, back: 0.5 })
})
