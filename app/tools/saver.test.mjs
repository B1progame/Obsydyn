import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, existsSync, statSync, readdirSync } from 'node:fs'
import { CALM_PAGES, SAVER_MINUTES, clockPlace, saverBlocked, saverEnds, saverDim, saverMinutes, saverStyle, stillStep, sweep, wander } from '../src/lib/savercalc.ts'

const calm = { ready: true, intro: false, launching: false, running: false, hidden: false, focused: true, media: false, call: false, party: false, downloading: false, overlays: [] }

test('starts after five minutes unless chosen; can be switched off', () => {
  assert.equal(saverMinutes(undefined, undefined), 5)
  assert.equal(saverMinutes(undefined, '10'), 10)
  assert.equal(saverMinutes('0', '10'), 0)
  assert.equal(saverMinutes('nonsense', undefined), 5)
  assert.deepEqual(SAVER_MINUTES, [0, 3, 5, 10, 20])
  assert.equal(saverStyle(undefined, undefined), 'crystal')
  assert.equal(saverStyle(undefined, '5'), 'pictures')
  assert.equal(saverStyle('../x', undefined), 'crystal')
})

test('never over a game, media, a call, a question or a window that is not in front', () => {
  assert.equal(saverBlocked(calm), false)
  assert.equal(saverBlocked({ ...calm, overlays: ['settings', 'who'] }), false)
  for (const k of ['intro', 'launching', 'running', 'hidden', 'media', 'call', 'party', 'downloading']) assert.equal(saverBlocked({ ...calm, [k]: true }), true, k)
  assert.equal(saverBlocked({ ...calm, ready: false }), true)
  assert.equal(saverBlocked({ ...calm, focused: false }), true)
  // anything that is not a page only to be read blocks it (a set-up question, a player, the upload screen)
  for (const o of ['guide', 'ownpics', 'music', 'calib']) { assert.ok(!CALM_PAGES.includes(o)); assert.equal(saverBlocked({ ...calm, overlays: [o] }), true, o) }
})

test('a running saver makes room only for what is new', () => {
  const trying = { ...calm, downloading: true }
  assert.equal(saverEnds(trying, trying), false)
  assert.equal(saverEnds(trying, { ...trying, call: true }), true)
  assert.equal(saverEnds(calm, { ...calm, focused: false }), true)
})

test('nothing rests in one place and it dims after half an hour', () => {
  for (let t = 0; t < 4000; t += 7) {
    const w = wander(t)
    assert.ok(w.x >= 0 && w.x <= 1 && w.y >= 0 && w.y <= 1)
    const next = wander(t + 7)
    assert.ok(Math.abs(next.x - w.x) + Math.abs(next.y - w.y) > 0.01)
    const c = clockPlace(t)
    assert.ok(c.opacity >= 0 && c.opacity <= 1)
  }
  assert.equal(sweep(0, 10), 0)
  assert.equal(sweep(10, 10), 1)
  assert.equal(sweep(20, 10), 0)
  // a new place every minute, invisible while it jumps
  for (let m = 0; m < 12; m++) {
    const a = clockPlace(m * 60 + 30), b = clockPlace(m * 60 + 90)
    assert.ok(a.x !== b.x || a.y !== b.y)
    assert.equal(clockPlace(m * 60).opacity, 0)
  }
  assert.equal(saverDim(60), 1)
  assert.equal(saverDim(1800), 1)
  assert.ok(saverDim(1860) < 1 && saverDim(1860) > 0.45)
  assert.equal(saverDim(3600), 0.45)
  assert.equal(stillStep(5).t, 0)
  assert.equal(stillStep(25).t, 20)
  assert.equal(stillStep(20).opacity, 0)
  assert.equal(stillStep(30).opacity, 1)
})

test('every shipped picture is there, credited, and together at most 30 MB', () => {
  const list = JSON.parse(readFileSync(new URL('../src/lib/saverlist.json', import.meta.url), 'utf8'))
  const dir = new URL('../public/saver/', import.meta.url)
  const credits = readFileSync(new URL('CREDITS.md', dir), 'utf8')
  assert.ok(list.length >= 18)
  for (const p of list) {
    for (const f of [p.file, p.front].filter(Boolean)) assert.ok(existsSync(new URL(f, dir)), f)
    assert.ok(p.title && p.credit && ['landscapes', 'earth', 'space'].includes(p.cat), p.file)
    assert.ok(credits.includes(p.file), p.file)
  }
  assert.ok(readdirSync(dir).reduce((n, f) => n + statSync(new URL(f, dir)).size, 0) <= 30e6)
})

test('a key sent by the phone remote ends the screensaver, also without a release', async () => {
  const { saverPress } = await import('../src/lib/savercalc.ts')
  let left = 0
  const waiting = []
  const p = saverPress(() => {}, () => left++, f => waiting.push(f))
  p.keydown({ isTrusted: false })
  waiting.forEach(f => f())
  assert.equal(left, 1)
  // a real key still waits for its release
  const q = saverPress(() => {}, () => left++, f => waiting.push(f))
  waiting.length = 0
  q.keydown({ isTrusted: true })
  waiting.forEach(f => f())
  assert.equal(left, 1)
  q.keyup()
  assert.equal(left, 2)
  // and the remote sends the release too
  const src = (await import('node:fs')).readFileSync(new URL('../src/lib/phonepad.svelte.ts', import.meta.url), 'utf8')
  assert.match(src, /function press[^\n]*[\s\S]{0,200}'keyup'/)
})
