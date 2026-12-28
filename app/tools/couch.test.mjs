import test from 'node:test'
import assert from 'node:assert/strict'
import { joinSpeech, idleDue, wokeUp, wakeProblems } from '../src/lib/couchcalc.ts'

test('spoken parts are tidied and capped', () => {
  assert.equal(joinSpeech(['Text size\nLarge', '', null, 'On']), 'Text size. Large. On')
  assert.equal(joinSpeech(['Ready.', 'Go']), 'Ready. Go')
  assert.equal(joinSpeech(['a'.repeat(900)]).length, 600)
})
test('sleep is only offered when on, idle and not busy', () => {
  assert.equal(idleDue(16 * 60_000, 0, 15, false), true)
  assert.equal(idleDue(14 * 60_000, 0, 15, false), false)
  assert.equal(idleDue(99 * 60_000, 0, 0, false), false)
  assert.equal(idleDue(99 * 60_000, 0, 15, true), false)
})
test('a slowed timer is not a wake, a long gap is', () => {
  assert.equal(wokeUp(0, 61_000), false)
  assert.equal(wokeUp(0, 600_000), true)
})
test('after waking only real gaps are named', () => {
  assert.deepEqual(wakeProblems({ online: true, offlineMode: false, hadPad: false, pad: false }), [])
  assert.deepEqual(wakeProblems({ online: false, offlineMode: true, hadPad: true, pad: true }), [])
  assert.deepEqual(wakeProblems({ online: false, offlineMode: false, hadPad: true, pad: false }), ['no network connection', 'no controller'])
})
