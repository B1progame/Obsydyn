import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { push, settle } from '../src/lib/backstack.ts'

const ids = l => l.map(x => x.id + (x.fade ? ':' + x.fade : ''))

test('never two pictures at once, however fast the row is raced through; the last game selected wins', () => {
  let l = [], n = 0
  for (let i = 0; i < 50; i++) { l = push(l, 'g' + (i % 7), ++n); assert.ok(l.length <= 1); if (i % 3 === 0) { l = settle(l, 'g' + (i % 7), ++n); assert.ok(l.length <= 1) } }
  assert.deepEqual(ids(settle(push(l, 'last', ++n), 'last', ++n)), ['last:in'])
})
test('the old picture goes first, then the new one comes', () => {
  const a = push([], 'a', 1)
  const b = push(a, 'b', 2)
  assert.deepEqual(ids(b), ['a:out'])
  assert.equal(b[0].key, 1, 'the same element fades, it is not loaded again')
  assert.deepEqual(ids(push(b, 'c', 3)), ['a:out'], 'racing on does not restart the fade')
  assert.deepEqual(ids(settle(b, 'c', 4)), ['c:in'])
})
test('back to the picture that is leaving brings it back; the same game again changes nothing', () => {
  const a = push([], 'a', 1), out = push(a, 'b', 2)
  assert.deepEqual(ids(push(out, 'a', 3)), ['a:in'])
  assert.equal(push(a, 'a', 4), a); assert.equal(settle(a, 'a', 5), a)
})
test('a place without a picture fades the last one out', () => {
  const out = push(push([], 'a', 1), '', 2)
  assert.deepEqual(ids(out), ['a:out']); assert.deepEqual(settle(out, '', 3), []); assert.deepEqual(push([], '', 4), [])
})
test('who is playing is asked at a start unless automatic log in was switched on', () => {
  for (const f of ['App', 'lib/Settings', 'lib/Guide']) {
    const s = readFileSync(new URL(`../src/${f}.svelte`, import.meta.url), 'utf8')
    assert.match(s, /gbool\('auto_login', false\)/, f); assert.doesNotMatch(s, /gbool\('auto_login', true\)/, f)
  }
})
