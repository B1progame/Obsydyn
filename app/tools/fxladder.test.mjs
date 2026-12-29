import test from 'node:test'
import assert from 'node:assert/strict'
import { bad, climb, fresh, measure, pack, unpack, steady30, KEEP } from '../src/lib/fxladder.ts'
import { begin, proven, pace } from '../src/lib/land/pace.ts'

const at = (ms, n = 90) => Array(n).fill(ms)
const smooth = at(16.7, 180), slow = at(30), thirty = at(33.3)
// one picture in eight hangs: the average is still fine
const stutter = Array.from({ length: 160 }, (_, i) => (i % 8 ? 16.7 : 60))

test('average and long pictures are both seen', () => {
  assert.equal(bad(smooth, false), false)
  assert.equal(bad(slow, false), true)
  assert.ok(measure(stutter).fps > 44); assert.equal(bad(stutter, false), true)
  assert.equal(bad([], false), false)
  assert.equal(steady30(thirty), true); assert.equal(steady30(slow), false); assert.equal(steady30(stutter), false)
})
test('one step at a time, never down, and nothing above the top', () => {
  let l = climb(fresh(), slow, false)
  assert.equal(l.step, 1)
  assert.equal(climb(l, smooth, false).step, 1)
  l = climb(l, slow, false)
  assert.equal(l.step, 2)
  assert.equal(climb(l, slow, false).step, 2)
})
test('a real 30 Hz screen keeps its glass', () => {
  let l = climb(fresh(), thirty, false)
  assert.deepEqual([l.step, l.probe], [1, true])
  assert.equal(climb(l, thirty, true), l)
  l = climb(l, thirty, false)
  assert.deepEqual([l.step, l.hz30], [0, true])
  assert.equal(climb(l, thirty, false).step, 0)
  assert.equal(climb(climb(l, thirty, true), thirty, true).step, 0)
  assert.equal(climb(l, at(60), false).step, 1)
})
test('a landscape that held the screen at 30 stays still', () => {
  const l = climb(climb(fresh(), thirty, false), smooth, false)
  assert.deepEqual([l.step, l.hz30, l.probe], [1, false, false])
  assert.equal(climb(climb(fresh(), thirty, false), slow, false).step, 2)
})
test('while moving it takes two bad measurements in a row', () => {
  assert.equal(climb(fresh(), slow, true).step, 0)
  const idle = climb(fresh(), smooth, false)
  const one = climb(idle, stutter, true)
  assert.equal(one.step, 0)
  assert.equal(climb(one, smooth, true).strikes, 0)
  assert.equal(climb(climb(one, smooth, false), stutter, true).step, 1)
})
test('remembered for some days and for this version only', () => {
  const l = climb(fresh(), slow, false), s = pack(l, '1.2', 1000)
  assert.equal(unpack(s, '1.2', 2000).step, 1)
  assert.equal(unpack(s, '', 2000).step, 1)
  assert.equal(unpack(s, '1.3', 2000).step, 0)
  assert.equal(unpack(s, '1.2', 1000 + KEEP).step, 0)
  assert.equal(unpack(null, '1.2', 2000).step, 0)
  assert.equal(unpack('junk', '', 2000).step, 0)
  assert.equal(unpack(pack({ ...fresh(1), probe: true }, '1.2', 1000), '1.2', 2000).step, 0)
})
test('Linux begins light and goes up only when that was cheap', () => {
  assert.equal(begin(null, 5000, true), 0); assert.equal(begin(null, 5000, false), 2)
  assert.equal(proven(null, 5000, true, 0, 4), 1); assert.equal(proven(null, 5000, true, 0, 10), 0)
  assert.equal(proven('0|4000', 5000, true, 0, 4), null); assert.equal(proven(null, 5000, false, 0, 4), null)
  assert.equal(begin('1|4000', 5000, true), 1); assert.equal(begin('2|4000', 5000, true), 1); assert.equal(begin('-1|4000', 5000, true), -1)
  assert.equal(begin('1|0', KEEP * 2, true), 0)
  assert.equal(pace(5), 1); assert.equal(pace(5, true), 2); assert.equal(pace(3, true), 1)
})
