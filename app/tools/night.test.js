import { test } from 'node:test'
import assert from 'node:assert/strict'
import { inNight } from '../src/lib/nighttime.ts'

test('the night runs over midnight', () => {
  assert.ok(inNight(21, 7, 22 * 60) && inNight(21, 7, 3 * 60) && !inNight(21, 7, 7 * 60) && !inNight(21, 7, 12 * 60))
  assert.ok(inNight(1, 5, 60) && !inNight(1, 5, 5 * 60) && !inNight(8, 8, 8 * 60))
})
