import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { mayOpen } from '../src/lib/lockov.ts'

test('nothing of a player opens over the PIN at the start', () => {
  for (const n of ['find', 'control', 'settings', 'bootgame', 'storefind', 'friends', 'talk']) assert.equal(mayOpen(n, ['who'], true), false, n)
  for (const n of ['parentpin', 'kidcode', 'padfull', 'restorefail']) assert.equal(mayOpen(n, ['who'], true), true, n)
})
test('the picker opened by choice blocks nothing', () => assert.equal(mayOpen('find', ['who'], false), true))
test('search and control center stay shut over the time lock', () => {
  assert.equal(mayOpen('find', ['kidlock'], false), false)
  assert.equal(mayOpen('control', ['kidlock'], false), false)
  assert.equal(mayOpen('kidcode', ['kidlock'], false), true)
})
test('the question who is playing cannot be closed when it opened by itself', () => {
  // Esc used to lead past it, also out of another player's PIN, whenever the last player had none
  for (const [f, before] of [['App.svelte', "openOv('who')"], ['lib/start.svelte.ts', "openOv('who')"]]) {
    const s = readFileSync(new URL('../src/' + f, import.meta.url), 'utf8'), at = s.lastIndexOf('app.mustPick = ', s.indexOf(before))
    assert.match(s.slice(at, at + 24), /^app\.mustPick = true\s/, f)
  }
  assert.match(readFileSync(new URL('../src/lib/Who.svelte', import.meta.url), 'utf8'), /!app\.mustPick && !app\.pinPending\) closeOv\('who'\)/)
})
