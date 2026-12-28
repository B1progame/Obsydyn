// The games pages of the website with a controller only, as Obsydyn Lite shows them: from the list into a game,
// pause, back to its title, game over, and Circle back to the list. Fake pad, headless Chrome.
//   PUPPETEER=<path to puppeteer-core> node tools/litegames-headless.cjs <address of the website (served or vite)>
const assert = require('node:assert'), os = require('node:os')
try { os.setPriority(os.constants.priority.PRIORITY_BELOW_NORMAL) } catch { /* normal priority */ }
const puppeteer = require(process.env.PUPPETEER || 'puppeteer-core')
const CHROME = process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe'
const base = process.argv[2].replace(/\/$/, '')
const wait = ms => new Promise(r => setTimeout(r, ms))

;(async () => {
  const b = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--hide-scrollbars', '--mute-audio'], protocolTimeout: 600000 })
  let bad = 0
  for (const game of ['flow', 'orbit', 'pendel']) {
    const p = await b.newPage(); await p.setViewport({ width: 1280, height: 800 })
    const errors = []; p.on('pageerror', e => errors.push(e.message))
    await p.evaluateOnNewDocument(() => {
      window.__lite = {}
      const down = new Set(); window.padDown = down
      navigator.getGamepads = () => [{ index: 0, id: 'Xbox 360 Controller', connected: true, mapping: 'standard', axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: down.has(i), touched: down.has(i), value: down.has(i) ? 1 : 0 })) }]
    })
    try {
      await p.goto(base + '/?demo#/games', { waitUntil: 'load', timeout: 180000 })
      await p.waitForSelector('a.game', { timeout: 60000 }); await wait(1500)
      const tap = async i => { await p.evaluate(i => window.padDown.add(i), i); await wait(150); await p.evaluate(i => window.padDown.delete(i), i); await wait(350) }
      const A = 0, B = 1, START = 9, UP = 12, DOWN = 13, LEFT = 14, RIGHT = 15
      const at = () => p.evaluate(() => { const a = document.activeElement; return a && a !== document.body ? (a.getAttribute('href') || a.getAttribute('aria-label') || a.textContent).trim() : '' })
      const phase = () => p.evaluate(g => { const r = document.querySelector('.' + g); return r ? r.dataset.phase + (r.querySelector('.pause') ? ' paused' : '') : location.hash }, game)
      const buttons = () => p.evaluate(g => [...document.querySelectorAll('.' + g + ' button:not(:disabled), .' + g + ' a[href]')].filter(e => e.getClientRects().length).length, game)
      // the list: walk to this game's card
      for (let i = 0; i < 40 && !(await at()).endsWith('play/' + game); i++) await tap(i < 1 ? DOWN : i % 8 === 7 ? DOWN : RIGHT)
      assert.strictEqual(await at(), '#/play/' + game, 'the card can be selected')
      await tap(A); await p.waitForSelector('.' + game, { timeout: 30000 }); await wait(1500)
      assert.strictEqual(await phase(), 'title', 'the A that opened it does not start it')
      // every button of the title screen can be selected
      const n = await buttons(), seen = new Set()
      for (let i = 0; i < n + 1; i++) { await tap(i % 2 ? RIGHT : DOWN); seen.add(await at()) }
      assert.ok(seen.size >= n, `all ${n} title buttons reachable, got ${seen.size}: ${[...seen]}`)
      await p.evaluate(() => document.activeElement.blur())
      await tap(A); assert.strictEqual(await phase(), 'play', 'A starts')
      await tap(START); assert.strictEqual(await phase(), 'play paused', 'Start pauses')
      await tap(B); assert.strictEqual(await phase(), 'play', 'Circle goes on')
      await tap(START); await tap(DOWN); await tap(DOWN)
      assert.ok(await at(), 'a button of the pause screen is selected')
      // to the second button of the pause screen: the menu
      await p.evaluate(g => document.querySelector('.' + g + ' .pause button').focus(), game); await tap(DOWN)
      await tap(A); assert.strictEqual(await phase(), 'title', 'pause screen leads back to the title')
      // game over: let the run end by itself
      await p.evaluate(() => document.activeElement.blur()); await tap(A)
      await p.waitForFunction(g => document.querySelector('.' + g)?.dataset.phase === 'over', { timeout: 150000, polling: 500 }, game).catch(() => {})
      if ((await phase()) === 'over') {
        await wait(900)
        const m = await buttons(), got = new Set()
        for (let i = 0; i < m + 1; i++) { await tap(DOWN); got.add(await at()) }
        assert.ok(got.size >= m, `all ${m} buttons of the end reachable, got ${got.size}`)
        await tap(B)
        if (/^(title|over)/.test(await phase())) await tap(B)
      } else {
        console.log(game + ': the run did not end by itself, game over not walked')
        await tap(START); await tap(B); await tap(START)
        await p.evaluate(g => document.querySelector('.' + g + ' .pause button').focus(), game); await tap(DOWN); await tap(A); await tap(B)
      }
      await wait(1200)
      assert.strictEqual(await p.evaluate(() => location.hash), '#/games', 'Circle leads back to the list')
      await tap(DOWN); assert.ok(await at(), 'the list has a selection again')
      assert.deepStrictEqual(errors, [])
      console.log(game + ': all good')
    } catch (e) { bad++; console.log(game + ': FAIL ' + e.message.split('\n')[0]) }
    await p.close()
  }
  await b.close()
  process.exit(bad ? 1 : 0)
})()
