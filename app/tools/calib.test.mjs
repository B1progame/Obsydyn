import test from 'node:test'
import assert from 'node:assert/strict'
import { clampValues, correction, curve, identity, measuredGamma, shift, steps } from '../src/lib/calibcalc.ts'

test('no choice can make the picture unreadable', () => {
  for (const v of [identity(), { black: 9, white: -1, gamma: [0, 99, NaN], balance: [0, NaN, 5], sat: -3 }, { black: -9, white: NaN, gamma: [1.4, 1.4, 1.4], balance: [0.85, 0.85, 0.85], sat: NaN }]) {
    for (let c = 0; c < 3; c++) {
      assert.ok(curve(v, c, 0) < 0.14 && curve(v, c, 1) > 0.69)
      for (let i = 1; i <= 255; i++) assert.ok(curve(v, c, i / 255) >= curve(v, c, (i - 1) / 255))
    }
  }
  assert.equal(curve(identity(), 0, 0.5), 0.5)
  assert.equal(clampValues({ ...identity(), white: 7 }).white, 1)
})

test('the matched grey tells the gamma, and the correction aims at the target', () => {
  assert.ok(Math.abs(measuredGamma(186) - 2.2) < 0.01)
  assert.ok(Math.abs(correction(186, 2.2) - 1) < 0.01)
  assert.ok(correction(186, 2.4) > 1 && correction(186, 1.8) < 1)
  assert.equal(correction(NaN, 2.2), correction(186, 2.2))
})

test('white balance only turns channels down and keeps one at full', () => {
  let b = [1, 1, 1]
  for (let i = 0; i < 30; i++) b = shift(b, i % 3 ? 1 : -1)
  assert.ok(Math.max(...b) === 1 && Math.min(...b) >= 0.85)
})

test('steps follow what the screen can do', () => {
  assert.ok(!steps(true, false, false).includes('saturation'))
  assert.ok(!steps(false, false, false).includes('gamma'))
  assert.deepEqual(steps(true, true, true), ['intro', 'edges', 'size', 'motion'])
})

test('starting and closing the calibrator takes the kept calibration off only for that time', async () => {
  const src = (await import('node:fs')).readFileSync(new URL('../src/lib/Calibrate.svelte', import.meta.url), 'utf8')
  const start = src.slice(src.indexOf('async function start()'), src.indexOf('async function removeAll()'))
  assert.ok(start.includes('api.calibSuspend(') && !start.includes('calibRemove'))
  assert.ok(src.includes('api.calibResume('))
})
