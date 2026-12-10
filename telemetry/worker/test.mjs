import { clean } from './src/index.js'
import assert from 'node:assert'
const ok = clean({ version: '0.1.0', os: 'windows', distro: '', games: 40, added: 1, sources: [{ id: 'steam', present: true, games: 26, failing: 1 }, { id: 'bad id!', present: true }], title: 'leak' })
assert.deepStrictEqual(ok.sources.map(s => s.id), ['steam'])
assert.strictEqual(ok.title, undefined)
assert.strictEqual(clean({ version: 'x', os: 'windows', sources: [] }), null)
assert.strictEqual(clean({ version: '0.1.0', os: 'amiga', sources: [] }), null)
console.log('worker ok')
