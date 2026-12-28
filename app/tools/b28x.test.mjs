import { test } from 'node:test'
import assert from 'node:assert/strict'
import { isChild, speakable, addNotes, readLog, watchDue, WATCH_EVERY } from '../src/lib/pricewatch.ts'
import { inNight, nightId } from '../src/lib/nighttime.ts'
import { onScreen, roomChanges, saveRoom, forgetRoom, readRooms, safeScale } from '../src/lib/rooms.ts'
import { contrast, minDim, wallDim, brightLevel, readableAccent } from '../src/lib/wallcontrast.ts'

test('price lines: one per game, and a child is not urged to buy', () => {
  const ev = [{ kind: 'cheaper', w: { id: 'a' } }, { kind: 'target', w: { id: 'a' } }, { kind: 'released', w: { id: 'b' } }]
  assert.deepEqual(speakable(ev, false).map(e => e.kind), ['target', 'released'])
  assert.deepEqual(speakable(ev, true).map(e => e.kind), ['released'])
  assert.ok(isChild('true', 'all') && isChild('false', '12') && !isChild('', 'all') && !isChild('', ''))
})
test('the same drop is kept once, old lines leave, broken data is empty', () => {
  const n = (at, price = '9') => ({ id: 'a', title: 'A', price, kind: 'target', at })
  const now = 100 * 86400_000
  assert.equal(addNotes([n(now - 1000)], [n(now)], now).length, 1)
  assert.equal(addNotes([n(now - 40 * 86400_000, '5')], [n(now)], now).length, 1)
  assert.deepEqual(readLog('nonsense'), [])
})
test('background watch only when switched on and due', () => {
  assert.equal(watchDue(false, 0, 1e12), false)
  assert.equal(watchDue(true, 1000, 1000 + WATCH_EVERY - 1), false)
  assert.equal(watchDue(true, 1000, 1000 + WATCH_EVERY), true)
})
test('a night over midnight belongs to its evening', () => {
  assert.ok(inNight(21, 7, 22 * 60) && inNight(21, 7, 3 * 60) && !inNight(21, 7, 12 * 60))
  assert.equal(nightId(21, 7, 22 * 60, new Date(2026, 11, 24)), '2026-12-24')
  assert.equal(nightId(21, 7, 3 * 60, new Date(2026, 11, 25)), '2026-12-24')
  assert.equal(nightId(21, 7, 3 * 60, new Date(2027, 0, 1)), '2026-12-31')
})
test('rooms: first screen is noted, a new one offered once, a known one switched', () => {
  const room = { key: 'tv', name: 'Living room', text: '1.4', safe: 4, out: '47', hdr: 'on', night: false }
  assert.equal(onScreen([], [], 'pc'), 'note')
  assert.equal(onScreen([], ['pc'], 'tv'), 'offer')
  assert.equal(onScreen([], ['pc', 'tv'], 'tv'), 'none')
  assert.equal(onScreen([room], ['pc', 'tv'], 'tv'), 'apply')
  assert.deepEqual(roomChanges(room, { text: '1.4', safe: 0, out: '47', hdr: 'off', night: false }), { safe: 4, hdr: 'on' })
  assert.deepEqual(roomChanges({ ...room, out: '', hdr: '' }, { text: '1.4', safe: 4, out: '52', hdr: 'on', night: false }), {})
  assert.equal(forgetRoom(saveRoom([room], room), 'tv').length, 0)
  assert.deepEqual(readRooms('{'), [])
  assert.equal(safeScale(0), 1)
  assert.equal(safeScale(50), 0.84)
})
test('own backgrounds and accents stay readable', () => {
  const grey = v => '#' + Math.round(v * 255).toString(16).padStart(2, '0').repeat(3)
  for (const b of [0.5, 0.7, 1]) assert.ok(contrast('#ffffff', grey(b * (1 - minDim(b)))) >= 4.5, String(b))
  assert.equal(minDim(0.2), 0)
  assert.equal(wallDim(0.9, 1), 0.85)
  assert.ok(brightLevel(new Uint8ClampedArray([255, 255, 255, 255])) === 1)
  assert.ok(contrast(readableAccent('#000080'), '#0b0d14') >= 3)
  assert.equal(readableAccent('#7aa2ff'), '#7aa2ff')
})
