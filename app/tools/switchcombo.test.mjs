// node --test tools/
import test from 'node:test'
import assert from 'node:assert/strict'
import { comboStep, comboProgress, newCombo, nextPlayer, HOLD_MS } from '../src/lib/switchcombo.ts'

test('the switch opens once after the hold, and again only after letting go', () => {
  const c = newCombo()
  assert.equal(comboStep(c, true, 1000), false)
  assert.equal(comboStep(c, true, 1000 + HOLD_MS - 1), false)
  assert.equal(comboStep(c, true, 1000 + HOLD_MS), true)
  assert.equal(comboStep(c, true, 1000 + HOLD_MS + 500), false, 'once per hold')
  assert.equal(comboStep(c, false, 5000), false)
  assert.equal(comboStep(c, true, 6000), false)
  assert.equal(comboStep(c, true, 6000 + HOLD_MS), true)
})

test('letting go early starts over', () => {
  const c = newCombo()
  comboStep(c, true, 0); comboStep(c, true, 700); comboStep(c, false, 800)
  assert.equal(comboStep(c, true, 900), false)
  assert.equal(comboStep(c, true, 900 + HOLD_MS - 1), false)
})

test('the ring fills while holding', () => {
  const c = newCombo()
  assert.equal(comboProgress(c, 0), 0)
  comboStep(c, true, 100)
  assert.ok(Math.abs(comboProgress(c, 100 + HOLD_MS / 2) - 0.5) < 1e-9)
  assert.equal(comboProgress(c, 100 + HOLD_MS * 3), 1)
})

test('the next player wraps and skips', () => {
  assert.equal(nextPlayer(3, 0), 1)
  assert.equal(nextPlayer(3, 2), 0)
  assert.equal(nextPlayer(3, 0, -1), 2)
  assert.equal(nextPlayer(3, 0, 1, i => i === 1), 2)
  assert.equal(nextPlayer(1, 0), -1, 'alone')
  assert.equal(nextPlayer(2, 0, 1, i => i === 1), -1, 'nobody else can be chosen')
})
