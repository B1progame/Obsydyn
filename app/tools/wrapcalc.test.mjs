// node --test tools/   (Node 22.6 or newer reads the .ts file directly)
// The sums behind Obsydyn Wrapped. The whole file runs again under other time zones (a child process each).
import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { calcWrapped, cardsOf, clean, eachHour, splitGenres, launcherOf, isGame, findComeback, humanOf, MAX_CARDS } from '../src/lib/wrapcalc.ts'

const ZONES = ['Europe/Berlin', 'America/Los_Angeles', 'Asia/Kolkata', 'Pacific/Auckland', 'UTC']
const tz = process.env.WRAP_TZ
if (!tz) {
  for (const z of ZONES) {
    test('all the sums hold in ' + z, () => {
      const r = spawnSync(process.execPath, ['--test', fileURLToPath(import.meta.url)], { env: { ...process.env, TZ: z, WRAP_TZ: z }, encoding: 'utf8' })
      assert.equal(r.status, 0, r.stdout.slice(-1500) + r.stderr.slice(-500))
    })
  }
}

const H = 3600
const t = (y, m, d, h = 12, mi = 0) => new Date(y, m - 1, d, h, mi).getTime() / 1000
const GAMES = [
  { id: 'steam:1', source: 'steam' }, { id: 'epic:2', source: 'epic' }, { id: 'gog:3', source: 'gog' },
  { id: 'steam:4', source: 'steam' }, { id: 'epic:5', source: 'epic' }, { id: 'lutris:6', source: 'lutris' },
]
const ses = (g, start, secs) => ({ g, start, end: start + secs, secs })
function input(log, extra = {}) {
  return { year: 2027, now: t(2027, 12, 20), log, games: GAMES, secs: {}, yearTotals: () => null, trophies: [], seen: {}, genreOf: () => '', name: 'Ben', ...extra }
}
const sum = a => a.reduce((n, v) => n + v, 0)
const near = (a, b, eps = 1) => assert.ok(Math.abs(a - b) <= eps, `${a} is not ${b}`)

// a year with an Epic game on top, no hours from any launcher
function epicYear() {
  const log = []
  for (let d = 0; d < 60; d++) log.push(ses('epic:2', t(2027, 1, 3 + d * 3, 20), 2 * H))   // 60 sessions of 2 h = 120 h
  for (let d = 0; d < 20; d++) log.push(ses('steam:1', t(2027, 2, 1 + d * 5, 18), 1 * H))  // 20 h
  for (let d = 0; d < 10; d++) log.push(ses('gog:3', t(2027, 3, 2 + d * 7, 23), 1.5 * H))  // 15 h
  return log
}

test('an Epic game with only dated sessions is treated like any other: top list, months, launchers', () => {
  const w = calcWrapped(input(epicYear()))
  assert.equal(w.dated, true)
  assert.equal(w.basis, 'dated')
  assert.equal(w.top[0].id, 'epic:2')
  near(w.top[0].secs, 120 * H)
  near(w.secs, 155 * H)
  assert.equal(w.sessions, 90)
  assert.deepEqual(w.launchers.map(l => l.src), ['epic', 'steam', 'gog'])
  near(w.launchers[0].share, 120 / 155, 0.001)
  near(sum(w.launchers.map(l => l.share)), 1, 0.001)
  assert.equal(w.monthLead[0], 'epic:2')
  near(sum(w.months), w.secs)
  { const c = cardsOf(w); assert.ok(c.includes("launchers") && c.includes("top") && c.includes("month")) }
})

test('only Epic games: still a full show, and no launcher split of one', () => {
  const log = epicYear().filter(s => s.g === 'epic:2')
  const w = calcWrapped(input(log))
  assert.equal(w.launchers.length, 1)
  assert.ok(!cardsOf(w).includes('launchers'))
  assert.ok(cardsOf(w).includes('hours'))
})

test('launcher totals without dates never count into the year', () => {
  const log = [ses('epic:2', t(2027, 5, 1, 20), 2 * H), ses('epic:2', t(2027, 6, 1, 20), 2 * H), ses('steam:1', t(2027, 6, 2, 20), 1 * H)]
  const w = calcWrapped(input(log, { secs: { 'steam:1': 900 * H, 'gog:3': 400 * H, 'epic:2': 30 * H } }))
  near(w.secs, 5 * H)
  assert.equal(w.top[0].id, 'epic:2')
  near(w.top[0].secs, 4 * H)
  assert.equal(w.top.length, 2)                       // the gog game has hours, but none with a date: not in the year's list
  near(w.lifetime, 1330 * H)                          // only ever "in total"
})

test('no dated play: the launchers stand in, and say which kind', () => {
  const w = calcWrapped(input([], { secs: { 'steam:1': 50 * H, 'gog:3': 10 * H }, trophies: [{ game: 'steam:1', list: [{ earned: t(2027, 4, 1), name: 'a', icon: '', tier: 'bronze', pct: 5 }] }] }))
  assert.equal(w.dated, false)
  assert.equal(w.basis, 'all')
  near(w.allTime, 60 * H)
  assert.equal(w.topAllTime, true)
  assert.deepEqual(cardsOf(w).filter(c => ['intro', 'hours', 'trophies', 'top', 'final'].includes(c)), ['intro', 'hours', 'top', 'trophies', 'final'])
  const y = calcWrapped(input([], { secs: { 'steam:1': 80 * H }, yearTotals: () => ({ secs: { 'steam:1': 30 * H }, since: 0, until: 0 }) }))
  assert.equal(y.basis, 'year')
  near(y.allTime, 30 * H)
})

test('two games logged at the same time never make more time than the clock has', () => {
  const log = [ses('epic:2', t(2027, 3, 3, 20), 3 * H), ses('steam:1', t(2027, 3, 3, 20), 3 * H), ses('gog:3', t(2027, 3, 3, 21), 2 * H)]
  const w = calcWrapped(input(log))
  near(w.secs, 3 * H)
  assert.ok(Math.max(...w.grid) <= 86400)
  assert.ok(w.top.every(x => x.secs <= 3 * H + 1))
})

test('no day over 24 hours, even with a log full of nonsense', () => {
  const log = []
  for (let i = 0; i < 40; i++) log.push(ses('epic:2', t(2027, 7, 1, 0), 30 * H))
  log.push({ g: 'steam:1', start: 0, end: t(2027, 7, 5), secs: 5 * H })
  log.push({ g: 'steam:1', start: NaN, end: t(2027, 7, 5), secs: 5 * H })
  log.push({ g: 'steam:1', start: t(2027, 7, 5), end: t(2027, 7, 5) - 50, secs: -3 })
  const w = calcWrapped(input(log))
  assert.ok(Math.max(...w.grid) <= 86400)
  assert.ok(w.secs <= 400 * 86400)
  assert.ok(w.parts.every(p => p.secs >= 0 && Number.isFinite(p.secs)))
  assert.ok(w.longest === null || w.longest.secs < 86400)
})

test('a session over midnight is split by the clock, the count belongs to the day it began', () => {
  const log = [ses('epic:2', t(2027, 5, 10, 23, 0), 3 * H)]
  const w = calcWrapped(input(log))
  const d = (m, day) => Math.round((Date.UTC(2027, m - 1, day) - Date.UTC(2027, 0, 1)) / 86400000)
  near(w.grid[d(5, 10)], 1 * H); near(w.grid[d(5, 11)], 2 * H)
  assert.equal(w.sessions, 1)
  assert.equal(w.weekdays.findIndex(v => v > 0) >= 0, true)
  near(w.hourOfDay[23], 1 * H); near(w.hourOfDay[0], 1 * H); near(w.hourOfDay[1], 1 * H)
  near(w.parts[3].secs, 3 * H)
})

test('a session over New Year: each year gets its part, the session belongs to the year it began in', () => {
  const log = [ses('epic:2', t(2027, 12, 31, 23, 0), 4 * H), ses('epic:2', t(2027, 6, 1, 12), H)]
  const a = calcWrapped(input(log, { year: 2027 }))
  const b = calcWrapped(input(log, { year: 2028, now: t(2028, 6, 1) }))
  near(a.secs, 2 * H)                                    // 1 hour of the long one + the other hour
  near(b.secs, 3 * H)
  assert.equal(a.sessions, 2)
  assert.equal(b.sessions, 0)
  near(a.grid[a.grid.length - 1], 1 * H)
  near(b.grid[0], 3 * H)
  assert.equal(a.longest.secs, 4 * H)                    // the whole session, in the year it began
  assert.equal(b.longest, null)
})

test('the year before counts only with real play, and the same way', () => {
  const old = []
  for (let m = 1; m <= 6; m++) for (let d = 0; d < 3; d++) old.push(ses(d === 0 ? 'steam:1' : 'epic:2', t(2026, m, 3 + d * 5, 20), 2 * H))   // 18 plays, 36 h, six months
  const w = calcWrapped(input([...epicYear(), ...old]))
  assert.equal(w.prev.year, 2026)
  near(w.prev.secs, 36 * H, 2)
  assert.equal(w.prev.months, 6)
  const few = calcWrapped(input([...epicYear(), ses('epic:2', t(2026, 5, 1, 20), 40 * H - 1), ses('steam:1', t(2026, 5, 5, 20), 2 * H)]))
  assert.equal(few.prev, null)                          // a year with one month of data is no year to compare with
  const small = calcWrapped(input([...epicYear(), ses('epic:2', t(2026, 5, 1, 20), 20 * 60)]))
  assert.equal(small.prev, null)
})

test('the streak, the best day, the first play, the longest session', () => {
  const log = [
    ses('epic:2', t(2027, 3, 1, 20), H), ses('epic:2', t(2027, 3, 2, 20), H), ses('steam:1', t(2027, 3, 3, 20), H), ses('epic:2', t(2027, 3, 4, 20), H),
    ses('steam:1', t(2027, 3, 7, 20), H), ses('steam:1', t(2027, 3, 8, 14), 5 * H),
  ]
  const w = calcWrapped(input(log))
  assert.equal(w.streak.best, 4)
  assert.equal(w.streak.lead, 'epic:2')
  assert.equal(new Date(w.streak.from * 1000).getDate(), 1)
  assert.equal(new Date(w.streak.to * 1000).getDate(), 4)
  near(w.bestDayOfYear.secs, 5 * H)
  assert.equal(w.first.game, 'epic:2')
  assert.equal(w.longest.game, 'steam:1')
  assert.equal(w.days, 6)
})

test('first played this year needs an honest start: not from a log that began in the year, not with hours from before', () => {
  const early = [ses('steam:1', t(2026, 12, 1, 20), H), ses('epic:2', t(2027, 2, 1, 20), 2 * H), ses('steam:4', t(2027, 2, 2, 20), 2 * H), ses('steam:1', t(2027, 2, 3, 20), H)]
  const a = calcWrapped(input(early, { secs: { 'steam:4': 90 * H } }))
  assert.deepEqual(a.started, ['epic:2'])                // steam:4 had 90 h before, steam:1 was played last year
  const fresh = calcWrapped(input(early.slice(1)))
  assert.deepEqual(fresh.started, [])                    // the log itself began this year: everything would look new
})

test('trophies: tiers, the rarest, a best day, finished games', () => {
  const tro = (game, dates, pcts, tier = 'bronze') => ({ game, list: dates.map((e, i) => ({ earned: e, name: game + i, icon: '', tier: i === 0 ? 'gold' : tier, pct: pcts[i] ?? null })) })
  const d = (m, day, h = 10) => t(2027, m, day, h)
  const w = calcWrapped(input([ses('epic:2', t(2027, 3, 1), H), ses('epic:2', t(2027, 3, 2), H), ses('epic:2', t(2027, 3, 3), H), ses('epic:2', t(2027, 3, 4), H), ses('epic:2', t(2027, 3, 5), H)], {
    trophies: [tro('steam:1', [d(3, 3, 9), d(3, 3, 10), d(3, 3, 11), d(4, 1)], [12, 1.4, 50, null]), tro('epic:2', [d(5, 1), d(6, 1)], [3, 4]), tro('gog:3', [t(2026, 5, 1), null], [1, 1]), tro('steam:4', [d(7, 1), null], [])],
  }))
  assert.equal(w.tro.n, 7)
  assert.equal(w.tro.tiers.gold, 3)
  assert.equal(w.tro.rarest.name, 'steam:11')
  assert.equal(w.tro.bestDay.n, 3)
  assert.equal(new Date(w.tro.bestDay.at * 1000).getDate(), 3)
  assert.deepEqual(w.finished, ['steam:1', 'epic:2'])
  assert.equal(w.tro.lead, 'steam:1')
})

test('genres need most of the year behind them, and split a list', () => {
  assert.deepEqual(splitGenres('Action, RPG; Indie / ab'), ['Action', 'RPG', 'Indie'])
  const log = [ses('steam:1', t(2027, 3, 1), 4 * H), ses('epic:2', t(2027, 3, 2), 2 * H), ses('steam:4', t(2027, 3, 3), 1 * H)]
  const genre = id => ({ 'steam:1': 'Action, Adventure', 'epic:2': 'Adventure', 'steam:4': '' })[id] ?? ''
  const w = calcWrapped(input(log, { genreOf: genre }))
  assert.equal(w.genres[0].name, 'Adventure')
  near(w.genres[0].secs, 6 * H)
  const none = calcWrapped(input(log, { genreOf: id => (id === 'steam:4' ? 'Racing, Sport' : '') }))
  assert.deepEqual(none.genres, [])                      // the known genres cover only a seventh of the play
})

test('a game that is no longer in the library has no place in the lists but its hours stay in the year', () => {
  const w = calcWrapped(input([ses('gone:9', t(2027, 3, 1), 2 * H), ses('epic:2', t(2027, 3, 2), 2 * H)]))
  near(w.secs, 4 * H)
  assert.deepEqual(w.top.map(x => x.id), ['epic:2'])
})

test('clean: a play is made safe', () => {
  assert.equal(clean({ g: 'a', start: 10, end: 5, secs: 0 }), null)
  assert.equal(clean({ g: 'a', start: 0, end: NaN, secs: 5 }), null)
  assert.equal(clean({ g: 'a', start: 0, end: 100, secs: 3 * 86400 * 30 }), null)
  const c = clean({ g: 'a', start: 100, end: 400, secs: 9999 })
  assert.equal(c.secs, 300)
  const m = clean({ g: 'a', start: 0, end: 4000, secs: 1000 })
  assert.equal(m.start, 3000)                           // no start saved: it is taken from the length
})

test('eachHour never goes backwards and adds up, across a clock change', () => {
  for (const [start, len] of [[t(2027, 3, 28, 0), 5 * H], [t(2027, 10, 31, 0), 5 * H], [t(2027, 3, 14, 1), 4 * H], [t(2027, 11, 7, 0), 5 * H], [t(2027, 1, 1, 0, 20), 3 * H + 1500]]) {
    let tot = 0, last = -Infinity
    eachHour(start, start + len, (h, s) => { assert.ok(s > 0 && s <= 3600, 'part ' + s); assert.ok(h >= last); last = h; tot += s })
    near(tot, len, 0.5)
  }
})

test('few data still make a small show; none make none of the cards that need data', () => {
  const w = calcWrapped(input([ses('epic:2', t(2027, 4, 1, 20), 40 * 60), ses('epic:2', t(2027, 4, 2, 20), 40 * 60), ses('steam:1', t(2027, 4, 3, 20), 40 * 60)]))
  const c = cardsOf(w)
  assert.deepEqual(c, ['intro', 'hours', 'longest', 'launchers', 'top', 'p1', 'p2', 'idle', 'final'])
  assert.equal(w.sessions, 3)
  const one = calcWrapped(input(Array.from({ length: 30 }, (_, i) => ses('epic:2', t(2027, 1 + (i % 6), 1 + i, 20), H))))
  assert.equal(one.top.length, 1)
  assert.ok(!cardsOf(one).includes('launchers'))
  const nothing = calcWrapped(input([]))
  assert.deepEqual(cardsOf(nothing), ['intro', 'final'])
})

test('300 games, long run: fast and consistent', () => {
  const games = Array.from({ length: 300 }, (_, i) => ({ id: 'g:' + i, source: ['steam', 'epic', 'gog', 'xbox'][i % 4] }))
  const log = []
  for (let d = 0; d < 365; d++) for (let k = 0; k < 3; k++) log.push(ses('g:' + ((d * 7 + k * 13) % 300), t(2027, 1, 1 + d, 9 + k * 4), (20 + ((d + k) % 90)) * 60))
  const t0 = Date.now()
  const w = calcWrapped(input(log, { games }))
  assert.ok(Date.now() - t0 < 1500)
  assert.equal(w.top.length, 5)
  assert.equal(w.launchers.length, 4)
  near(sum(w.launchers.map(l => l.secs)), w.secs, 1)
  assert.equal(launcherOf('minecraft_java'), 'minecraft')
})

test('isGame: tools and launchers are not games, the person has the last word', () => {
  assert.equal(isGame({ id: 'ckan:ckan', source: 'native', title: 'CKAN' }), false)
  assert.equal(isGame({ id: 'modrinth:app', source: 'minecraft', title: 'Modrinth App' }) , true)
  assert.equal(isGame({ id: 'xbox:cloud', source: 'xbox', title: 'Xbox Cloud Gaming' }), false)
  assert.equal(isGame({ id: 'epic:launcher', source: 'epic', title: 'Epic Games Launcher' }), false)
  assert.equal(isGame({ id: 'steam:367520', source: 'steam', title: 'Hollow Knight' }), true)
  assert.equal(isGame({ id: 'ckan:ckan', source: 'native', title: 'CKAN' }, 'yes'), true)
  assert.equal(isGame({ id: 'steam:367520', source: 'steam', title: 'Hollow Knight' }, 'no'), false)
})

test('a thin year (two recorded minutes): totals and trophies carry the show, at least 20 pages, never more than the cap', () => {
  const games = Array.from({ length: 12 }, (_, i) => ({ id: 'steam:' + (100 + i), source: 'steam', title: 'Game ' + i }))
  const secs = Object.fromEntries(games.map((g, i) => [g.id, (60 - i * 4) * H]))
  const trophies = games.slice(0, 6).map((g, gi) => ({ game: g.id, list: Array.from({ length: 12 }, (_, k) => ({ earned: t(2027, 1 + ((gi + k) % 11), 2 + k, 8 + k), name: 'T' + gi + k, icon: '', tier: ['bronze', 'silver', 'gold', 'platinum'][k % 4], pct: k % 3 === 0 ? 2.5 : 40 })) }))
  const w = calcWrapped(input([ses('steam:100', t(2027, 12, 10, 21), 120)], { games, secs, trophies, genreOf: () => 'RPG', yearOf: () => 2018 }))
  assert.equal(w.thin, true)
  assert.equal(w.dated, false)
  const c = cardsOf(w)
  assert.ok(c.length >= 18 && c.length <= MAX_CARDS, 'pages: ' + c.length)
  assert.ok(c.includes('p1') && c.includes('r1'))
  assert.ok(!c.includes('month') && !c.includes('rhythm'))
  assert.equal(new Set(c).size, c.length)
})

test('all-time: year 0 is a review of totals only, and a year with lots of data has up to forty pages', () => {
  const log = epicYear()
  const all = calcWrapped(input(log, { year: 0, secs: { 'epic:2': 130 * H, 'steam:1': 40 * H } }))
  assert.equal(all.all, true)
  assert.equal(all.dated, false)
  assert.ok(all.allTime >= 170 * H)
  const c = cardsOf(all)
  assert.ok(!c.includes('month') && !c.includes('streak') && !c.includes('compare'))
  assert.ok(c.length <= MAX_CARDS)
})

test('a comeback needs a 90 day break after real play, and hours after it', () => {
  const log = [ses('steam:1', t(2026, 1, 5), 3 * H), ses('steam:1', t(2027, 3, 1), 2 * H), ses('steam:1', t(2027, 3, 2), 1 * H)]
  const c = findComeback(log, 2027, new Set(['steam:1']))
  assert.ok(c && c.game === 'steam:1' && c.gapDays > 300)
  assert.equal(findComeback([ses('steam:1', t(2027, 1, 5), 3 * H), ses('steam:1', t(2027, 2, 1), 2 * H)], 2027, new Set(['steam:1'])), null)
  assert.equal(humanOf(1 * H), null)
})

test('finished lists only names of games that are in the library', () => {
  const trophies = [{ game: 'steam:1', list: [{ earned: t(2027, 3, 3), name: 'A', icon: '', tier: 'gold', pct: 5 }] }, { game: 'steam:999', list: [{ earned: t(2027, 3, 3), name: 'B', icon: '', tier: 'gold', pct: 5 }] }]
  const w = calcWrapped(input(epicYear(), { trophies }))
  assert.ok(w.finished.every(id => GAMES.some(g => g.id === id)))
  assert.ok(!w.finished.includes('steam:999'))
})
