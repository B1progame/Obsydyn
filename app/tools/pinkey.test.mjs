import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { pinKey } from '../src/lib/pinkey.ts'

const key = (key, code = '', more = {}) => ({ key, code, ctrlKey: false, altKey: false, metaKey: false, ...more })
test('digits from the top row, the number pad and other layouts', () => {
  assert.equal(pinKey(key('7', 'Digit7'), false, false), '7')
  assert.equal(pinKey(key('0', 'Numpad0'), false, false), '0')
  assert.equal(pinKey(key('End', 'Numpad1'), false, false), '1')
  assert.equal(pinKey(key('é', 'Digit2'), false, false), '2')
})
test('Backspace takes one back, on an empty pad it leaves', () => {
  assert.equal(pinKey(key('Backspace'), true, true), 'back')
  assert.equal(pinKey(key('Backspace'), false, true), null)
})
test('Enter after typing presses nothing, with the arrows it presses the button', () => {
  assert.equal(pinKey(key('Enter'), false, true), 'eat')
  assert.equal(pinKey(key('Enter'), true, false), null)
})
test('shortcuts and letters are not ours', () => {
  assert.equal(pinKey(key('1', 'Digit1', { ctrlKey: true }), false, false), null)
  assert.equal(pinKey(key('a', 'KeyA'), false, false), null)
  assert.equal(pinKey(key('Escape', 'Escape'), true, true), null)
})
test('the pad hears a key before the search does', () => assert.match(readFileSync(new URL('../src/lib/Pin.svelte', import.meta.url), 'utf8'), /onkeydowncapture=\{typed\}/))
