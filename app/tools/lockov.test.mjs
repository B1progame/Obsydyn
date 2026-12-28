import test from 'node:test'
import assert from 'node:assert/strict'
import { mayOpen } from '../src/lib/lockov.ts'

test('nothing of a player opens over the PIN at the start', () => {
  for (const n of ['find', 'control', 'settings', 'bootgame', 'storefind', 'friends', 'talk']) assert.equal(mayOpen(n, ['who'], true), false, n)
  for (const n of ['parentpin', 'kidcode', 'padfull', 'restorefail']) assert.equal(mayOpen(n, ['who'], true), true, n)
})
test('the picker opened by choice blocks nothing', () => assert.equal(mayOpen('find', ['who'], false), true))
test('search and control center stay shut over the time lock', () => {
  assert.equal(mayOpen('find', ['kidlock'], false), false)
  assert.equal(mayOpen('control', ['kidlock'], false), false)
  assert.equal(mayOpen('kidcode', ['kidlock'], false), true)
})
