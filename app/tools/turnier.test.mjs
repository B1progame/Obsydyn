import test from 'node:test'
import assert from 'node:assert/strict'
import { create, matches, setResult, table, places, nextMatch, finished, playable, parse, sitsOut, DRAW } from '../src/lib/turniercalc.ts'

const people = n => Array.from({ length: n }, (_, i) => ({ name: 'P' + i, profile: null }))
const still = () => 0.999999 // keeps the order, so the tests can name players

test('2 to 8 players only', () => {
  assert.throws(() => create('ko', people(1)))
  assert.throws(() => create('rr', people(9)))
})

test('knockout: every size finishes with one winner and n-1 matches, byes never meet', () => {
  for (let n = 2; n <= 8; n++) {
    let t = create('ko', people(n), '', still), played = 0
    assert.ok(matches(t).filter(m => m.round === 1).every(m => m.a !== null), 'no empty pairing')
    for (let m = nextMatch(t); m; m = nextMatch(t)) { t = setResult(t, m.id, m.a); played++ }
    assert.equal(played, n - 1)
    const p = places(t)
    assert.equal(p.filter(x => x.place === 1).length, 1)
    assert.equal(p.length, n)
  }
})

test('knockout: correcting an early result drops what no longer fits', () => {
  let t = create('ko', people(4), '', still)
  t = setResult(t, '1.0', 0); t = setResult(t, '1.1', 1); t = setResult(t, '2.0', 0)
  assert.ok(finished(t))
  t = setResult(t, '1.0', 3)
  assert.ok(!finished(t))
  assert.equal(matches(t).find(m => m.id === '2.0').w, null)
  assert.equal(setResult(t, '2.0', 0), t, 'someone who is not in the match cannot win it')
  assert.equal(setResult(t, '2.0', DRAW), t, 'no draws in a knockout')
})

test('everyone: each pair once, one sits out per round when odd', () => {
  for (let n = 2; n <= 8; n++) {
    const t = create('rr', people(n), '', still)
    const all = matches(t)
    assert.equal(all.length, n * (n - 1) / 2)
    assert.equal(new Set(all.map(m => [m.a, m.b].sort().join('-'))).size, all.length)
    for (const r of new Set(all.map(m => m.round))) {
      const busy = all.filter(m => m.round === r).flatMap(m => [m.a, m.b])
      assert.equal(new Set(busy).size, busy.length, 'nobody twice in a round')
      assert.equal(sitsOut(t, r) !== null, n % 2 === 1)
    }
  }
})

const play = (t, pick) => { for (const m of matches(t).filter(playable)) t = setResult(t, m.id, pick(m.a, m.b)); return t }

test('table: level on points, the direct result decides', () => {
  // 0 and 1 both win two of three; 1 beat 0
  const beats = { '0-1': 1, '0-2': 0, '0-3': 0, '1-2': 1, '1-3': 3, '2-3': 2 }
  const t = play(create('rr', people(4), '', still), (a, b) => beats[[a, b].sort().join('-')])
  const rows = table(t)
  assert.deepEqual(rows.slice(0, 2).map(r => [r.player, r.place]), [[1, 1], [0, 2]])
})

test('table: a perfect circle shares first place', () => {
  const beats = { '0-1': 0, '1-2': 1, '0-2': 2 }
  const t = play(create('rr', people(3), '', still), (a, b) => beats[[a, b].sort().join('-')])
  assert.deepEqual(places(t).map(p => p.place), [1, 1, 1])
})

test('stored and read back, garbage is refused', () => {
  const t = setResult(create('rr', people(3), 'g1'), '1.0', DRAW)
  assert.deepEqual(parse(JSON.stringify(t)), t)
  assert.equal(parse('nope'), null)
  assert.equal(parse('{"v":1,"mode":"x","players":[]}'), null)
})
