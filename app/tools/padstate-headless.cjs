// The whole way a controller takes, from the native reader's `pad-state` events (window.__obsPadFeed is the
// very function the listener calls) to the selection on screen: one press one step, a held direction
// repeats and stops, a drifting stick does nothing, a second controller works and nothing counts twice.
//   PUPPETEER=<path to puppeteer-core> node tools/padstate-headless.cjs
const path = require('node:path'), fs = require('node:fs'), os = require('node:os')
const { pathToFileURL } = require('node:url')
try { os.setPriority(os.constants.priority.PRIORITY_BELOW_NORMAL) } catch { /* not allowed: normal priority */ }
const APP = path.resolve(__dirname, '..')
const puppeteer = require(process.env.PUPPETEER || 'puppeteer-core')
const CHROME = process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe'
const wait = ms => new Promise(r => setTimeout(r, ms))
const args = process.argv.slice(2)
const out = args.includes('--out') ? args.splice(args.indexOf('--out'), 2)[1] : ''

const pageLib = () => {
  const name = e => !e || e === document.body ? '-' : (e.getAttribute('aria-label') || e.innerText || e.className || e.tagName).toString().trim().replace(/\s+/g, ' ').slice(0, 30)
  const state = { buttons: 0, axes: [0, 0, 0, 0] }
  // a DualSense reports all the time, also with nothing pressed
  setInterval(() => window.__obsPadFeed?.({ buttons: state.buttons, axes: [...state.axes] }), 30)
  const log = []
  let last = null
  setInterval(() => { const f = document.activeElement; if (f !== last) { last = f; log.push(name(f)) } }, 8)
  window.__t = { state, log, name, ids: new WeakMap() }
}
async function main() {
  const vite = await import(pathToFileURL(path.join(APP, 'node_modules/vite/dist/node/index.js')).href)
  process.chdir(APP)
  const server = await vite.createServer({ root: APP, configFile: path.join(APP, 'vite.config.ts'), logLevel: 'error', server: { port: 0, strictPort: false, host: '127.0.0.1', hmr: false, watch: null } })
  await server.listen()
  const url = server.resolvedUrls.local[0]
  const b = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--hide-scrollbars', '--mute-audio'], protocolTimeout: 600000 })
  let p, errors = []
  const boot = async () => {
    if (p) await p.close()
    p = await b.newPage(); await p.setViewport({ width: 1280, height: 720 })
    p.on('pageerror', e => errors.push(String(e.message).slice(0, 200)))
    p.on('dialog', d => d.dismiss())
    await p.evaluateOnNewDocument(() => { window.open = () => null; const st = Element.prototype.scrollTo, sb = Element.prototype.scrollBy
      Element.prototype.scrollTo = function (o, y) { return typeof o === 'object' ? st.call(this, { ...o, behavior: 'instant' }) : st.call(this, o, y) }
      Element.prototype.scrollBy = function (o, y) { return typeof o === 'object' ? sb.call(this, { ...o, behavior: 'instant' }) : sb.call(this, o, y) } })
    // a PC with games, two people and the setup done (the preview's own mock switches)
    await p.evaluateOnNewDocument(() => {
      localStorage.clear()
      // the second controller: an Xbox pad of the web view, its stick off centre by 0.15
      window.__web = { down: new Set(), axes: [0.15, 0.12, -0.15, 0.1] }
      navigator.getGamepads = () => [{ index: 0, id: 'Xbox 360 Controller (XInput STANDARD GAMEPAD)', connected: true, mapping: 'standard', axes: [...window.__web.axes], timestamp: performance.now(), buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: window.__web.down.has(i), touched: false, value: window.__web.down.has(i) ? 1 : 0 })) }]
      localStorage.setItem('obsydyn.online.mock', 'linked'); localStorage.setItem('obsydyn.online.mock.rich', '1')
      localStorage.setItem('obsydyn.mock.year', '1')
      localStorage.setItem('obsydyn.mock.v1', JSON.stringify({ profiles: [{ id: 1, name: 'Mika', kind: { kind: 'full' }, pin: null }, { id: 2, name: 'Jo', kind: { kind: 'full' }, pin: null }], next: 3, settings: { '0': { guide_done: 'true', last_profile: '1', who_start: 'false', startup_anim: 'off' } }, plays: [] }))
    })
    await p.goto(url + '?heroic=1', { waitUntil: 'networkidle0', timeout: 180000 })
    await p.waitForFunction(async () => { const { app } = await import('/src/lib/state.svelte.ts'); return app.ready && !app.intro }, { timeout: 120000, polling: 500 })
    await p.waitForFunction(async () => (await import('/src/lib/state.svelte.ts')).app.games.length > 0, { timeout: 30000, polling: 500 }).catch(() => console.error('no games in the mock'))
    await p.addStyleTag({ content: '*, *::before, *::after { transition: none !important; animation-duration: 1ms !important; animation-delay: 0s !important; animation-iteration-count: 1 !important; scroll-behavior: auto !important }' })
    await p.evaluate(pageLib)
    await wait(600)
  }
  const reset = () => p.evaluate(async () => {
    const s = await import('/src/lib/state.svelte.ts'), nav = await import('/src/lib/nav.ts'), a = s.app
    window.__t.state.buttons = 0; window.__t.state.axes = [0.15, -0.12, 0.1, -0.15]
    a.toasts.length = 0
    ;(await import('/src/lib/chat/web/call/call.svelte.ts')).call.phase = 'idle'; (await import('/src/lib/chat/web/call/party.svelte.ts')).party.id = ''
    const bar = await import('/src/lib/gamebar.svelte.ts')
    for (let i = 0; i < 8 && a.ov.length; i++) s.closeOv(a.ov[a.ov.length - 1])
    a.launching = null; a.running.length = 0; bar.gamebar.on = false; delete document.documentElement.dataset.bar
    a.detailFor = null; a.tab = 'home'; a.input = 'pad'
    await new Promise(r => setTimeout(r, 400))
    nav.focusFirst()
  })
  const SCREENS = {
    home: '',
    picker: `s.openOv('who')`,
    game: `a.detailFor = a.games[0]`,
    settings: `a.settingsCat = 'look'; s.openOv('settings')`,
    chat: `s.openOv('friends'); await new Promise(r => setTimeout(r, 900)); (await import('/src/lib/online.svelte.ts')).openChat?.('u1')`,
    call: `const w = await import('/src/lib/chat/web/call/state.svelte.ts'); w.app.user = { id: 'me', displayName: 'Mika' }; const c = await import('/src/lib/chat/web/call/call.svelte.ts'); c.call.phase = 'live'; c.call.peer = { id: 'u', username: 'jo', displayName: 'Jo', picture: false }; s.openOv('talk')`,
    chatgroup: `const w = () => new Promise(r => setTimeout(r, 900)); const on = await import('/src/lib/online.svelte.ts'); s.openOv('friends'); await w(); const tap = async t => { const e = [...document.querySelectorAll('button')].find(e => e.innerText.trim().startsWith(t)); if (!e) throw new Error('no button ' + t + ' among ' + [...document.querySelectorAll('[data-ov] button')].map(b => b.innerText.trim()).join('|')); e.click(); await w() }; on.on.chat = ''; await w(); await tap('New group')`,
    chatnights: `const w = () => new Promise(r => setTimeout(r, 900)); const on = await import('/src/lib/online.svelte.ts'); s.openOv('friends'); await w(); const tap = async t => { const e = [...document.querySelectorAll('button')].find(e => e.innerText.trim().startsWith(t)); if (!e) throw new Error('no button ' + t + ' among ' + [...document.querySelectorAll('[data-ov] button')].map(b => b.innerText.trim()).join('|')); e.click(); await w() }; on.openChat('u1'); await w(); await tap('More'); await tap('Game night')`,
    chatreport: `const w = () => new Promise(r => setTimeout(r, 900)); const on = await import('/src/lib/online.svelte.ts'); s.openOv('friends'); await w(); const tap = async t => { const e = [...document.querySelectorAll('button')].find(e => e.innerText.trim().startsWith(t)); if (!e) throw new Error('no button ' + t + ' among ' + [...document.querySelectorAll('[data-ov] button')].map(b => b.innerText.trim()).join('|')); e.click(); await w() }; on.openChat('u1'); await w(); await tap('More'); await tap('Report or block')`,
    chatgame: `const w = () => new Promise(r => setTimeout(r, 900)); const on = await import('/src/lib/online.svelte.ts'); s.openOv('friends'); await w(); const tap = async t => { const e = [...document.querySelectorAll('button')].find(e => e.innerText.trim().startsWith(t)); if (!e) throw new Error('no button ' + t + ' among ' + [...document.querySelectorAll('[data-ov] button')].map(b => b.innerText.trim()).join('|')); e.click(); await w() }; on.openChat('u1'); await w(); await tap('Send a game')`,
    chatstickers: `const w = () => new Promise(r => setTimeout(r, 900)); const on = await import('/src/lib/online.svelte.ts'); s.openOv('friends'); await w(); const tap = async t => { const e = [...document.querySelectorAll('button')].find(e => e.innerText.trim().startsWith(t)); if (!e) throw new Error('no button ' + t + ' among ' + [...document.querySelectorAll('[data-ov] button')].map(b => b.innerText.trim()).join('|')); e.click(); await w() }; on.openChat('u1'); await w(); await tap('Stickers')`,
    control: `s.openOv('control')`,
    bar: `(await import('/src/lib/api.ts')).api.gameBarOpen = async () => 'open'; a.running.push({ id: a.games[0].id, title: a.games[0].title, since: Date.now() }); await (await import('/src/lib/gamebar.svelte.ts')).toggleBar()`,
  }
  const BIT = { a: 0, b: 1, up: 12, down: 13, left: 14, right: 15 }
  const moves = () => p.evaluate(() => window.__t.log.length)
  const native = bits => p.evaluate(b => { window.__t.state.buttons = b }, bits)
  const stick = (x, y) => p.evaluate((x, y) => { window.__t.state.axes = [x, y, 0.1, -0.15] }, x, y)
  const webKey = (i, on) => p.evaluate((i, on) => window.__web.down[on ? 'add' : 'delete'](i), i, on)
  const tap = async (i, ms = 90) => { await native(1 << i); await wait(ms); await native(0); await wait(220) }
  const where = () => p.evaluate(() => window.__t.name(document.activeElement))
  const counted = async act => { await p.evaluate(() => { window.__t.log.length = 0 }); await act(); return p.evaluate(() => [...window.__t.log]) }
  /** a direction in which something lies, from where the selection is now */
  const open_dir = async () => { for (const d of ['down', 'right', 'up', 'left']) { const l = await counted(() => tap(BIT[d])); if (l.length) return d } return null }
  const BACK = { down: 'up', up: 'down', left: 'right', right: 'left' }
  await boot()
  const bad = []
  for (const [nm, js] of Object.entries(SCREENS)) {
    if (process.argv[2] && !process.argv[2].split(',').includes(nm)) continue
    const fail = m => bad.push(nm + ': ' + m)
    try {
      await reset()
      await p.evaluate(`(async () => { const s = await import('/src/lib/state.svelte.ts'), a = s.app; ${js} })()`)
      await wait(1400)
      if (process.env.WHERE) console.log(nm, await p.evaluate(() => [...document.querySelectorAll('[data-ov]')].map(e => e.parentElement.className).join(' > ') + ' | focus ' + window.__t.name(document.activeElement) + ' in ' + document.activeElement.closest('[data-ov]')?.parentElement.className))
      let l = await counted(() => wait(1500))
      if (l.length) fail('two drifting sticks move the selection: ' + l.join(' > '))
      const d = await open_dir()
      if (!d) { fail('no direction moves the selection from ' + await where()); continue }
      await tap(BIT[BACK[d]])
      l = await counted(() => tap(BIT[d])); if (l.length !== 1) fail(`one press ${d} made ${l.length} steps: ${l.join(' > ')}`)
      await tap(BIT[BACK[d]])
      // held: it goes on, and stops when let go
      const one = await counted(() => tap(BIT[d])); await tap(BIT[BACK[d]])
      l = await counted(async () => { await native(1 << BIT[d]); await wait(1100); await native(0); await wait(100) })
      const after = await counted(() => wait(700))
      if (after.length) fail(`goes on after ${d} is let go: ${after.join(' > ')}`)
      const held = l.length
      for (let i = 0; i < 20; i++) { const x = await counted(() => tap(BIT[BACK[d]])); if (!x.length) break }
      // the stick: a push is one step, falling back to its drift none
      const sd = { down: [0.1, 0.92], up: [0.1, -0.92], right: [0.92, 0.1], left: [-0.92, 0.1] }[d]
      l = await counted(async () => { await stick(...sd); await wait(150); await stick(0.15, -0.12); await wait(500) })
      if (l.length !== 1) fail(`one push of the stick made ${l.length} steps: ${l.join(' > ')}`)
      await tap(BIT[BACK[d]])
      // the second controller
      l = await counted(async () => { await webKey(BIT[d], true); await wait(90); await webKey(BIT[d], false); await wait(300) })
      if (l.length !== 1) fail(`one press on the second controller made ${l.length} steps: ${l.join(' > ')}`)
      await tap(BIT[BACK[d]])
      // both at once on the same button is one step
      l = await counted(async () => { await webKey(BIT[d], true); await native(1 << BIT[d]); await wait(90); await webKey(BIT[d], false); await native(0); await wait(300) })
      if (l.length !== 1) fail(`both controllers at once made ${l.length} steps: ${l.join(' > ')}`)
      console.log(`${nm}: ${d}, held 1.1 s ${held} steps, at ${await where()}`)
      // back closes what was opened
      if (nm !== 'home') {
        const shut = () => p.evaluate(async () => { const a = (await import('/src/lib/state.svelte.ts')).app; return !a.ov.length && !a.detailFor })
        for (let i = 0; i < 4 && !await shut(); i++) await tap(BIT.b, 100)
        if (!await shut()) fail('Circle does not lead back: ' + await p.evaluate(async () => { const a = (await import('/src/lib/state.svelte.ts')).app; return a.ov.join() }))
        else if (await where() === '-') { await wait(700); await tap(BIT.right); if (await where() === '-') fail('nothing is selected after going back') }
      }
    } catch (e) { fail(String(e.message).slice(0, 250)); await boot() }
  }
  for (const x of bad) console.log('FAIL ' + x)
  console.log(bad.length ? bad.length + ' failures' : 'pad-state path: all good')
  await b.close(); await server.close()
  if (bad.length) process.exitCode = 1
}
main().catch(e => { console.error(e); process.exit(1) })
