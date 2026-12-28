import { test } from 'node:test'
import assert from 'node:assert/strict'
import { suggest } from '../src/lib/playnext.ts'

const g = (id, o = {}) => ({ id, genre: '', coop: false, secs: 0, lastAt: 0, status: '', ...o })

test('three suggestions, exclusions and moods hold', () => {
  const list = [g('a', { status: 'backlog', genre: 'RPG' }), g('b', { genre: 'Racing', secs: 100, lastAt: 1000 }), g('c', { genre: 'Shooter', coop: true }), g('d', { status: 'finished' }), g('e')]
  assert.equal(suggest(list, 'medium', 'any', new Set(), 2000).length, 3)
  assert.ok(!suggest(list, 'medium', 'any', new Set(['a']), 2000).some(p => p.id === 'a'))
  assert.equal(suggest(list, 'long', 'story', new Set(), 2000)[0].id, 'a')
  assert.ok(!suggest(list, 'medium', 'story', new Set(), 2000).some(p => p.id === 'b'))
  assert.deepEqual(suggest(list, 'medium', 'together', new Set(), 2000).map(p => p.id), ['c'])
  assert.deepEqual(suggest([], 'short', 'any', new Set(), 0), [])
})
