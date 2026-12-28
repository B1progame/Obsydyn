import test from 'node:test'
import assert from 'node:assert/strict'
import { parse, run, words, MAX_STEPS } from '../src/lib/ablaufcalc.ts'

test('only known, complete steps are kept', () => {
  const raw = JSON.stringify([{ id: 'a', name: 'Movie night', steps: [
    { k: 'volume', v: 30 }, { k: 'volume', v: 300 }, { k: 'power', on: false }, { k: 'media', url: 'file:///x', name: 'x' },
    { k: 'night', on: true }, { k: 'game', id: 'g', name: '' }] }, { name: 'no id', steps: [] }])
  const [r, more] = parse(raw)
  assert.deepEqual(r.steps, [{ k: 'volume', v: 30 }, { k: 'night', on: true }])
  assert.equal(r.seen, false)
  assert.equal(more, undefined)
  assert.deepEqual(parse('junk'), [])
  assert.equal(parse(JSON.stringify([{ id: 'a', name: 'n', steps: Array(20).fill({ k: 'night', on: true }) }]))[0].steps.length, MAX_STEPS)
})

test('a failing step is named and the rest still runs', async () => {
  const done = []
  const steps = [{ k: 'volume', v: 1 }, { k: 'hdr', on: true }, { k: 'night', on: true }]
  const failed = await run(steps, async s => { if (s.k === 'hdr') throw new Error('no HDR'); done.push(s.k) })
  assert.deepEqual(done, ['volume', 'night'])
  assert.deepEqual(failed, [{ at: 1, why: 'no HDR' }])
  assert.deepEqual(words(steps[0]), ['Volume {0} %', ['1']])
})
