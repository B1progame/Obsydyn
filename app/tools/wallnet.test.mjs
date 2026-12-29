import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { due } from '../src/lib/wallnetrule.ts'
import { page } from '../src/lib/land/frame.ts'
import { build, check } from './scenes.mjs'
import { player } from './landplayer.js'

const src = new URL('../../scenes/src/', import.meta.url), live = new URL('../../scenes/live/', import.meta.url)

test('new wallpapers are looked for once a day', () => {
  const day = 86400000
  assert.ok(due(null, 5) && due('x', 5) && due('1000', 1000 + day) && due('5000', 10))
  assert.ok(!due('1000', 1000 + day - 1))
})
test('the frame of a downloaded landscape has no network and its program stays whole', () => {
  const p = page('a("</script><!--")')
  assert.match(p, /default-src 'none'/)
  assert.doesNotMatch(p, /connect-src|https?:/)
  assert.equal(p.match(/<\/script>/g).length, 1)
  assert.ok(!p.includes('<!--'))
})
test('the frame itself gets no rights', () => {
  const s = fs.readFileSync(new URL('../src/lib/land/frame.ts', import.meta.url), 'utf8')
  assert.match(s, /setAttribute\('sandbox', 'allow-scripts'\)/)
})
test('every landscape on GitHub fits the engine in the app and has its preview and names', async () => {
  const names = JSON.parse(fs.readFileSync(new URL('names.json', src), 'utf8'))
  if (!fs.existsSync(live)) return
  for (const f of fs.readdirSync(live).filter(f => f.endsWith('.js'))) {
    const id = f.slice(0, -3), code = fs.readFileSync(new URL(f, live), 'utf8')
    const head = JSON.parse(code.split('\n')[0].slice(2))
    assert.deepEqual(head, { kit: 1, names: check(id, names) }, id)
    assert.ok(fs.existsSync(new URL(id + '.jpg', live)), id + ' has no preview')
    for (const [, part] of code.matchAll(/require\([`"']([^`"']+)[`"']\)/g)) assert.ok(['three', 'kit', 'plants', 'three/addons/utils/BufferGeometryUtils.js'].includes(part), id + ' wants ' + part)
    assert.equal(code.slice(code.indexOf('\n') + 1), await build(id), id + ': run node app/tools/scenes.mjs again')
  }
})
test('the program inside the frame can be built', async () => { assert.ok((await player()).length > 300000) })
