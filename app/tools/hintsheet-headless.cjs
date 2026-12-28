// Every button hint of the app's screens, for a PlayStation, an Xbox and any other controller: each hint
// must show that pad's symbols and no mark like [a] may be left in the text. Writes one contact sheet.
//   PUPPETEER=<path to puppeteer-core> node tools/hintsheet-headless.cjs <sheet.png> [de]
const path = require('node:path'), fs = require('node:fs'), os = require('node:os')
const { pathToFileURL } = require('node:url')
try { os.setPriority(os.constants.priority.PRIORITY_BELOW_NORMAL) } catch { /* not allowed: normal priority */ }
const APP = path.resolve(__dirname, '..')
const puppeteer = require(process.env.PUPPETEER || 'puppeteer-core')
const CHROME = process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe'
const wait = ms => new Promise(r => setTimeout(r, ms))
const args = process.argv.slice(2)
const out = args.includes('--out') ? args.splice(args.indexOf('--out'), 2)[1] : ''

const OUT = process.argv[2] || path.join(os.tmpdir(), 'hints.png')
const pageLib = () => {
  window.__pad = { id: 'Xbox 360 Controller (XInput STANDARD GAMEPAD)', down: new Set() }
}
const FAMS = [['ps', 'DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)'], ['xbox', 'Xbox 360 Controller (XInput STANDARD GAMEPAD)'], ['any', '8BitDo generic pad (Vendor: 2dc8 Product: 3106)']]
const ov = n => ({ name: n, js: `s.openOv('${n}')` })
const SCREENS = [
  ...['media', 'apps', 'library'].map(t => ({ name: 'tab:' + t, js: `(await import('/src/lib/nav.ts')).setTab('${t}')` })),
  ...['find', 'storefind', 'bluetooth', 'network', 'who', 'control', 'wrapped', 'voice', 'playerlook', 'padtest', 'parental', 'kidtime', 'calib', 'history', 'idlesleep'].map(ov),
  ...['tools', 'done', 'library'].map(id => ({ name: 'guide:' + id, js: `a.guideAt = '${id}'; s.openOv('guide')`, wait: 1200 })),
  ...Array.from({ length: 30 }, (_, i) => ({ name: 'cat:' + i, js: `const d = await import('/src/lib/settings-data.ts'); a.settingsCat = d.SET_ORDER[${i}] ?? d.SET_ORDER[0]; s.openOv('settings')` })),
  { name: 'keys', js: `const i = document.createElement('input'); i.setAttribute('aria-label', 'x'); document.body.append(i); (await import('/src/lib/padkeys.svelte.ts')).padType(i)` },
  { name: 'helphold', js: `(await import('/src/lib/help.svelte.ts')).help.show = true` },
  { name: 'toast', js: `s.toast('Press [guide] to come back', 600000)`, wait: 500 },
]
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
      window.__pad = { id: 'Xbox', down: new Set() }
      navigator.getGamepads = () => [{ index: 0, id: window.__pad.id, connected: true, mapping: 'standard', axes: [0, 0, 0, 0], timestamp: performance.now(), buttons: Array.from({ length: 18 }, (_, i) => ({ pressed: window.__pad.down.has(i), touched: false, value: window.__pad.down.has(i) ? 1 : 0 })) }]
      if (window.__lang) localStorage.setItem('obsydyn.mock.lang', window.__lang)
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
    a.toasts.length = 0; (await import('/src/lib/help.svelte.ts')).help.show = false
    ;(await import('/src/lib/padkeys.svelte.ts')).padText.el = null
    for (let i = 0; i < 8 && a.ov.length; i++) s.closeOv(a.ov[a.ov.length - 1])
    a.detailFor = null; a.tab = 'home'; a.input = 'pad'
    await new Promise(r => setTimeout(r, 300))
    nav.focusFirst()
  })
  const family = async ([, id]) => {
    await p.evaluate(async id => { window.__pad.id = id; await new Promise(r => setTimeout(r, 300)); window.__pad.down.add(10); await new Promise(r => setTimeout(r, 200)); window.__pad.down.clear() ; (await import('/src/lib/state.svelte.ts')).app.input = 'pad' }, id)
    await wait(200)
  }
  await boot()
  const rows = new Map(), bad = []
  for (const sc of SCREENS) {
    try {
      await reset()
      await p.evaluate(`(async () => { const s = await import('/src/lib/state.svelte.ts'), a = s.app; ${sc.js} })()`)
      await wait(sc.wait || 700)
      for (const fam of FAMS) {
        await family(fam)
        const found = await p.evaluate(() => {
          let n = 0
          return [...document.querySelectorAll('[data-btn]')].filter(e => e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden').map(e => {
            const box = e.closest('.hints, .foot, .keys, .hint, .note, .lead, .muted, .toast, .d, .l, .yk, .rows') || e.parentElement.parentElement
            box.scrollIntoView({ block: 'nearest' })
            if (!box.dataset.sheet) box.dataset.sheet = 'h' + (++n) + '-' + Math.round(performance.now())
            return { id: box.dataset.sheet, text: box.textContent.trim().replace(/\s+/g, ' '), family: e.dataset.family || 'key' }
          })
        })
        const raw = await p.evaluate(() => (document.body.innerText.match(/\[(a|b|x|y|lb|rb|menu|view|guide)\]/g) || []).join())
        if (raw) bad.push(sc.name + ': marks left in the text ' + raw)
        for (const f of found) {
          if (f.family !== fam[0]) bad.push(`${sc.name}: a ${f.family} symbol while a ${fam[0]} pad is used: ${f.text.slice(0, 60)}`)
          const key = (sc.name.startsWith('cat:') ? 'settings' : sc.name) + ' | ' + f.text
          const row = rows.get(key) || rows.set(key, {}).get(key)
          if (row[fam[0]]) continue
          const el = await p.$(`[data-sheet="${f.id}"]`); if (!el) continue
          await el.evaluate(e => e.scrollIntoView({ block: 'center' }))
          row[fam[0]] = await el.screenshot({ encoding: 'base64' }).catch(() => '')
        }
      }
      process.stderr.write(sc.name + ' ')
    } catch (e) { bad.push(sc.name + ': ' + String(e.message).slice(0, 200)); await boot() }
  }
  const sheet = await b.newPage(); await sheet.setViewport({ width: 1600, height: 900 })
  const cell = x => x ? `<img src="data:image/png;base64,${x}">` : ''
  await sheet.setContent(`<style>body{background:#1a1c24;color:#dde;font:13px sans-serif;margin:0}table{border-collapse:collapse;width:1600px}td,th{border:1px solid #445;padding:6px;vertical-align:middle}img{max-width:460px;max-height:150px}td:first-child{width:130px}</style><table><tr><th>where</th><th>PlayStation</th><th>Xbox</th><th>other</th></tr>${[...rows].map(([k, r]) => `<tr><td>${k.split(' | ')[0]}</td><td>${cell(r.ps)}</td><td>${cell(r.xbox)}</td><td>${cell(r.any)}</td></tr>`).join('')}</table>`)
  await sheet.screenshot({ path: OUT, fullPage: true })
  console.log('\n' + rows.size + ' hint places, sheet: ' + OUT)
  for (const x of [...new Set(bad)]) console.log(x)
  await b.close(); await server.close()
  if (bad.length) process.exitCode = 1
}
main().catch(e => { console.error(e); process.exit(1) })
