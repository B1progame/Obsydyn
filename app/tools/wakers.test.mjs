import test from 'node:test'
import assert from 'node:assert/strict'
import { modelOf, padFor, needsCode, matchPad, matchHid, lastOne } from '../src/lib/wakershape.ts'

const d = (o) => ({ group: 'controller', kind: 'ps', vp: '054c:0ce6', present: true, hids: [], armed: [], ...o })

test('every device gets its model, its pad and a code only for namesakes', () => {
  assert.deepEqual([d({}), d({ kind: 'xbox' }), d({ kind: 'switch' }), d({ kind: 'pad' }), d({ group: 'keyboard' }), d({ group: 'mouse' })].map(modelOf), ['ps', 'xbox', 'switch', 'xbox', 'keyboard', 'mouse'])
  const a = d({ id: 'a' }), b = d({ id: 'b' }), pads = [{ id: 'x (Vendor: 054c Product: 0ce6)', n: 1 }, { id: 'y (Vendor: 054c Product: 0ce6)', n: 2 }]
  assert.equal(padFor(a, [a, b], pads).n, 1)
  assert.equal(padFor(b, [a, b], pads).n, 2)
  assert.equal(padFor(d({ kind: 'xbox', vp: '045e:0b12' }), [], pads), null)
  const m = d({ group: 'mouse', name: 'Mouse' })
  assert.equal(needsCode(m, [m]), false)
  assert.equal(needsCode(m, [m, d({ group: 'mouse', name: 'Mouse' })]), true)
})
test('a controller press finds its entry', () => {
  const list = [d({ id: 'a' }), d({ id: 'b', kind: 'xbox', vp: '045e:0b12' })]
  assert.deepEqual(matchPad('Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)', list).map(x => x.id), ['a'])
  assert.deepEqual(matchPad('Xbox 360 Controller (XInput STANDARD GAMEPAD)', list).map(x => x.id), ['b'])
  assert.equal(matchPad('x (Vendor: 054c Product: 0ce6)', [d({ id: 'a' }), d({ id: 'c' })]).length, 2)
})
test('a key finds its keyboard, and the last wake device is noticed', () => {
  const k = d({ id: 'k', group: 'keyboard', hids: ['HID\\A\\1'], armed: ['HID-Tastatur (005)'] })
  assert.equal(matchHid('hid\\a\\1', [k]).id, 'k')
  assert.equal(lastOne(k, [k]), true)
  assert.equal(lastOne(k, [k, d({ id: 'm', group: 'mouse', armed: ['HID-konforme Maus'] })]), false)
})
