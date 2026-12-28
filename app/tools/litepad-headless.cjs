// Lite's own pages with a controller (lite/web): the welcome page, the offline page and the shell's question
// "another program wants to use this account". Fake shell, fake pad, headless Chrome.
//   PUPPETEER=<path to puppeteer-core> node tools/litepad-headless.cjs
const assert = require('node:assert'), http = require('node:http'), fs = require('node:fs'), path = require('node:path'), os = require('node:os')
try { os.setPriority(os.constants.priority.PRIORITY_BELOW_NORMAL) } catch { /* normal priority */ }
const puppeteer = require(process.env.PUPPETEER || 'puppeteer-core')
const CHROME = process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe'
const WEB = path.resolve(__dirname, '../../lite/web')
const wait = ms => new Promise(r => setTimeout(r, ms))
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.png': 'image/png' }

;(async () => {
  const srv = http.createServer((q, r) => {
    const f = path.join(WEB, path.basename(q.url === '/' ? 'index.html' : q.url.split('?')[0]))
    fs.readFile(f, (e, b) => { r.writeHead(e ? 404 : 200, { 'content-type': TYPES[path.extname(f)] || 'text/plain' }); r.end(e ? '' : b) })
  })
  await new Promise(ok => srv.listen(0, '127.0.0.1', ok))
  const b = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--hide-scrollbars', '--mute-audio'] })
  const p = await b.newPage(); await p.setViewport({ width: 1100, height: 760 })
  await p.evaluateOnNewDocument(() => {
    window.calls = []
    window.shell = { call: async (cmd, args) => { window.calls.push([cmd, args]); if (cmd === 'menu') return [{ id: 'open', text: 'Open', check: null }, { id: 'mute', text: 'Mute microphone', check: true }, { id: 'dnd', text: 'Do not disturb', check: false }, { id: '-' },
        { id: 'tray', text: 'Keep in the tray when closed', check: true }, { id: 'autostart', text: 'Start with Windows', check: false }, { id: 'shortcut', text: 'Mute with Ctrl+Alt+M', check: false }, { id: '-' }, { id: 'quit', text: 'Quit', check: null }]
      return cmd === 'state' ? { origin: '', dev: false, page: 'welcome', lang: 'en' } : null } }
    const down = new Set()
    window.padDown = down
    navigator.getGamepads = () => [{ index: 0, id: 'pad', connected: true, mapping: 'standard', axes: [0, 0, 0, 0], buttons: Array.from({ length: 18 }, (_, i) => ({ pressed: down.has(i), value: down.has(i) ? 1 : 0 })) }]
  })
  await p.goto(`http://127.0.0.1:${srv.address().port}/`, { waitUntil: 'networkidle0' })
  const hold = i => p.evaluate(i => window.padDown.add(i), i), let_ = i => p.evaluate(i => window.padDown.delete(i), i)
  const tap = async i => { await hold(i); await wait(60); await let_(i); await wait(60) }
  const A = 0, B = 1, UP = 12, DOWN = 13, LEFT = 14, RIGHT = 15
  const at = () => p.evaluate(() => document.activeElement.id || document.activeElement.textContent)
  const answers = () => p.evaluate(() => window.calls.filter(c => c[0] === 'answer_ask' && c[1].yes !== null).map(c => c[1].yes))
  const ask = id => p.evaluate(id => window.ask({ id, title: 'Sign in?', lines: ['Program: x', 'Code: AAAA-BBBB'], no: 'Do not allow', yes: 'Allow' }), id)

  // welcome: the field, the keys and Continue are reachable, an address can be typed
  assert.strictEqual(await at(), 'address')
  await tap(RIGHT); assert.strictEqual(await at(), 'Continue'); await tap(LEFT)
  assert.ok(await p.$('#keys'), 'keys for typing appear with the first press')
  await tap(DOWN); const first = await at(); await tap(A); await tap(RIGHT); const second = await at(); await tap(A)
  assert.strictEqual(await p.$eval('#address', e => e.value), first + second)
  const seen = new Set()
  for (let i = 0; i < 8; i++) { await tap(DOWN); seen.add(await at()) }
  for (let i = 0; i < 8 && await at() !== 'address'; i++) { await tap(UP); }
  assert.strictEqual(await at(), 'address', 'back up to the field')
  await tap(RIGHT); assert.strictEqual(await at(), 'Continue')

  // the question: "No" is selected, a button already held answers nothing
  await hold(A); await ask('1'); await wait(1000)
  assert.strictEqual(await at(), 'ask-no'); assert.deepStrictEqual(await answers(), [])
  await let_(A); await wait(100)
  await tap(A); assert.deepStrictEqual(await answers(), [false])
  // too early: nothing
  await ask('2'); await tap(RIGHT); await tap(A); assert.deepStrictEqual(await answers(), [false])
  // a script's click is not an answer
  await wait(800); await p.evaluate(() => document.getElementById('ask-yes').click()); assert.deepStrictEqual(await answers(), [false])
  await tap(LEFT); assert.strictEqual(await at(), 'ask-no'); await tap(RIGHT); await tap(A)
  assert.deepStrictEqual(await answers(), [false, true])
  // Circle says no
  await ask('3'); await wait(900); await tap(B); assert.deepStrictEqual(await answers(), [false, true, false])
  assert.ok(await p.$eval('#ask', e => e.hidden))
  // the keyboard: Escape says no
  await ask('4'); await p.keyboard.press('Escape'); assert.deepStrictEqual(await answers(), [false, true, false, false])

  // no connection: both buttons
  await p.evaluate(() => window.show('offline'))
  await tap(DOWN); assert.strictEqual(await at(), 'retry'); await tap(DOWN); assert.strictEqual(await at(), 'change')
  await tap(A); assert.ok(await p.evaluate(() => window.calls.some(c => c[0] === 'change_server')))

  // the window's own menu: Start, the Menu button, F10 and the mouse open it; every entry is reachable and it closes again
  const START = 9, VIEW = 8
  const open = () => p.$eval('#menu-panel', e => !e.hidden)
  const picked = () => p.evaluate(() => window.calls.filter(c => c[0] === 'menu_do').map(c => c[1].id))
  const name = () => p.evaluate(() => document.activeElement.textContent)
  await p.evaluate(() => window.show('welcome'))
  await tap(START); assert.ok(await open(), 'Start opens the menu'); assert.strictEqual(await name(), 'Open')
  const all = new Set(['Open'])
  for (let i = 0; i < 9; i++) { await tap(DOWN); all.add(await name()) }
  assert.strictEqual(all.size, 7, [...all].join())
  if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT })
  await tap(B); assert.ok(!await open()); assert.deepStrictEqual(await picked(), [''])
  await tap(START); await tap(DOWN); await tap(A); assert.deepStrictEqual(await picked(), ['', 'mute']); assert.ok(!await open())
  // the title bar's button is in the controller's ring
  await p.focus('#address'); await tap(UP); assert.strictEqual(await at(), 'menu'); await tap(A); assert.ok(await open()); await tap(START); assert.ok(!await open())
  await p.keyboard.press('F10'); await wait(100); assert.ok(await open())
  await p.keyboard.press('ArrowUp'); assert.strictEqual(await name(), 'Quit'); await p.keyboard.press('ArrowDown'); assert.strictEqual(await name(), 'Open')
  await p.keyboard.press('Escape'); assert.ok(!await open())
  await p.click('#menu'); await wait(100); assert.ok(await open()); await p.mouse.click(40, 700); assert.ok(!await open())
  await p.click('#menu'); await wait(100); await p.click('#menu-list button:last-of-type'); assert.strictEqual((await picked()).at(-1), 'quit')
  // the question closes the menu
  await p.click('#menu'); await wait(100); await ask('5'); assert.ok(!await open()); await p.keyboard.press('Escape')
  // over the server's page one button does nothing: View and Start held together for a second open the menu
  await p.evaluate(() => { document.activeElement?.blur(); window.show('site') })
  await tap(START); await tap(A); assert.ok(!await open())
  await hold(VIEW); await hold(START); await wait(600); assert.ok(!await open()); await wait(700); assert.ok(await open())
  await let_(VIEW); await let_(START); await wait(100); assert.ok(await open()); await tap(B); assert.ok(!await open())

  await b.close(); srv.close()
  console.log('lite pad: all good')
})().catch(e => { console.error(e); process.exit(1) })
