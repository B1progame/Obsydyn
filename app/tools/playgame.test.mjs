import test from 'node:test'
import assert from 'node:assert/strict'
import { gameOf, matchGame, recentFirst } from '../src/lib/chat/playgame.ts'

const games = [
  { id: 'steam:620', title: 'Portal 2', installed: false },
  { id: 'native:C:\\x\\a.exe', title: 'Portal 2', installed: true },
  { id: 'epic:Sugar', title: 'Rocket League', installed: true },
]

test('a game card means an entry of my own library, by store id before the name', () => {
  assert.equal(matchGame(games, { n: 'other', k: 'steam', i: '620' })?.id, 'steam:620')
  assert.equal(matchGame(games, { n: 'portal 2', k: '', i: '' })?.id, 'native:C:\\x\\a.exe')
  assert.equal(matchGame(games, { n: 'Portal', k: '', i: '' }), undefined)
})

test('what is sent never carries a file name out of an id', () => {
  assert.deepEqual(gameOf(games[1].id, 'Mine'), { n: 'Mine', k: '', i: '' })
  assert.deepEqual(gameOf('epic:Sugar', 'Rocket League'), { n: 'Rocket League', k: 'epic', i: 'Sugar' })
})

test('the list to send from: installed, most recently played first', () => {
  assert.deepEqual(recentFirst(games, ['epic:Sugar']).map(g => g.id), ['epic:Sugar', 'native:C:\\x\\a.exe'])
})
