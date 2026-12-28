import test from 'node:test'
import assert from 'node:assert/strict'
import { reader, frame } from './pipe.mjs'

test('lines arrive whole, whatever the chunks are', () => {
  const got = []
  const feed = reader(v => got.push(v), () => assert.fail('broken'))
  const bytes = Buffer.from('{"a":"ü"}\nnot json\n7\n{"b":2}\n{"c"')
  for (let i = 0; i < bytes.length; i++) feed(bytes.subarray(i, i + 1))
  assert.deepEqual(got, [{ a: 'ü' }, { b: 2 }])
})

test('a line over the limit breaks the pipe for good', () => {
  const got = []
  let broken = 0
  const feed = reader(v => got.push(v), () => broken++, 16)
  feed(Buffer.from('{"a":1}\n' + 'x'.repeat(10)))
  feed(Buffer.from('x'.repeat(10)))
  feed(Buffer.from('\n{"b":2}\n'))
  assert.deepEqual(got, [{ a: 1 }])
  assert.equal(broken, 1)
})

test('nothing over the limit is written', () => {
  assert.equal(frame({ a: 1 }), '{"a":1}\n')
  assert.equal(frame({ a: 'ü'.repeat(10) }, 20), null)
})
