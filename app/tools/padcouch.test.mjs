// node --test tools/
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { padKeys, parseCouch, assign, toPlayers } from '../src/lib/padcouch.ts'
import { holdStep } from '../src/lib/holdpress.ts'

const pads = [{ id: 'Xbox', index: 0 }, { id: 'Xbox', index: 2 }, { id: 'DualSense', index: 1 }]

test('two pads of the same model get different names', () => {
  const k = padKeys(pads)
  assert.deepEqual([k.get(0), k.get(2), k.get(1)], ['Xbox#1', 'Xbox#2', 'DualSense#1'])
})

test('a player has one pad and a pad one player', () => {
  let l = assign([], { key: 'a', player: 1, id: 1, name: 'A' })
  l = assign(l, { key: 'b', player: 1, id: 2, name: 'B' })
  assert.deepEqual(l.map(s => s.key), ['b'])
  l = assign(l, { key: 'b', player: 2, id: 2, name: 'B' })
  assert.deepEqual(l.map(s => [s.key, s.player]), [['b', 2]])
  assert.deepEqual(assign(l, { key: 'b', player: 0, id: null, name: '' }), [])
})

test('broken or hostile saved text gives nothing harmful', () => {
  for (const t of ['', 'x', '{}', '[null,1,{"key":5,"player":1}]', '[{"key":"a","player":99}]']) assert.deepEqual(parseCouch(t), [])
  assert.equal(parseCouch('[{"key":"a","player":2,"id":"7","name":5}]')[0].id, null)
})

test('the saved note is applied to the pads that are here', () => {
  const r = toPlayers([{ key: 'Xbox#2', player: 1, id: 1, name: 'A' }, { key: 'DualSense#1', player: 3, id: null, name: 'Guest' }, { key: 'gone#1', player: 2, id: 2, name: 'B' }], pads)
  assert.equal(r.owner, 2)
  assert.deepEqual(r.seats, [{ pad: 1, id: null, name: 'Guest', guest: true }])
})

test('hold to confirm fires once, after the time, on what was watched', () => {
  const h = { t: 0, n: 0, el: 'x' }
  assert.equal(holdStep(h, 100, 300, 'x'), 'wait')
  assert.equal(holdStep(h, 200, 300, 'y'), 'restart')
  assert.equal(holdStep(h, 400, 300, 'y'), 'wait')
  assert.equal(holdStep(h, 500, 300, 'y'), 'fire')
  assert.equal(holdStep(h, 900, 300, 'y'), 'wait')
  assert.equal(holdStep({ t: 0, n: 0 }, 900, 0, null), 'wait')
})

test('the layout from before a loaded file can be put back, also "there was none"', async () => {
  // only the backup part of remap.ts: the rest needs the running interface
  const src = readFileSync(new URL('../src/lib/remap.ts', import.meta.url), 'utf8')
  const file = join(tmpdir(), `obsydyn-backup-${process.pid}.ts`)
  writeFileSync(file, src.slice(src.indexOf('export const backupKey')))
  const m = await import(pathToFileURL(file).href)
  rmSync(file)
  assert.equal(m.readBackup(m.backupText('')), '')
  assert.equal(m.readBackup(m.backupText('{"a":"b"}')), '{"a":"b"}')
  assert.equal(m.readBackup(''), null)
  assert.equal(m.readBackup('{"was":1}'), null)
})
