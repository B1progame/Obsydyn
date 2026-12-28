import test from 'node:test'
import assert from 'node:assert/strict'
import { forPlayer } from '../src/lib/whose.ts'

const t = (id, earned) => ({ id, earned })
const game = { game: 'steam:1', appid: '1', list: [t('before', 100), t('mias', 10_000), t('bens', 20_000), t('open', null)] }
const mia = [['steam:1', 9_000, 11_000]], ben = [['steam:1', 19_000, 21_000]]
const earned = g => g.list.filter(x => x.earned !== null).map(x => x.id)

test('the account owner keeps the history but not what another player unlocked', () => {
  assert.deepEqual(earned(forPlayer(game, { mine: true, own: mia, others: ben })), ['before', 'mias'])
})
test('every other player has only what happened while they played', () => {
  assert.deepEqual(earned(forPlayer(game, { mine: false, own: ben, others: mia })), ['bens'])
  assert.deepEqual(earned(forPlayer(game, { mine: false, own: [], others: mia })), [])
})
test('a single player sees everything, and the source list is never changed', () => {
  assert.equal(forPlayer(game, { mine: true, own: mia, others: [] }), game)
  assert.equal(game.list[2].earned, 20_000)
  assert.equal(forPlayer(game, null), game)
})
