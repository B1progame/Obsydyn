// app/src/lib/chat/web holds the website's own wire and transfer code; a copy that drifts would break the two
// understanding each other. After changing the website: copy the file again.
import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'

const files = ['msgs.ts', 'media/types.ts', 'media/store.ts', 'media/transfer.ts', 'media/files.ts', 'media/payload.ts', 'media/sniff.ts', 'media/prepare.ts', 'media/mp4.ts',
  'game/dare.ts', 'effects/model.ts', 'effects/inview.ts', 'effects/BubbleEffect.svelte', 'effects/EffectText.svelte', 'effects/ScreenEffect.svelte', 'effects/Frost.svelte', 'effects/Sky.svelte',
  'stickers/ids.ts', 'stickers/cats.ts', 'stickers/Sticker.svelte', 'stickers/Scene.svelte', 'stickers/scenes.ts']
// calls and party (web/call/): the website's logic, the rest there are stand-ins
const calls = ['call.svelte.ts', 'party.svelte.ts', 'rtc.ts', 'relay.ts', 'mic.svelte.ts', 'micrules.ts', 'miclog.ts', 'ring.ts', 'speaking.svelte.ts', 'phone.ts', 'net.ts', 'platform.ts', 'noise/noise.ts']
files.push(...calls)
const where = f => (calls.includes(f) ? 'call/' : '')
/** the app's own files in web/ that stand where the website has one of the same name (paths inside web/) */
const standIns = ['crypto.ts', 'ui.svelte.ts', 'i18n.svelte.ts', 'media/medialang.ts', 'call/api.ts', 'call/banner.svelte.ts', 'call/crypto.ts', 'call/demo/video.ts',
  'call/endcard.svelte.ts', 'call/i18n.svelte.ts', 'call/route.svelte.ts', 'call/state.svelte.ts', 'call/ui.svelte.ts']

const web = '../src/lib/chat/web/'
const at = p => new URL(p, import.meta.url)
const read = p => readFileSync(at(p), 'utf8').replace(/\r\n/g, '\n')
/** the noise remover's own files outside src/ */
const assets = ['worklet.js', 'rnnoise.wasm', 'LICENSE.txt']

test('the chat modules copied from the website are still the website\'s', () => {
  for (const f of files) {
    const theirs = read(`../../online/web/src/lib/${f}`)
    const mine = read(`${web}${where(f)}${f}`)
    assert.equal(mine, theirs, f)
  }
  assert.equal(read('../public/voice/worklet.js'), read('../../online/web/public/voice/worklet.js'), 'voice/worklet.js')
  for (const f of assets) assert.equal(read(`../public/noise/${f}`), read(`../../online/web/public/noise/${f}`), f)
})

test('whatever the copies import is a copy that is compared, or a named stand-in', () => {
  const covered = new Set([...files.map(f => where(f) + f), ...standIns])
  const all = dir => readdirSync(at(web + dir)).flatMap(n => (statSync(at(web + dir + n)).isDirectory() ? all(`${dir}${n}/`) : [dir + n]))
  const seen = all('').filter(f => /\.(ts|svelte)$/.test(f))
  for (const f of seen) {
    // a file that has a website original is listed itself
    if (!standIns.includes(f)) assert.ok(covered.has(f), `${f} is not in the list`)
    if (standIns.includes(f)) continue
    for (const [, spec] of read(web + f).matchAll(/(?:from\s+|import\s*\(\s*|^import\s+)["'](\.[^"']*)["']/gm)) {
      const base = new URL(spec, at(web + f)).href
      const hit = ['', '.ts', '.svelte.ts', '.svelte'].map(e => new URL(base + e)).find(u => existsSync(u) && statSync(u).isFile())
      assert.ok(hit, `${f} imports ${spec}, which is not there`)
      const rel = hit.href.slice(at(web).href.length)
      assert.ok(covered.has(rel), `${f} imports ${rel}, which is not compared with the website`)
    }
  }
})

test('the app\'s Rust lets through every sticker and effect the website knows', () => {
  const rust = readFileSync(at('../../crates/obsydyn-online/src/rich.rs'), 'utf8')
  const list = name => [...new RegExp(`const ${name}: \\[&str; \\d+\\] = \\[([^\\]]*)\\]`).exec(rust)[1].matchAll(/"([a-z]+)"/g)].map(m => m[1])
  const model = read(web + 'effects/model.ts')
  const ts = name => [...new RegExp(`export const ${name} = \\[([^\\]]*)\\]`).exec(model)[1].matchAll(/"([a-z]+)"/g)].map(m => m[1])
  assert.deepEqual(list('TEXT_FX'), [...ts('TEXT'), ...ts('STYLE')])
  assert.deepEqual(list('BUBBLE'), ts('BUBBLE'))
  assert.deepEqual(list('SCREEN'), ts('SCREEN'))
  const names = /const NAMES = \{([\s\S]*?)\} as const/.exec(read(web + 'stickers/ids.ts'))[1]
  assert.deepEqual(list('STICKERS'), [...names.matchAll(/\b([a-z]+): \["/g)].map(m => m[1]))
})

test('the effect and group names are the website\'s, and every language has them and the sticker names', () => {
  const theirs = Object.fromEntries([...read('../../online/web/src/lib/media/texts.ts').matchAll(/"((?:fx|gif\.cat)\.[a-z]+)": \["[^"]*", "([^"]*)"\]/g)].map(m => [m[1], m[2]]))
  const mine = [...read(web + 'media/medialang.ts').matchAll(/^ {2}'([a-z.]+)': '([^']*)'/gm)]
  for (const [, key, en] of mine) assert.equal(en, theirs[key], key)
  for (const key of Object.keys(theirs).filter(k => !['fx.open', 'fx.hint'].includes(k))) assert.ok(mine.some(m => m[1] === key), `medialang lacks ${key}`)
  const stickers = [...read(web + 'stickers/ids.ts').matchAll(/\["[^"]*", "([^"]*)"\]/g)].map(m => m[1])
  for (const f of readdirSync(at('../src/lang/'))) {
    const dict = JSON.parse(read('../src/lang/' + f))
    for (const k of [...mine.map(m => m[2]), ...stickers]) assert.ok(dict[k], `${f}: ${k}`)
  }
})
