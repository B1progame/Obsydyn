// Proof that app and website understand each other, made with the website's own TypeScript (Node 22.18+).
//   node website-samples.mjs            writes website.json (sealed by the website, opened by the Rust test)
//   node website-samples.mjs app.json   opens what the app sealed (written by the Rust test, see src/rich_tests.rs)
import { registerHooks } from 'node:module'
import { readFileSync, writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import assert from 'node:assert/strict'
registerHooks({ resolve(spec, ctx, next) { try { return next(spec, ctx) } catch (e) { if (spec.startsWith('.')) return next(spec + '.ts', ctx); throw e } } })

const lib = new URL('../../../../online/web/src/lib/', import.meta.url)
const { sealJson, openJson, b64url, fromB64url } = await import(new URL('crypto.ts', lib))
const { wire, readExtras } = await import(new URL('media/payload.ts', lib))
const { x25519 } = await import(pathToFileURL(new URL('../../../../online/web/node_modules/@noble/curves/esm/ed25519.js', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')))

const pair = n => { const priv = new Uint8Array(32).fill(n); return { priv, pub: x25519.getPublicKey(priv) } }
const web = pair(7), app = pair(9)

const file = 'AAAAAAAAAAAAAAAAAAAAAA', key = 'k'.repeat(43), hash = 'h'.repeat(43)
const media = [
  { id: file, kind: 'photo', mime: 'image/jpeg', size: 1234, w: 640, h: 480, key, hash, preview: { w: 2, h: 1, d: 'AAAAAAAA' } },
  { id: 'BBBBBBBBBBBBBBBBBBBBBB', kind: 'video', mime: 'video/mp4', size: 99999, w: 1280, h: 720, dur: 12, key, hash },
]
const to = { to: 'app-user' }
const samples = {
  text: wire('Hello, "you" 👋', {}, to),
  sticker: wire('GG', { sticker: 'gg', nc: true }, to),
  effects: wire('big 👋 wave', { fx: { r: [[0, 3, 'big'], [4, 6, 'shake']], b: 'slam', s: 'stars' } }, to),
  media: wire('2 photos', { media, nc: true }, to),
  del: wire('Message deleted', { del: { id: 'msg-00000001', at: 1700000000000 } }, to),
  reaction: wire('Reaction: heart', { re: { id: 'msg-00000002', r: 'heart' } }, to),
  unreaction: wire('Reaction', { re: { id: 'msg-00000002', r: '' } }, to),
  hostile: { t: 'text', text: 'x', ...to, st: 'nope', fx: { r: [[0, 9, 'big']], b: '<img>' }, media: [{ i: '../../x', k: 'photo' }], del: ['a', 1], re: ['msg-00000002', '<b>'], nc: 1 },
  group: wire('GG', { sticker: 'gg', nc: true }, { g: 'group-1' }),
}

if (process.argv[2]) {
  const theirs = JSON.parse(readFileSync(process.argv[2], 'utf8'))
  let n = 0
  for (const [name, blob] of Object.entries(theirs)) {
    const p = openJson(blob, web, b64url(app.pub))
    const want = samples[name]
    // what the website makes of the app's payload must equal what it makes of its own
    assert.equal(p.text, want.text, name)
    assert.deepEqual(readExtras(p, p.text.length), readExtras(want, want.text.length), name)
    assert.equal(p.g, want.g, name)
    n++
  }
  console.log(`website opened ${n} samples sealed by the app`)
} else {
  const out = { webPublic: b64url(web.pub), appPublic: b64url(app.pub), samples: {} }
  for (const [name, payload] of Object.entries(samples)) out.samples[name] = { payload, blob: sealJson(payload, web, b64url(app.pub)), read: readExtras(payload, payload.text.length) }
  writeFileSync(new URL('website.json', import.meta.url), JSON.stringify(out, null, 1) + '\n')
  console.log('written', Object.keys(out.samples).length, 'samples', typeof fromB64url)
}
