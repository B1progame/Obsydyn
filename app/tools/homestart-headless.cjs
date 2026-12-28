// Start and profile change begin on the Home tile; after an Epic sign-in the hours arrive by themselves.
// Mock data, headless muted Chrome, its own Vite server. PUPPETEER=<path to puppeteer-core> node tools/homestart-headless.cjs
const path = require('node:path')
const { pathToFileURL } = require('node:url')
const APP = path.resolve(__dirname, '..')
const puppeteer = require(process.env.PUPPETEER || 'puppeteer-core')
const CHROME = process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe'
const wait = ms => new Promise(r => setTimeout(r, ms))
let failed = 0
const is = (name, got, want) => { const ok = JSON.stringify(got) === JSON.stringify(want); if (!ok) failed++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : `: ${JSON.stringify(got)} instead of ${JSON.stringify(want)}`}`) }

;(async () => {
  const vite = await import(pathToFileURL(path.join(APP, 'node_modules/vite/dist/node/index.js')).href)
  const server = await vite.createServer({ root: APP, configFile: path.join(APP, 'vite.config.ts'), logLevel: 'error', server: { port: 0, strictPort: false, host: '127.0.0.1', hmr: false, watch: null } })
  await server.listen()
  const b = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--mute-audio'], protocolTimeout: 120000 })
  try {
    const p = await b.newPage(); await p.setViewport({ width: 1280, height: 720 })
    await p.evaluateOnNewDocument(() => {
      localStorage.clear()
      localStorage.setItem('obsydyn.mock.v1', JSON.stringify({ profiles: [{ id: 1, name: 'Mika', kind: { kind: 'full' }, pin: null }, { id: 2, name: 'Jo', kind: { kind: 'full' }, pin: null }], next: 3, settings: { '0': { guide_done: 'true', last_profile: '1', who_start: 'false', startup_anim: 'off' } }, plays: [] }))
    })
    await p.goto(server.resolvedUrls.local[0] + '?heroic=1', { waitUntil: 'networkidle0', timeout: 90000 })
    await p.waitForFunction(async () => { const { app } = await import('/src/lib/state.svelte.ts'); return app.ready && !app.intro && app.games.length > 0 }, { timeout: 60000, polling: 250 })
    await wait(1200)
    const run = js => p.evaluate(`(async () => { const s = await import('/src/lib/state.svelte.ts'); const a = s.app; ${js} })()`)
    const at = () => run(`const e = document.activeElement; return [a.sel, e?.classList.contains('home') ? 'home' : e?.getAttribute('title') || e?.className || '']`)
    is('start is on Home', await at(), ['', 'home'])
    await run(`await s.loadGames(a.all.map(g => ({ ...g })))`); await wait(400)
    is('games arriving late leave Home selected', await at(), ['', 'home'])

    const g = await run(`const g = s.topRow()[1]; [...document.querySelectorAll('.tiles .tile')].find(e => e.title === g.title).focus(); return { id: g.id, title: g.title }`)
    await run(`await s.loadPlay()`); await wait(300)
    is('a game stays selected after a round', (await at())[0], g.id)

    await run(`s.openOv('who')`); await wait(500)
    await run(`[...document.querySelectorAll('button.prof')].find(e => e.textContent.includes('Jo')).click()`); await wait(900)
    is('profile change goes to Home, not back to the game', await at(), ['', 'home'])

    // Epic: the first answer is empty (the server is slow), the second has the hours; the open sheet follows
    await run(`const g = a.games[0]; g.source = 'epic'; a.detailFor = g`); await wait(900)
    await run(`document.querySelector('[data-time]').click()`); await wait(400)
    await run(`const { api } = await import('/src/lib/api.ts'); let n = 0; api.importedPlay = async () => { await new Promise(r => setTimeout(r, 300)); return n++ ? [[a.games[0].id, 806400, 0, 'Epic']] : [] }
      const e = await import('/src/lib/epichours.svelte.ts'); window.__done = e.fetchEpicHours([0, 900])`)
    await wait(150)
    const sheet = () => run(`const t = document.querySelector('.pt .panel').textContent; return [t.includes('Fetching your hours from Epic'), t.includes('224')]`)
    is('the sheet says it is fetching', await sheet(), [true, false])
    await run(`await window.__done`); await wait(300)
    is('the hours appear in the open sheet', await sheet(), [false, true])
    is('and on the game page', await run(`return document.querySelector('[data-time] b').textContent.includes('224')`), true)
  } finally { await b.close(); await server.close() }
  process.exit(failed ? 1 : 0)
})().catch(e => { console.error(e); process.exit(1) })
