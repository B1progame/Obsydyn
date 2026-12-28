// Headless check of the merged controller list (src/lib/padsrc.svelte.ts) and of navigation fed by the native source.
// Needs a running `npx vite` (mock data, no app) and Chrome. Vite allows one dev server per project: if another one runs, pass its address as OBS_URL (it may not be on 5173). Usage:
//   OBS_URL=http://127.0.0.1:5173/ CHROME="C:/Program Files/Google/Chrome/Application/chrome.exe" PUPPETEER=<path to puppeteer-core> node tools/padsrc-headless.cjs
const assert = require('node:assert')
const puppeteer = require(process.env.PUPPETEER || 'puppeteer-core')
const URL = process.env.OBS_URL || 'http://127.0.0.1:5173/'
const CHROME = process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe'
const wait = ms => new Promise(r => setTimeout(r, ms))

;(async () => {
  const b = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--hide-scrollbars', '--mute-audio'] })
  const p = await b.newPage(); await p.setViewport({ width: 1280, height: 720 })
  await p.goto(URL, { waitUntil: 'networkidle0' }); await wait(9000) // the intro
  const merge = await p.evaluate(async () => {
    const m = await import('/src/lib/padsrc.svelte.ts')
    const mk = (id, mapping, idx, a) => ({ index: idx, id, connected: true, mapping, timestamp: 0, axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: i === a, touched: false, value: i === a ? 1 : 0 })) })
    const ds = 'DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)'
    const nat = { s: { kind: 'ds5', name: 'DualSense Wireless Controller', vendor: 0x54c, product: 0xce6, bt: true, connected: true, buttons: 1, axes: [0, 0, 0, 0], lt: 0, rt: 0 }, at: performance.now() }
    const now = () => performance.now(), pressed = l => l.buttons.map((x, i) => (x.pressed ? i : -1)).filter(i => i >= 0)
    const o = {}
    let l = m.mergePads([mk(ds, 'standard', 0, 0)], nat, now()); o.same = [l.length, l[0].src, pressed(l[0])]
    const usb = { s: { ...nat.s, bt: false }, at: nat.at }; l = m.mergePads([mk(ds, 'standard', 0, 0)], usb, now()); o.cable = [l.length, l[0].src, pressed(l[0])]
    usb.s.buttons = 2; l = m.mergePads([mk(ds, 'standard', 0, 0)], usb, now()); o.union = [l.length, pressed(l[0])]
    nat.s.buttons = 1
    nat.s.buttons = 2; l = m.mergePads([mk(ds, 'standard', 0, 7)], nat, now()); o.btOnlyNative = [l.length, l[0].src, pressed(l[0])]
    l = m.mergePads([mk('054c generic', '', 0, 5)], nat, now()); o.nonstd = [l.length, l[0].src, l[0].index, pressed(l[0])]
    l = m.mergePads([mk('Xbox 360 Controller (STANDARD GAMEPAD Vendor: 045e)', 'standard', 1, 0)], nat, now()); o.xbox = [l.length, l.map(x => x.src + x.index)]
    l = m.mergePads([mk(ds, 'standard', 0, 0)], { s: nat.s, at: now() - 5000 }, now()); o.stale = [l.length, l[0].src]
    o.gone = m.mergePads([], { s: { ...nat.s, connected: false }, at: now() }, now()).length
    l = m.mergePads([], nat, now()); o.only = [l.length, l[0].index, l[0].mapping]
    return o
  })
  assert.deepStrictEqual(merge.same, [1, 'hid', [0]], 'over Bluetooth the native reader alone speaks for the pad, one pad counts once')
  assert.deepStrictEqual(merge.cable, [1, 'both', [0]], 'one physical pad counts once')
  assert.deepStrictEqual(merge.btOnlyNative, [1, 'hid', [1]], 'a stuck or wrong button of the engine over Bluetooth is ignored')
  assert.deepStrictEqual(merge.union, [1, [0, 1]], 'a press from either source counts')
  assert.deepStrictEqual(merge.nonstd, [1, 'hid', 0, [1]], 'a web pad without the standard layout is replaced')
  assert.deepStrictEqual(merge.xbox, [2, ['web1', 'hid100']])
  assert.deepStrictEqual(merge.stale, [1, 'web'])
  assert.strictEqual(merge.gone, 0)
  assert.deepStrictEqual(merge.only, [1, 100, 'standard'])

  const act = () => p.evaluate(() => { const a = document.activeElement; return a ? (a.textContent || '').trim().slice(0, 30) : '' })
  const press = async (bits, ms = 120) => { await p.evaluate(x => window.__obsPadFeed({ buttons: x }), bits); await wait(ms); await p.evaluate(() => window.__obsPadFeed({ buttons: 0 })); await wait(150) }
  const first = await act()
  await press(1 << 13) // D-pad down
  const moved = await act()
  assert.notStrictEqual(moved, first, 'the native D-pad moves the focus')
  await press(1 << 0) // A
  await wait(800)
  await press(1 << 15); await press(1 << 15)
  const after = await act()
  assert.ok(after, 'the focus moves on in the launcher')
  await b.close()
  console.log('padsrc headless check passed', { first, moved, after })
})().catch(e => { console.error(e); process.exit(1) })
