import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const read = p => readFileSync(new URL('../src/lib/' + p, import.meta.url), 'utf8')
const guard = () => import('../src/lib/chat/guard.ts')

test('a passing server error does not end a call, a clear no does', async () => {
  const { endsCall } = await guard()
  for (const e of ['network', 'rate', 'server', 'store', 'Error: anything']) assert.equal(endsCall(e), false, e)
  for (const e of ['locked', 'chatoff', 'notlinked', 'signedout', 'waiting', 'blocked']) assert.equal(endsCall(e), true, e)
  assert.match(read('chat/calls.svelte.ts'), /endsCall\(/)
})

test('a delayed delete runs for the profile that asked for it', async () => {
  const { later } = await guard()
  let profile = 1
  const done = []
  const q = later(() => profile, 60_000)
  const job = async mine => { await null; if (mine()) done.push('first:' + profile); await null; if (mine()) done.push('second:' + profile) }
  q.soon(job)
  await q.flush() // what a switch of profile waits for
  profile = 2
  assert.deepEqual(done, ['first:1', 'second:1'])
  done.length = 0
  profile = 1
  q.soon(job)
  profile = 2 // switched without waiting: nothing is done in the wrong name
  await q.flush()
  assert.deepEqual(done, [])
  q.soon(job); q.undo(); await q.flush()
  assert.deepEqual(done, [])
})

test('the delete is finished before the profile changes', () => {
  const s = read('state.svelte.ts'), o = read('online.svelte.ts')
  assert.ok(s.indexOf('flushDelete(') > 0 && s.indexOf('flushDelete(') < s.indexOf('api.profileSignIn('))
  assert.ok(o.indexOf('flushDelete(') > 0 && o.indexOf('flushDelete(') < o.indexOf("'online_unlink'"))
})
