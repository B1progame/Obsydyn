import test from 'node:test'
import assert from 'node:assert/strict'
import { slowly, steps, drifts, calmDrift, TICK } from '../src/lib/slow.ts'

// a screen with 165 pictures a second
let now = 0
globalThis.requestAnimationFrame = f => setTimeout(() => f((now = performance.now())), 6)
globalThis.cancelAnimationFrame = clearTimeout
const nap = ms => new Promise(r => setTimeout(r, ms))

test('the specks move equally fast at 40, 60 and 165 pictures a second', () => {
  for (const hz of [40, 60, 165]) {
    let left = 0, all = 0
    for (let i = 0; i < hz * 10; i++) { const [n, l] = steps(1000 / hz, left); left = l; all += n }
    assert.ok(Math.abs(all - 600) <= 1, `${hz} Hz: ${all}`)
  }
  assert.ok(steps(60000, 0)[0] <= 6, 'a long pause is not caught up')
})
test('the calm clock is far slower than the screen, and stops when nobody needs it', async () => {
  let a = 0, b = 0
  const s1 = slowly(() => a++), s2 = slowly(() => b++, 2)
  await nap(600); s1(); s2()
  const at = a
  assert.ok(a > 5 && a <= 600 / TICK, `ticks ${a}`); assert.ok(Math.abs(a / 2 - b) <= 1, `${a} ${b}`)
  await nap(120); assert.equal(a, at)
})
test('only endless slow drifts are taken over, and they rest when told', async () => {
  assert.equal(drifts(70000, Infinity), true); assert.equal(drifts(900, Infinity), false); assert.equal(drifts(70000, 1), false); assert.equal(drifts('auto', Infinity), false)
  const mk = (duration, iterations) => ({ playState: 'running', currentTime: 100, effect: { getTiming: () => ({ duration, iterations }) }, pause() { this.playState = 'paused' } })
  const drift = mk(70000, Infinity), spin = mk(900, Infinity)
  globalThis.document = { getAnimations: () => [drift, spin] }
  let rest = false
  const stop = calmDrift(() => rest)
  await nap(400); assert.equal(drift.playState, 'paused'); assert.ok(drift.currentTime > 300 && drift.currentTime < 520, String(drift.currentTime)); assert.equal(spin.playState, 'running'); assert.equal(spin.currentTime, 100)
  rest = true; await nap(40); const at = drift.currentTime; await nap(150); stop(); assert.equal(drift.currentTime, at)
})
