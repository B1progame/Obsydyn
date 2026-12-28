// Through real pad events: a lost selection comes back by itself, and A on a text box brings the on-screen keys
// (Circle puts them away, the box has the selection again). Needs a running `npx vite`, like padsrc-headless.cjs.
//   OBS_URL=... PUPPETEER=<path to puppeteer-core> node tools/padkeys-headless.cjs
const assert = require('node:assert')
const puppeteer = require(process.env.PUPPETEER || 'puppeteer-core')
const URL = process.env.OBS_URL || 'http://127.0.0.1:5173/'
const CHROME = process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe'
const wait = ms => new Promise(r => setTimeout(r, ms))

;(async () => {
  const b = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--hide-scrollbars', '--mute-audio'] })
  const p = await b.newPage(); await p.setViewport({ width: 1280, height: 720 })
  await p.evaluateOnNewDocument(() => {
    localStorage.clear()
    localStorage.setItem('obsydyn.mock.year', '1')
    localStorage.setItem('obsydyn.mock.v1', JSON.stringify({ profiles: [{ id: 1, name: 'Mika', kind: { kind: 'full' }, pin: null }], next: 2, settings: { '0': { guide_done: 'true', last_profile: '1', startup_anim: 'off' } }, plays: [] }))
    const down = new Set(); window.padDown = down
    navigator.getGamepads = () => [{ index: 0, id: 'Xbox 360 Controller', connected: true, mapping: 'standard', timestamp: 0, axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: down.has(i), touched: down.has(i), value: down.has(i) ? 1 : 0 })) }]
  })
  await p.goto(URL, { waitUntil: 'networkidle0', timeout: 180000 }); await wait(4000)
  const tap = async i => { await p.evaluate(i => window.padDown.add(i), i); await wait(120); await p.evaluate(i => window.padDown.delete(i), i); await wait(400) }
  const A = 0, B = 1, DOWN = 13
  const selected = () => p.evaluate(() => !!document.activeElement?.hasAttribute('data-f'))
  await tap(DOWN)
  await p.evaluate(() => document.activeElement.blur()); await wait(900)
  assert.ok(await selected(), 'a lost selection is put back')
  await p.evaluate(() => { const i = document.createElement('input'); i.id = 'box'; i.setAttribute('data-f', ''); i.setAttribute('aria-label', 'Box'); i.style.cssText = 'position:fixed;left:10px;top:300px;width:200px;height:40px;z-index:999'; document.body.append(i); i.focus() })
  await tap(A); await wait(300)
  assert.ok(await p.$('.at [data-ov]'), 'A on a text box brings the keys')
  await tap(A)
  await tap(B); await wait(300)
  assert.ok(!(await p.$('.at [data-ov]')), 'Circle puts the keys away')
  assert.strictEqual(await p.evaluate(() => document.activeElement.id), 'box')
  console.log('pad keys and focus: all good')
  await b.close()
})().catch(e => { console.error(e.message); process.exit(1) })
