import test from 'node:test'
import assert from 'node:assert/strict'
import { shipped, text, others } from './crates.mjs'

test('only what runs is listed, with licence and repository', () => {
  const dep = (pkg, kind = null) => ({ pkg, dep_kinds: [{ kind }] })
  const meta = {
    workspace_members: ['app'],
    packages: ['app', 'b', 'a', 'testonly', 'buildonly'].map(id => ({ id, name: id, version: '1.0.0', license: 'MIT', repository: id === 'a' ? 'https://example.org/a' : null })),
    resolve: { nodes: [
      { id: 'app', deps: [dep('b'), dep('testonly', 'dev'), dep('buildonly', 'build')] },
      { id: 'b', deps: [dep('a')] }, { id: 'a', deps: [] }, { id: 'testonly', deps: [] }, { id: 'buildonly', deps: [] },
    ] },
  }
  assert.equal(text(shipped(meta)), '## Rust libraries built into Obsydyn\n\na 1.0.0 (MIT) https://example.org/a\nb 1.0.0 (MIT)\n')
})

test('crates cargo cannot answer for come from the lock file', () => {
  const block = (n, src) => `[[package]]\nname = "${n}"\nversion = "2.0.0"\n${src ? 'source = "registry"\n' : ''}`
  const lock = block('here', true) + block('linux', true) + block('gone', true) + block('own', false)
  const got = others(lock, [{ name: 'here', version: '2.0.0' }], n => (n === 'linux' ? 'license = "MIT"\nrepository = "https://example.org/l"\n' : undefined))
  assert.deepEqual(got.map(p => [p.name, p.license, p.repository]), [['linux', 'MIT', 'https://example.org/l'], ['gone', 'licence: https://crates.io/crates/gone/2.0.0', null]])
})
