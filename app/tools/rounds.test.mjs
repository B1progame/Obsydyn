import { test } from 'node:test'
import assert from 'node:assert/strict'
import { tagOf, plain, tagged, keep, gameIn, answered } from '../src/lib/rounds.ts'

test('a marker travels with the sentence and nobody sees it', () => {
  const at = 1766520000000
  const s = 'Game round: Hades, Tue 20:00. Are you in?'
  const t = tagged(s, 'r', at)
  assert.deepEqual(tagOf(t), { kind: 'r', min: at / 60000 })
  assert.equal(plain(t), s)
  assert.match(t.slice(s.length), /^[\u200b\u200c\u2063]+$/)
  assert.equal(t.trim(), t)
  assert.equal(tagOf(tagged(s, 'n', at)).kind, 'n')
  assert.equal(tagOf('meet me at #r29442000'), null)
})

test('old rounds go, a repeated one is kept once', () => {
  const now = 10_000_000_000
  const list = keep([{ at: now - 7200000, title: 'Old' }, { at: now + 1000, title: 'A' }], now, { at: now + 1000, title: 'A' })
  assert.deepEqual(list, [{ at: now + 1000, title: 'A' }])
})

test('the longest installed title wins, and my answer is found', () => {
  const games = [{ title: 'Portal' }, { title: 'Portal 2' }]
  assert.equal(gameIn('Game round: Portal 2, now.', games).title, 'Portal 2')
  const msgs = [{ mine: false, text: tagged('x', 'r', 29442000 * 60000) }, { mine: true, text: tagged('in', 'y', 29442000 * 60000) }]
  assert.equal(answered(msgs, 29442000), 'y')
  assert.equal(answered(msgs, 29442001), null)
})
