// When a game gets the virtual Xbox controller (node --test tools/).
import test from 'node:test'
import assert from 'node:assert/strict'
import { bridgeRule, decide, mayRemap, offerReset, isPsPad, risky, parseList, listed } from '../src/lib/padrule.ts'

const none = { xinput_only: false, ps3recomp: false, protected: false, steam: false }
const xi = { ...none, xinput_only: true }
const base = { windows: true, kbm: false, choice: '', psPad: true, bt: true, everything: false, outside: false, input: none }
const rule = o => bridgeRule({ ...base, ...o })

test('a layout for all games never turns the controller of a protected game into an Xbox one', () => {
  const rl = { ...none, protected: true, known: 'real' }
  assert.equal(mayRemap(rl, '', false), false)
  assert.equal(mayRemap(rl, 'original', false), false)
  // made for this game, or chosen for it
  assert.equal(mayRemap(rl, '', true), true)
  assert.equal(mayRemap(rl, 'bridge', false), true)
  assert.equal(mayRemap(none, '', false), true)
  assert.equal(mayRemap(null, '', false), true)
})

test('original never, the virtual controller always for a PlayStation pad, over cable too', () => {
  assert.equal(rule({ choice: 'original', everything: true, input: xi }), false)
  assert.equal(rule({ choice: 'bridge', bt: false }), true)
  assert.equal(rule({ choice: 'bridge', input: null }), true)
  assert.equal(rule({ choice: 'bridge', psPad: false }), false)
  assert.equal(rule({ choice: 'bridge', windows: false }), false)
  assert.equal(rule({ choice: 'bridge', kbm: true }), false)
})

test('automatic: as before, plus games that understand only XInput', () => {
  assert.equal(rule({}), false)
  assert.equal(rule({ everything: true }), true)
  assert.equal(rule({ everything: true, bt: false }), false)
  assert.equal(rule({ input: xi }), true)
  assert.equal(rule({ input: xi, bt: false }), true)
  assert.equal(rule({ input: { ...xi, steam: true } }), false)
  assert.equal(rule({ input: null }), false)
})

test('a PS3 port misreads the short Bluetooth report, so it is translated over Bluetooth only', () => {
  const port = { ...none, ps3recomp: true }
  assert.equal(rule({ input: port }), true)
  assert.equal(rule({ input: port, bt: false }), false)
})

test('never by itself for anti-cheat, online shooters and Rocket League', () => {
  assert.equal(rule({ everything: true, input: { ...xi, protected: true } }), false)
  assert.equal(rule({ choice: 'bridge', input: { ...xi, protected: true } }), true)
})

test('a game started elsewhere is only translated when it cannot be reading the real pad', () => {
  assert.equal(rule({ outside: true, everything: true }), false)
  assert.equal(rule({ outside: true, input: xi }), true)
  assert.equal(rule({ outside: true, choice: 'bridge' }), true)
})

test('the reset is offered before a start when the pad was left in the full report', () => {
  const o = { windows: true, bt: true, enhanced: true, choice: '', bridge: false, kbm: false }
  assert.equal(offerReset(o), true)
  for (const k of [{ windows: false }, { bt: false }, { enhanced: false }, { choice: 'original' }, { bridge: true }, { kbm: true }]) assert.equal(offerReset({ ...o, ...k }), false)
})

test('an Xbox wireless controller is not a PlayStation pad', () => {
  assert.equal(isPsPad('DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)'), true)
  assert.equal(isPsPad('Wireless Controller'), true)
  assert.equal(isPsPad('Xbox Wireless Controller'), false)
})

test('one decision with its reason; a game that reads the DualSense itself keeps it', () => {
  const why = o => { const d = decide({ ...base, ...o }); return d.out + ':' + d.why }
  assert.equal(why({ input: xi }), 'xbox:xinput')
  assert.equal(why({ input: { ...xi, steam: true } }), 'steam:steam')
  assert.equal(why({ everything: true, input: { ...none, native: true } }), 'real:native')
  assert.equal(why({ choice: 'bridge', input: { ...none, native: true } }), 'xbox:choice-bridge')
  assert.equal(why({ input: { ...none, known: 'xbox' } }), 'xbox:listed')
  assert.equal(why({ everything: true, input: { ...xi, known: 'real' } }), 'real:listed')
  assert.equal(why({ everything: true }), 'xbox:bt-full')
  assert.equal(why({}), 'real:plain')
})

test('unknown anti-cheat is never taken for none; only the person overrides', () => {
  const why = o => { const d = decide({ ...base, ...o }); return d.out + ':' + d.why }
  assert.equal(why({ input: { ...xi, unknown: true } }), 'real:unknown')
  assert.equal(why({ everything: true, input: { ...none, unknown: true } }), 'real:plain')
  assert.equal(why({ everything: true, input: null }), 'real:plain')
  assert.equal(why({ choice: 'bridge', input: { ...xi, unknown: true } }), 'xbox:choice-bridge')
  assert.equal(risky({ ...xi, unknown: true }), true)
  assert.equal(risky({ ...xi, protected: true }), true)
  assert.equal(risky(xi), false)
})

test('the list is matched by store and id, else by title; a broken file is ignored', () => {
  const list = parseList({ version: 1, games: [{ store: 'steam', ids: ['620'], title: 'Portal 2', needs: 'real' }, { title: 'Old Game', needs: 'xbox' }, { title: 'Bad', needs: 'maybe' }] })
  assert.equal(listed(list, { source: 'steam', native_id: '620', title: 'x' }), 'real')
  assert.equal(listed(list, { source: 'gog', native_id: '1', title: 'OLD  game!' }), 'xbox')
  assert.equal(listed(list, { source: 'gog', native_id: '1', title: 'Bad' }), null)
  assert.deepEqual(parseList('<html>'), [])
})

test('Linux: the games Obsydyn starts get the virtual pad by the same rule, one already running never', () => {
  const linux = { windows: false, linux: true, kbm: false, choice: '', psPad: true, bt: true, everything: false, outside: false, input: { xinput_only: true, ps3recomp: false, protected: false, steam: false } }
  assert.equal(decide(linux).out, 'xbox')
  assert.equal(decide({ ...linux, input: { ...linux.input, unknown: true } }).out, 'real')
  assert.equal(decide({ ...linux, choice: 'bridge', outside: true }).out, 'real')
  assert.equal(decide({ ...linux, linux: false }).out, 'real')
})
