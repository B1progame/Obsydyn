// Walks every page, sheet and dialog of the app as a controller would (nav.ts move / activate / back) and lists
// what the controller cannot reach, where the selection is lost and where Circle does not lead back.
// Mock data, headless Chrome, its own Vite server with no hot reload. No app, no real pad.
//   PUPPETEER=<path to puppeteer-core> node tools/padwalk-headless.cjs [name filter, comma separated] [--out file.json]
const path = require('node:path'), fs = require('node:fs'), os = require('node:os')
const { pathToFileURL } = require('node:url')
try { os.setPriority(os.constants.priority.PRIORITY_BELOW_NORMAL) } catch { /* not allowed: normal priority */ }
const APP = path.resolve(__dirname, '..')
const puppeteer = require(process.env.PUPPETEER || 'puppeteer-core')
const CHROME = process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe'
const wait = ms => new Promise(r => setTimeout(r, ms))
const args = process.argv.slice(2)
const out = args.includes('--out') ? args.splice(args.indexOf('--out'), 2)[1] : ''
const only = (args[0] || '').split(',').filter(Boolean)
const DEPTH = Number(process.env.DEPTH || 2)

// ---- the screens ----
// Each is opened from a fresh Home; `s` is the app's state module, `a` its state, `g` a game of the mock.
const ov = (name, pre = '') => ({ name, js: `${pre}; s.openOv('${name}')` })
const SCREENS = [
  ...['home', 'library', 'media', 'store', 'apps', 'captures', 'minecraft', 'modrinth'].map(t => ({ name: 'tab:' + t, js: `(await import('/src/lib/nav.ts')).setTab('${t}')` })),
  ...[0, 1, 2, 3, 4, 5].map(i => ({ name: 'game:' + i, js: `a.detailFor = a.games[${i}] ?? a.games[0]` })),
  ...['control', 'friends', 'talk', 'lan', 'playnext', 'shelves', 'turnier', 'ablauf', 'rahmen', 'ownpics', 'round', 'help', 'idlesleep', 'news', 'wiki', 'storefind', 'room', 'find', 'scan', 'addgame', 'protonsetup', 'ptsetup', 'analyze', 'tools', 'extra', 'parental', 'history', 'kidtime', 'wakeup', 'kidlock', 'kidcode', 'restorefail', 'who', 'litelogin', 'guide', 'padoff', 'btmode', 'signin', 'padtest', 'phone', 'network', 'system', 'storage', 'clipstudio', 'makespace', 'picpick', 'applehome', 'applesetup', 'googlesetup', 'bluetooth', 'voice', 'remap', 'switchclose', 'playerlook', 'playergames', 'buttons', 'bhelper', 'padjoin', 'couch', 'trophies', 'stats', 'wrapped', 'updnote', 'recask', 'weather', 'downloads', 'calib'].map(n => ov(n)),
  ov('settings', `a.settingsCat = 'look'`),
  ov('storeitem', `a.storeSel = (await import('/src/lib/storedata.svelte.ts')).store?.cards?.[0] ?? a.storeSel`),
  ov('look', `a.pic = { g: a.games[0], kind: 'tile' }`),
  ov('which', `a.which = a.games[0]`),
  ov('approve', `a.detailFor = a.games[0]; a.approveFor = 'share'`),
  ov('crash', `a.crash = { id: a.games[0].id, title: a.games[0].title }`),
  ov('parentpin', `const q = (await import('/src/lib/parent.svelte.ts')).pinAsk; q.title = 'PIN'; q.note = ''; q.check = async () => ({ ok: false }); q.done = () => s.closeOv('parentpin')`),
  ov('saveowner', `a.saveOwnerFor = a.games[0]; a.saveOwnerPlay = false`),
  { name: 'homelib', js: `(await import('/src/lib/nav.ts')).focusEl(document.querySelector('.tile.lib'))`, wait: 1500 },
  { name: 'padtext', js: `const i = document.createElement('input'); i.setAttribute('aria-label', 'x'); document.body.append(i); (await import('/src/lib/padkeys.svelte.ts')).padType(i)` },
  // the noise switch of a running call and of the party page (the mock is nobody's account: one is set)
  { name: 'noise:party', must: 'noise', js: `const w = await import('/src/lib/chat/web/call/state.svelte.ts'); w.app.user = { id: 'me', displayName: 'Mika' }; const c = await import('/src/lib/chat/web/call/party.svelte.ts'); c.party.id = 'p1'; c.party.rooms = [{ id: 'p1', hostId: 'me', members: [{ id: 'me', displayName: 'Mika' }], invited: [] }]; s.openOv('talk')` },
  { name: 'noise:call', must: 'noise', js: `const w = await import('/src/lib/chat/web/call/state.svelte.ts'); w.app.user = { id: 'me', displayName: 'Mika' }; const c = await import('/src/lib/chat/web/call/call.svelte.ts'); c.call.peerId = 'jo'; c.call.mini = false; c.call.phase = 'active'` },
  // Wrapped runs by itself: its last card (the pictures to keep) is stepped to with Right, as a pad would
  { name: 'wrapped:end', wait: 1200, js: `s.openOv('wrapped'); await new Promise(r => setTimeout(r, 900)); const n = await import('/src/lib/nav.ts'); for (let i = 0; i < 70 && !document.querySelector('.wr .pk'); i++) { if (document.querySelector('.wr .stage') && document.activeElement !== document.querySelector('.wr .stage')) n.focusEl(document.querySelector('.wr .stage')); n.move('right'); await new Promise(r => setTimeout(r, 120)) }` },
  // every settings section, every step of the setup guide, every tab of a game page, the Lite account sheet
  ...'look sound display controllers'.split(' ').slice(0, 0).map(c => ov('settings', `a.settingsCat = '${c}'`)),
  ...Array.from({ length: 30 }, (_, i) => ({ name: 'cat:' + i, js: `const d = await import('/src/lib/settings-data.ts'); a.settingsCat = d.SET_ORDER[${i}] ?? d.SET_ORDER[0]; s.openOv('settings')`, wait: 1000 })),
  ...'welcome language network profile family access pc startup look tabs tools library online done'.split(' ').map(id => ({ name: 'guide:' + id, js: `a.guideAt = '${id}'; s.openOv('guide')`, wait: 1500 })),
  ...'start media trophies controls display mods files'.split(' ').map((t, i) => ({ name: 'gametab:' + t, js: `a.detailFor = a.games[0]; await new Promise(r => setTimeout(r, 700)); const tb = document.querySelectorAll('[role=tab]')[${i}]; tb?.click()`, wait: 1000 })),
  ...['ask', 'profile', 'wait'].map(step => ({ name: 'lite:' + step, js: `const l = (await import('/src/lib/litelogin.svelte.ts')).lite; l.found = { id: 'u', username: 'mika', name: 'Mika', picture: null, server: 'x', matches: 'none', later: false }; l.step = '${step}'; l.code = 'AAAA-BBBB'; l.busy = false; s.openOv('litelogin')` })),
  // a chat with everything in it (the play card too), a group, and the sheet that attaches things
  { name: 'chat:friend', wait: 2000, js: `s.openOv('friends'); await new Promise(r => setTimeout(r, 900)); (await import('/src/lib/online.svelte.ts')).openChat?.('u1'); await new Promise(r => setTimeout(r, 300)); if (!document.querySelector('[data-col=chat] [data-f]')) document.querySelector('[data-col=friends] [data-f]')?.click()` },
  // the chat's own sheets: a new group, game nights, report or block, a game, stickers
  { name: 'chatpanel:group', wait: 1500, js: `const w = () => new Promise(r => setTimeout(r, 900)); const on = await import('/src/lib/online.svelte.ts'); s.openOv('friends'); await w(); const tap = async t => { const e = [...document.querySelectorAll('button')].find(e => e.innerText.trim().startsWith(t)); if (!e) throw new Error('no button ' + t + ' among ' + [...document.querySelectorAll('[data-ov] button')].map(b => b.innerText.trim()).join('|')); e.click(); await w() }; on.on.chat = ''; await w(); await tap('New group')` },
  { name: 'chatpanel:nights', wait: 1500, js: `const w = () => new Promise(r => setTimeout(r, 900)); const on = await import('/src/lib/online.svelte.ts'); s.openOv('friends'); await w(); const tap = async t => { const e = [...document.querySelectorAll('button')].find(e => e.innerText.trim().startsWith(t)); if (!e) throw new Error('no button ' + t + ' among ' + [...document.querySelectorAll('[data-ov] button')].map(b => b.innerText.trim()).join('|')); e.click(); await w() }; on.openChat('u1'); await w(); await tap('More'); await tap('Game night')` },
  { name: 'chatpanel:report', wait: 1500, js: `const w = () => new Promise(r => setTimeout(r, 900)); const on = await import('/src/lib/online.svelte.ts'); s.openOv('friends'); await w(); const tap = async t => { const e = [...document.querySelectorAll('button')].find(e => e.innerText.trim().startsWith(t)); if (!e) throw new Error('no button ' + t + ' among ' + [...document.querySelectorAll('[data-ov] button')].map(b => b.innerText.trim()).join('|')); e.click(); await w() }; on.openChat('u1'); await w(); await tap('More'); await tap('Report or block')` },
  { name: 'chatpanel:game', wait: 1500, js: `const w = () => new Promise(r => setTimeout(r, 900)); const on = await import('/src/lib/online.svelte.ts'); s.openOv('friends'); await w(); const tap = async t => { const e = [...document.querySelectorAll('button')].find(e => e.innerText.trim().startsWith(t)); if (!e) throw new Error('no button ' + t + ' among ' + [...document.querySelectorAll('[data-ov] button')].map(b => b.innerText.trim()).join('|')); e.click(); await w() }; on.openChat('u1'); await w(); await tap('Send a game')` },
  { name: 'chatpanel:stickers', wait: 1500, js: `const w = () => new Promise(r => setTimeout(r, 900)); const on = await import('/src/lib/online.svelte.ts'); s.openOv('friends'); await w(); const tap = async t => { const e = [...document.querySelectorAll('button')].find(e => e.innerText.trim().startsWith(t)); if (!e) throw new Error('no button ' + t + ' among ' + [...document.querySelectorAll('[data-ov] button')].map(b => b.innerText.trim()).join('|')); e.click(); await w() }; on.openChat('u1'); await w(); await tap('Stickers')` },
  { name: 'launch', js: `a.launching = a.games[0]; s.openOv('launch')` },
  ov('components', `(await import('/src/lib/tricksui.svelte.ts')).tk.game = a.games[0]`),
  ov('dlls', `(await import('/src/lib/tricksui.svelte.ts')).tk.game = a.games[0]`),
  ...['full', 'steam', 'wait'].map(k => ({ name: 'padfull:' + k, js: `const p = (await import('/src/lib/padfx.svelte.ts')).padAsk; p.kind = '${k}'; p.answer = () => s.closeOv('padfull'); s.openOv('padfull')` })),
]

// ---- in the page ----
function pageLib() {
  const W = (window.__walk = {})
  const scope = () => { const l = document.querySelectorAll('[data-ov]'); return l.length ? l[l.length - 1] : document.body }
  const visible = el => { if (el.closest('[inert]') || (el.closest('details:not([open])') && el.tagName !== 'SUMMARY')) return false; const r = el.getBoundingClientRect(); return r.width > 2 && r.height > 2 && getComputedStyle(el).visibility !== 'hidden' }
  const fEls = () => [...scope().querySelectorAll('[data-f]')].filter(e => visible(e) && !e.matches(':disabled'))
  const label = el => `${el.tagName.toLowerCase()}.${(el.className?.baseVal ?? el.className ?? '').toString().split(' ').filter(c => !/^svelte-/.test(c)).slice(0, 2).join('.')} "${(el.getAttribute('aria-label') || el.textContent || el.getAttribute('placeholder') || el.type || '').replace(/\s+/g, ' ').trim().slice(0, 40)}"`
  W.scope = scope; W.fEls = fEls; W.label = label
  const ids = new WeakMap(); let n = 0
  W.sid = () => { const e = scope(); if (!ids.has(e)) ids.set(e, ++n); return ids.get(e) }
  W.focus = () => { const a = document.activeElement; return a && a !== document.body && a.hasAttribute('data-f') && visible(a) && scope().contains(a) ? label(a) : '' }
  W.state = async () => { const { app } = await import('/src/lib/state.svelte.ts'); return { ov: [...app.ov], tab: app.tab, game: app.detailFor?.id ?? '', sid: W.sid(), focus: W.focus() } }
  // things a mouse can use but the controller cannot select
  W.mouseOnly = () => {
    const sc = scope()
    const cand = new Set(sc.querySelectorAll('button, a[href], input:not([type=hidden]), select, textarea, summary, video[controls], audio[controls], [role=button], [role=slider], [role=switch], [role=tab], [role=checkbox], [tabindex]:not([tabindex="-1"])'))
    for (const e of sc.querySelectorAll('*')) if (getComputedStyle(e).cursor === 'pointer' && !(e.parentElement && getComputedStyle(e.parentElement).cursor === 'pointer')) cand.add(e)
    return [...cand].filter(e => !e.closest('[data-f]') && !e.querySelector('[data-f]') && visible(e) && !e.matches(':disabled') && getComputedStyle(e).pointerEvents !== 'none' && !(e.type === 'file') && !e.closest('[data-padskip]')).map(label)
  }
  W.walk = async () => {
    const nav = await import('/src/lib/nav.ts')
    let start = document.activeElement
    const opened = !!W.focus()
    if (!opened) { nav.focusFirst(); start = document.activeElement }
    if (!W.focus()) return { opened, n: fEls().length, unreachable: fEls().map(label), trap: [], stuck: fEls().length ? 'focusFirst selects nothing' : 'nothing to select', mouseOnly: W.mouseOnly() }
    const sid = W.sid(), seen = new Set([start]), q = [start], edges = new Map()
    let steps = 0, left = ''
    while (q.length && steps < 1600) {
      const el = q.shift()
      for (const d of ['up', 'down', 'left', 'right']) {
        if (!el.isConnected || !visible(el) && !el.closest('.scroll, .scroll-x, .catscroll')) break
        if ((d === 'left' || d === 'right') && el.hasAttribute('data-adj')) continue
        nav.focusEl(el)
        // what a selection brings up (the Library under Home's row) has to stand before the next step
        if (document.activeElement === el && !edges.has(el)) await new Promise(r => setTimeout(r, 80))
        nav.move(d); steps++
        await null
        const t = document.activeElement
        if (W.sid() !== sid) { left = `${d} from ${label(el)} leaves the screen`; continue }
        if (!t || t === document.body || !t.hasAttribute('data-f')) continue
        if (!edges.has(el)) edges.set(el, new Set())
        edges.get(el).add(t)
        if (!seen.has(t)) { seen.add(t); q.push(t) }
      }
    }
    // which of them lead back to where one started
    const back = new Set([start])
    for (let more = true; more;) { more = false; for (const [f, to] of edges) if (!back.has(f) && [...to].some(t => back.has(t))) { back.add(f); more = true } }
    if (start.isConnected) { nav.focusEl(start); await new Promise(r => setTimeout(r, 150)) }
    const all = fEls()
    const r = { opened, n: all.length, unreachable: all.filter(e => !seen.has(e)).map(label), trap: all.filter(e => seen.has(e) && !back.has(e)).map(label), stuck: left, mouseOnly: W.mouseOnly() }
    if (start.isConnected) nav.focusEl(start)
    return r
  }
  W.keys = () => fEls().map(label)
  // PROBE=1: where each direction leads from every control
  W.probe = async () => {
    const nav = await import('/src/lib/nav.ts')
    const at = e => { const r = e.getBoundingClientRect(); return `${label(e)} [${Math.round(r.left)},${Math.round(r.top)} ${Math.round(r.width)}x${Math.round(r.height)}]` }
    return fEls().map(el => at(el) + ['up', 'down', 'left', 'right'].map(d => { nav.focusEl(el); nav.move(d); const t = document.activeElement; return `\n      ${d}: ${t === el ? '-' : at(t)}` }).join(''))
  }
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
    (await import('/src/lib/state.svelte.ts')).app.toasts.length = 0
    const s = await import('/src/lib/state.svelte.ts'), nav = await import('/src/lib/nav.ts'), a = s.app
    for (let i = 0; i < 8 && a.ov.length; i++) s.closeOv(a.ov[a.ov.length - 1])
    a.launching = null; a.running.length = 0;
    ;(await import('/src/lib/chat/web/call/call.svelte.ts')).call.phase = 'idle'; (await import('/src/lib/chat/web/call/party.svelte.ts')).party.id = ''
    a.detailFor = null; a.tab = 'home'; a.input = 'pad'
    await new Promise(r => setTimeout(r, 250))
    nav.focusFirst()
  })
  const open = async sc => {
    await reset()
    await p.evaluate(`(async () => { const s = await import('/src/lib/state.svelte.ts'), a = s.app; ${sc.js} })()`)
    await wait(sc.wait || (/analyze|scan/.test(sc.name) ? 4000 : 700))
  }
  const results = []
  await boot()
  // SHARD=0/2 walks every second screen, so two can run side by side
  const [shard, shards] = (process.env.SHARD || '0/1').split('/').map(Number)
  for (const [nr, sc] of SCREENS.entries()) {
    if (nr % shards !== shard) continue
    if (only.length && !only.some(o => sc.name === o || sc.name.startsWith(o + ':'))) continue
    try {
      errors = []
      await open(sc)
      const seenScreens = new Set()
      await visit(sc, sc.name, [], 0, seenScreens)
      if (sc.must && !(await p.evaluate(() => window.__walk.fEls().some(e => e.getAttribute('role') === 'switch')))) results.push({ screen: sc.name, lost: 'the noise switch is not on this screen' })
    } catch (e) {
      results.push({ screen: sc.name, error: String(e.message).slice(0, 300) })
      await boot().catch(() => {})
    }
    process.stderr.write(sc.name + ' ')
  }

  /** `trail`: the labels pressed from the screen's opening to get here */
  async function visit(sc, name, trail, depth, seen) {
    const st = await p.evaluate(() => window.__walk.state())
    if (process.env.PROBE) { console.log('PROBE ' + name + '\n   ' + (await p.evaluate(() => window.__walk.probe())).join('\n   ')); return }
    const r = await p.evaluate(() => window.__walk.walk())
    const rec = { screen: name, ov: st.ov.join('>'), ...r, errors: errors.splice(0) }
    results.push(rec)
    const keys = await p.evaluate(() => window.__walk.keys())
    // Circle: exactly one step back
    if (st.ov.length && !trail.length) {
      await p.evaluate(async () => { (await import('/src/lib/nav.ts')).goBack() }); await wait(450)
      const after = await p.evaluate(() => window.__walk.state())
      rec.back = after.ov.length === st.ov.length - 1 ? 'ok' : after.sid !== st.sid || after.ov.join() !== st.ov.join() ? `ov ${st.ov.join('>')} -> ${after.ov.join('>') || '(none)'}` : 'nothing happens'
      if (!after.focus) rec.backFocus = 'no selection after Circle'
      await open(sc)
    }
    if (depth >= DEPTH) return
    // every control pressed once: what opens is walked too, and Circle has to lead back to the control
    const done = new Set()
    for (let i = 0; i < keys.length && i < 90; i++) {
      const key = keys[i]
      // rows of the same kind (one card per game) open the same sheet: three are enough
      const kind = key.split(' "')[0]
      if ([...done].filter(k => k.startsWith(kind + ' "')).length >= (kind.match(/card|tile|item|row|g\b/) ? 3 : 60)) continue
      done.add(key)
      const before = await p.evaluate(() => window.__walk.state())
      const ok = await p.evaluate(async k => { const w = window.__walk, nav = await import('/src/lib/nav.ts'); const el = w.fEls().find(e => w.label(e) === k); if (!el) return false; nav.focusEl(el); el.click(); return true }, key)
      if (!ok) continue
      await wait(420)
      let after = await p.evaluate(() => window.__walk ? window.__walk.state() : null)
      if (!after) { await boot(); await replay(sc, trail); continue }
      const newScope = after.sid !== before.sid, newPage = after.tab !== before.tab || after.game !== before.game
      if (!newScope && !newPage) {
        if (!after.focus) {
          // a row replaced under the selection: give it a moment
          await wait(400)
          if (!(await p.evaluate(() => window.__walk.focus()))) { results.push({ screen: name, lost: `selection lost after pressing ${key}` }); await replay(sc, trail) }
        }
        continue
      }
      const what = after.ov.join('>') || after.tab + (after.game ? ':game' : '')
      const sig = what + '|' + (await p.evaluate(() => window.__walk.keys().join(';'))).slice(0, 300)
      if (!seen.has(sig)) {
        seen.add(sig)
        const child = `${name} > ${key}`
        await visit(sc, child, [...trail, key], depth + 1, seen)
        // the walk inside may have pressed things: come to the child again, then leave it with one Circle
        if (depth + 1 < DEPTH) { await replay(sc, trail); await p.evaluate(async k => { const w = window.__walk, nav = await import('/src/lib/nav.ts'); const el = w.fEls().find(e => w.label(e) === k); if (el) { nav.focusEl(el); el.click() } }, key); await wait(420) }
        after = await p.evaluate(() => window.__walk.state())
        // the button itself closed the sheet: there is nothing to come back from
        if (after.ov.length >= before.ov.length && (after.sid !== before.sid || after.tab !== before.tab || after.game !== before.game)) {
          await p.evaluate(async () => { (await import('/src/lib/nav.ts')).goBack() }); await wait(500)
          const b2 = await p.evaluate(() => window.__walk.state())
          if (b2.sid !== before.sid || b2.ov.join() !== before.ov.join()) results.push({ screen: child, ret: `Circle leads to ${b2.ov.join('>') || b2.tab}, not back to ${before.ov.join('>') || before.tab}` })
          else if (!b2.focus) results.push({ screen: child, ret: 'no selection after Circle' })
          else if (b2.focus !== key) results.push({ screen: child, ret: `selection returns to ${b2.focus}, not to ${key}`, soft: true })
        }
      }
      await replay(sc, trail)
    }
  }
  async function replay(sc, trail) {
    await open(sc)
    for (const k of trail) { await p.evaluate(async k => { const w = window.__walk, nav = await import('/src/lib/nav.ts'); const el = w.fEls().find(e => w.label(e) === k); if (el) { nav.focusEl(el); el.click() } }, k); await wait(450) }
  }

  if (only.includes('playtime') || (!only.length && !shard)) {
    errors = []
    const nav = body => p.evaluate(`(async () => { const nav = await import('/src/lib/nav.ts'), s = await import('/src/lib/state.svelte.ts'); ${body} })()`)
    let failed = [], times = Number(process.env.TIMES || 20)
    await open({ name: 'game', js: `a.detailFor = a.games[0]` })
    for (let i = 0; i < times; i++) {
      await nav(`nav.focusFirst('[data-default]')`)
      let steps = 0
      while (steps++ < 8 && !(await p.evaluate(() => document.activeElement?.hasAttribute('data-time')))) { await nav(`nav.move('down')`); await wait(60) }
      if (steps > 8) { failed.push('the time is not reached going down from Play, only ' + await p.evaluate(() => [...document.querySelectorAll('[data-f]')].filter(e => e === document.activeElement || e.hasAttribute('data-time') || e.hasAttribute('data-default')).map(e => window.__walk.label(e) + ' ' + Math.round(e.getBoundingClientRect().top) + ',' + Math.round(e.getBoundingClientRect().left)).join(' / '))); break }
      await nav(`document.activeElement.click()`)
      // quick and slow hands
      await wait([20, 70, 150, 500][i % 4])
      await nav(`nav.goBack()`); await wait(350)
      const r = await p.evaluate(async () => ({ open: !!document.querySelector('.pt'), game: !!(await import('/src/lib/state.svelte.ts')).app.detailFor, back: document.activeElement?.hasAttribute('data-time') }))
      if (r.open || !r.game || !r.back) { failed.push(`run ${i + 1}: ${r.open ? 'sheet still open' : !r.game ? 'left the game page' : 'selection not back on the time'}`); await open({ name: 'game', js: `a.detailFor = a.games[0]` }) }
    }
    // a card that comes up over the sheet and goes again must not take Circle away from it
    await nav(`document.querySelector('[data-time]').click()`); await wait(300)
    await nav(`s.openOv('help')`); await wait(300)
    await nav(`nav.goBack()`); await wait(300)
    if (!(await p.evaluate(() => !!document.querySelector('.pt')))) failed.push('Circle on a card over the sheet closed the sheet too')
    await nav(`nav.goBack()`); await wait(350)
    if (await p.evaluate(() => !!document.querySelector('.pt'))) failed.push('after a card over it, Circle no longer closes the sheet')
    results.push({ screen: 'playtime x' + times, n: 1, lost: failed.join('; '), errors: errors.splice(0) })
  }
  await b.close(); await server.close()
  if (out) fs.writeFileSync(out, JSON.stringify(results, null, 1))
  let bad = 0
  for (const r of results) {
    const l = []
    if (r.error) l.push('ERROR ' + r.error)
    for (const k of ['unreachable', 'trap', 'mouseOnly']) if (r[k]?.length) l.push(`${k} ${r[k].length}/${r.n}: ${[...new Set(r[k])].slice(0, 6).join(' | ')}`)
    if (r.stuck) l.push(r.stuck)
    if (r.opened === false && r.n) l.push('opens with no selection')
    if (r.back && r.back !== 'ok') l.push('back: ' + r.back)
    if (r.backFocus) l.push(r.backFocus)
    if (r.lost) l.push(r.lost)
    if (r.ret && !r.soft) l.push(r.ret)
    if (r.errors?.length) l.push('js: ' + r.errors[0])
    if (l.length) { bad++; console.log(`## ${r.screen}\n   ${l.join('\n   ')}`) }
  }
  console.log(`\n${results.filter(r => r.n !== undefined).length} screens walked, ${bad} with something to look at`)
}
main().catch(e => { console.error(e); process.exit(1) })
