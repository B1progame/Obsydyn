import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseMeta, keysOf, ordered, moved, renamed, removed, putGames, onHome, freeName, visibleGames } from '../src/lib/shelfcalc.ts'

const cols = { 'Co-op': ['a', 'b'], Evenings: ['c'] }
const rules = [{ name: 'Short games', conds: [] }]
const keys = keysOf(cols, rules)

test('broken settings give an empty shelf list, not a crash', () => {
  for (const s of ['', 'x{', 'null', '7', '{"order":5,"home":[1,"c:a"],"look":3}']) {
    const m = parseMeta(s)
    assert.ok(Array.isArray(m.order) && Array.isArray(m.home) && typeof m.look === 'object')
  }
  assert.deepEqual(parseMeta('{"home":[1,"c:a"]}').home, ['c:a'])
})

test('order: moved shelves stay, new ones come after, gone ones are ignored', () => {
  let m = parseMeta('')
  m = moved(keys, m, 'r:Short games', -1)
  assert.deepEqual(ordered(keys, m), ['c:Co-op', 'r:Short games', 'c:Evenings'])
  assert.equal(moved(keys, m, 'c:Co-op', -1), m)
  assert.deepEqual(ordered([...keys, 'c:New'], { ...m, order: ['c:gone', ...m.order] }), ['c:Co-op', 'r:Short games', 'c:Evenings', 'c:New'])
})

test('rename keeps games, place, look and home; a taken or empty name is refused', () => {
  let m = onHome(moved(keys, parseMeta(''), 'c:Evenings', -1), 'c:Evenings', true)
  m.look['c:Evenings'] = { color: '#5b8cff' }
  const r = renamed(m, cols, rules, 'c:Evenings', '  Late   nights ')
  assert.equal(r.key, 'c:Late nights')
  assert.deepEqual(r.cols['Late nights'], ['c'])
  assert.deepEqual(Object.keys(r.cols), ['Co-op', 'Late nights'])
  assert.deepEqual(r.meta.home, ['c:Late nights'])
  assert.equal(r.meta.look['c:Late nights'].color, '#5b8cff')
  assert.equal(renamed(m, cols, rules, 'c:Evenings', 'co-op'), null)
  assert.equal(renamed(m, cols, rules, 'c:Evenings', '   '), null)
  assert.equal(renamed(m, cols, rules, 'c:Evenings', 'evenings').key, 'c:evenings')
  assert.equal(renamed(m, cols, rules, 'r:Short games', 'Quick').rules[0].name, 'Quick')
  assert.equal(freeName('__proto__', []), null)
})

test('remove takes the shelf away and nothing else', () => {
  const m = onHome(parseMeta(''), 'c:Co-op', true)
  const r = removed(m, cols, rules, 'c:Co-op')
  assert.deepEqual(Object.keys(r.cols), ['Evenings'])
  assert.deepEqual(r.meta.home, [])
  assert.equal(r.rules.length, 1)
  assert.equal(removed(m, cols, rules, 'r:Short games').rules.length, 0)
})

test('several games in and out at once, never twice', () => {
  const c = putGames(cols, 'Co-op', ['b', 'c', 'd'], true)
  assert.deepEqual(c['Co-op'], ['a', 'b', 'c', 'd'])
  assert.deepEqual(putGames(c, 'Co-op', ['a', 'c', 'x'], false)['Co-op'], ['b', 'd'])
})

test('a profile only sees games it may see', () => {
  const allowed = [{ id: 'a' }, { id: 'c' }] // the age filter removed b
  assert.deepEqual(visibleGames(['a', 'b', 'c'], allowed, new Set(['c'])), [{ id: 'a' }])
})
