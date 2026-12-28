import test from 'node:test'
import assert from 'node:assert/strict'
import { push, settle } from '../src/lib/backstack.ts'

const ids = l => l.map(x => x.id + (x.fade ? ':' + x.fade : ''))

test('never more than two layers, the last game selected is on top', () => {
  let l = [], n = 0
  for (let i = 0; i < 50; i++) { l = push(l, 'g' + (i % 7), ++n); assert.ok(l.length <= 2); assert.equal(l.at(-1).id, 'g' + (i % 7)) }
  assert.deepEqual(ids(settle(l)), ['g0'])
})

test('a fade cut off keeps its newer picture underneath', () => {
  let l = push([], 'a', 1)
  l = push(l, 'b', 2)
  l = push(l, 'c', 3)
  assert.deepEqual(ids(l), ['b', 'c:in'])
  assert.equal(l[0].key, 2, 'the same element stays, it is not loaded again')
})

test('the same game again changes nothing; a place without a picture fades the last one out', () => {
  const l = push(push([], 'a', 1), 'b', 2)
  assert.equal(push(l, 'b', 3), l)
  const out = push(l, '', 4)
  assert.deepEqual(ids(out), ['b:out'])
  assert.deepEqual(settle(out), [])
  assert.deepEqual(ids(push(out, 'b', 5)), ['b', 'b:in'])
})
