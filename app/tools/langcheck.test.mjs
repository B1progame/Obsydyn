import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { check, languages, ids, DIR } from './langcheck.mjs'
import { sound } from '../src/lib/langrules.js'

test('a translation keeps every placeholder', () => {
  assert.ok(sound('{0} of {1}', '{1} von {0}'))
  assert.ok(sound('@tab.home', 'Start'))
  for (const [k, v] of [['{0} left', 'übrig'], ['Left', '{0} übrig'], ['Play', ''], ['Play', '  '], ['Play', 3], ['{0} {1}', '{0} {0}']]) assert.ok(!sound(k, v), `${k} -> ${v}`)
})

test('missing and broken texts are counted', () => {
  const r = check({ A: 'a', '{0} B': 'b', '@@name': 'X' }, { A: '', '{0} B': '', C: '', '@@name': 'Y' })
  assert.deepEqual([r.missing, r.broken, r.total, r.percent], [['C'], ['{0} B'], 3, 33])
})

test('a new file appears by itself; broken JSON and a nameless file do not', () => {
  const d = mkdtempSync(join(tmpdir(), 'lang-'))
  const put = (n, o) => writeFileSync(join(d, n), typeof o === 'string' ? o : JSON.stringify(o))
  put('de.json', { '@@name': 'Deutsch', A: 'a', B: 'b' })
  put('nl.json', { '@@name': 'Nederlands', '@@review': 'machine', A: 'x' })
  put('xx.json', '{ broken')
  put('yy.json', { A: 'a' })
  put('notes.txt', 'x')
  assert.deepEqual(languages(d), [{ id: 'de', name: 'Deutsch', percent: 100, machine: false }, { id: 'nl', name: 'Nederlands', percent: 50, machine: true }])
  rmSync(d, { recursive: true, force: true })
})

test('the shipped files have a name and nothing broken', () => {
  const ref = JSON.parse(readFileSync(join(DIR, 'de.json'), 'utf8'))
  for (const id of ids(DIR)) {
    const d = JSON.parse(readFileSync(join(DIR, id + '.json'), 'utf8'))
    assert.ok(d['@@name'], id)
    assert.deepEqual(check(d, ref).broken, [], id)
  }
})

test('the PC language picks the closest file', async () => {
  const { pickLanguage } = await import('../src/lib/langpick.ts')
  const have = ['en', 'de', 'pt', 'pt-BR', 'nl']
  assert.equal(pickLanguage('pt-BR', have), 'pt-BR')
  assert.equal(pickLanguage('pt-PT', have), 'pt')
  assert.equal(pickLanguage('de-AT', have), 'de')
  assert.equal(pickLanguage('pt', ['en', 'pt-BR']), 'pt-BR')
  assert.equal(pickLanguage('ja-JP', have), 'en')
})
