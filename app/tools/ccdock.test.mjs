import test from 'node:test'
import assert from 'node:assert/strict'
import { CC_IDS, DOCK_DEFAULT, DOCK_MAX, ccDock, ccLayout, ccOrder, ccReorder } from '../src/lib/ccdock.ts'

const sorted = a => [...a].sort()

test('a fresh install: everyday icons in the dock, the rest behind More, nothing lost', () => {
  const l = ccLayout('', 'access', '', false)
  assert.deepEqual(l.dock, ['home', 'switcher', 'resume', 'notes', 'friends', 'music', 'sound', 'controller', 'profile', 'power'])
  assert.deepEqual(l.off, ['access'])
  assert.equal(l.moreAt, l.dock.length - 2)
  assert.deepEqual(sorted([...l.dock, ...l.more, ...l.off, 'help']), sorted(CC_IDS))
  assert.ok(ccLayout('', 'access', '', true).dock.includes('help'))
})

test('an order saved by an earlier version is kept, with hidden icons still hidden', () => {
  // the list as beta 27 wrote it: all icons, some moved, Voice party and Performance put away
  const old = 'home,sound,switcher,friends,resume,notes,controller,music,perf,downloads,network,presets,party,ablauf,fix,profile,power,talk,access,help'
  const l = ccLayout(old, 'access,talk,perf', '', false)
  assert.deepEqual(l.dock, ['home', 'sound', 'switcher', 'friends', 'resume', 'notes', 'controller', 'music', 'profile', 'power'])
  assert.deepEqual(l.off.sort(), ['access', 'perf', 'talk'])
  assert.ok(!l.more.some(id => l.off.includes(id)))
})

test('a short saved order (icons it does not know) loads every icon once', () => {
  const all = ccOrder('power,home,gone,sound')
  assert.deepEqual(sorted(all), sorted(CC_IDS))
  assert.ok(all.indexOf('power') < all.indexOf('profile'))
})

test('Profile and Power stay in the dock, Home too, and the dock never grows past its size', () => {
  assert.deepEqual(ccDock(''), DOCK_DEFAULT)
  assert.equal(ccDock(CC_IDS.join(',')).length, DOCK_MAX)
  assert.deepEqual(ccDock('power,perf,perf,nothing'), ['home', 'perf'])
  const l = ccLayout('power,home,profile', 'profile,power,home', 'perf', false)
  assert.deepEqual(sorted(l.dock), ['home', 'perf', 'power', 'profile'])
})

test('rearranging the dock leaves every other icon where it was', () => {
  assert.deepEqual(ccReorder(['a', 'x', 'b', 'y', 'c'], ['c', 'a', 'b']), ['c', 'x', 'a', 'y', 'b'])
})
