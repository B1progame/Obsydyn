import test from 'node:test'
import assert from 'node:assert/strict'
import { rowsOf } from '../src/lib/navrows.ts'

// measured in the browser at 1920x1080 on "Who is playing?": two profiles, their options buttons, add profile, add guest
const rect = (name, left, top, width, height) => ({ name, r: { left, top, width, height, right: left + width, bottom: top + height }, cx: left + width / 2, cy: top + height / 2 })
const picker = [
  rect('one', 482, 395, 200, 241), rect('one-dots', 556, 644, 52, 44),
  rect('two', 734, 395, 200, 241), rect('two-dots', 808, 644, 52, 44),
  rect('add', 986, 395, 200, 293), rect('guest', 1238, 395, 200, 293),
]

test('left and right go card to card, the options buttons are a row of their own', () => {
  assert.deepEqual(rowsOf(picker).map(r => r.its.map(i => i.name)), [['one', 'two', 'add', 'guest'], ['one-dots', 'two-dots']])
})

test('things side by side of different heights stay one row', () => {
  const hero = [rect('play', 96, 560, 217, 72), rect('fav', 327, 560, 72, 72), rect('chip', 420, 575, 100, 40)]
  assert.equal(rowsOf(hero).length, 1)
})
