import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseTarget, targetHit } from '../src/lib/wishtarget.ts'

test('target prices', () => {
  assert.deepEqual(['9,99', '9.5', '10', 'x', '0', ''].map(parseTarget), [999, 950, 1000, null, null, null])
  const w = { target: 1000, cents: 999, soon: false }
  assert.deepEqual(targetHit(w), { told: true, alert: true })
  assert.equal(targetHit({ ...w, told: true }).alert, false)
  assert.equal(targetHit({ ...w, cents: 1500, told: true }).told, false)
  assert.equal(targetHit({ ...w, cents: -1 }).alert, false)
  // a missing price does not arm the alert again, and another currency is never compared
  assert.equal(targetHit({ ...w, cents: -1, told: true }).told, true)
  assert.equal(targetHit({ ...w, targetCur: 'EUR' }, 'JPY').alert, false)
  assert.equal(targetHit({ ...w, targetCur: 'EUR' }, 'EUR').alert, true)
  assert.equal(parseTarget('150000'), 15000000)
})
