// The Linux call engine's rules, without a browser: review findings 15 to 18 and the dropping of old pictures.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8').replace(/\r\n/g, '\n')
const link = () => import('../src/lib/chat/enginelink.ts')

test('a busy or failing server does not end a call inside the engine', () => {
  const main = read('engine/main.ts')
  assert.match(main, /if \(!endsCall\(String\(e\)\)\) return !!me\.user/)
})

/** an app whose every command waits until the test lets it through */
function fake() {
  const log = [], open = []
  const invoke = (cmd, args) => new Promise((res, rej) => {
    log.push(args?.name ?? cmd)
    open.push({ cmd, res, rej })
  })
  const step = async () => { await new Promise(r => setImmediate(r)); open.shift()?.res(); await new Promise(r => setImmediate(r)) }
  const drain = async () => { for (let i = 0; i < 40; i++) await step() }
  return { invoke, log, open, step, drain }
}

test('a message sent while the engine stops starts its successor, after the stop, and it stays known', async () => {
  const { engineLink } = await link()
  const f = fake()
  let gone = 0
  const l = engineLink(f.invoke, { greet: () => [['rules', 1]], gone: () => gone++, failed: () => assert.fail('failed') })
  void l.send('act')
  await f.drain()
  f.log.length = 0
  void l.stop()
  assert.equal(l.running, false, 'stopped at once, so nothing late is sent to it')
  assert.equal(l.hearing, false)
  void l.send('push') // a ring, while the old one is still closing
  await f.drain()
  assert.deepEqual(f.log, ['engine_stop', 'rules', 'push'])
  assert.equal(l.running, true, 'the new engine is known, so its idle ends it')
  assert.equal(l.hearing, true)
  assert.equal(gone, 1)
})

test('wishes still waiting for a stopped engine do not start another', async () => {
  const { engineLink } = await link()
  const f = fake()
  const l = engineLink(f.invoke, { greet: () => [], gone: () => {}, failed: () => assert.fail('failed') })
  void l.send('a')
  void l.send('view')
  void l.stop()
  await f.drain()
  assert.ok(!f.log.includes('view'), f.log.join())
  assert.equal(f.log.at(-1), 'engine_stop')
})

test('an engine that dies or does not start is said once', async () => {
  const { engineLink } = await link()
  const f = fake()
  const said = []
  const l = engineLink(f.invoke, { greet: () => [], gone: () => {}, failed: why => said.push(why) })
  void l.send('act')
  await f.drain()
  l.died('sandbox')
  l.died('sandbox')
  assert.deepEqual(said, ['sandbox'])
  assert.equal(l.running, false)
  const bad = engineLink(cmd => (cmd === 'engine_send' ? Promise.reject('engine') : Promise.resolve()), { greet: () => [], gone: () => {}, failed: why => said.push(why) })
  assert.equal(await bad.send('act'), false)
  assert.deepEqual(said, ['sandbox', 'engine'])
})

test('the sentences for that are there in every language', () => {
  const remote = read('src/lib/chat/remote.svelte.ts')
  const texts = [...remote.matchAll(/tr\('((?:The calls|This Linux)[^']*)'\)/g)].map(m => m[1])
  assert.equal(texts.length, 2)
  for (const l of ['de', 'es', 'fr', 'it', 'nl', 'pl', 'pt', 'pt-BR', 'tr']) {
    const file = JSON.parse(read(`src/lang/${l}.json`))
    for (const t of texts) assert.ok(file[t], `${l}: ${t}`)
  }
})

test('closing the window ends the engine', () => {
  const lib = read('src-tauri/src/lib.rs')
  const arm = lib.split('\n').find(l => l.includes('WindowEvent::Destroyed') && l.includes('label == "main"'))
  assert.match(arm ?? '', /enginex::/)
})

test('pictures are dropped, never queued', async () => {
  const { frameGate } = await link()
  const g = frameGate(2000)
  assert.equal(g.take('a', 0), true)
  assert.equal(g.take('a', 100), false, 'the last one is not on screen yet')
  assert.equal(g.take('b', 100), true)
  g.shown('a')
  assert.equal(g.take('a', 200), true)
  assert.equal(g.take('a', 2300), true, 'a lost answer does not stop the picture for good')
})

test('the Linux packages carry what the sandbox needs', () => {
  const conf = JSON.parse(read('src-tauri/tauri.engine.conf.json'))
  for (const k of ['deb', 'rpm']) assert.ok(conf.bundle.linux[k].postInstallScript, k)
  assert.match(read('src-tauri/' + conf.bundle.linux.deb.postInstallScript), /chmod 4755 .*chrome-sandbox/)
  const flatpak = read('../packaging/flatpak/dev.obsydyn.app.yml')
  assert.match(flatpak, /^base: org\.electronjs\.Electron2\.BaseApp$/m)
  assert.match(flatpak, /test -x \/app\/lib\/Obsydyn\/engine\/obsydyn-engine/)
  assert.match(read('src-tauri/src/enginex.rs'), /zypak-wrapper/)
  assert.doesNotMatch(read('src-tauri/src/enginex.rs') + read('../lite/electron/engine/main.mjs'), /no-sandbox/)
})
