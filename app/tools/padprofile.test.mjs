// node --test tools/
import test from 'node:test'
import assert from 'node:assert/strict'
import { padSummary, hasPadProfile, padNote } from '../src/lib/padprofile.ts'

const tf = (k, ...a) => k.replace(/\{(\d)\}/g, (_, i) => a[+i])

test('a player with nothing of their own has no controller profile', () => {
  assert.equal(hasPadProfile(padSummary({})), false)
  assert.equal(hasPadProfile(padSummary({ remap: '', 'remap:steam:1': '{}', rumble: '' })), false, 'empty and "no changes" are not a layout')
  assert.equal(padNote(padSummary({}), 'Ada', tf), null)
})

test('layout, games and vibration are counted per player', () => {
  const ada = padSummary({ remap: '{"a":"b"}', 'remap:x': '{"lb":"lt"}', 'remap:y': '{}', 'remap:z': 'broken', rumble: '50' })
  assert.deepEqual(ada, { layout: true, games: 1, rumble: true })
  const bo = padSummary({ 'remap:x': '{"a":"b"}', 'remap:y': '{"b":"a"}' })
  assert.deepEqual(bo, { layout: false, games: 2, rumble: false })
})

test('the sign-in line says what was loaded', () => {
  assert.equal(padNote(padSummary({ remap: '{"a":"b"}' }), 'Ada', tf), 'Ada: own button layout loaded')
  assert.equal(padNote(padSummary({ remap: '{"a":"b"}', 'remap:x': '{"a":"b"}' }), 'Ada', tf), 'Ada: own button layout loaded')
  assert.equal(padNote(padSummary({ 'remap:x': '{"a":"b"}' }), 'Bo', tf), 'Bo: own button layout loaded')
  assert.equal(padNote(padSummary({ rumble: '0' }), 'Cy', tf), 'Cy: own vibration strength loaded')
})
