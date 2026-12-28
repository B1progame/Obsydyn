// node --test tools/   What of Obsydyn Wrapped may go to the person's own website (src/lib/wrapshare.ts).
import test from 'node:test'
import assert from 'node:assert/strict'
import { calcWrapped } from '../src/lib/wrapcalc.ts'
import { toRecord, without } from '../src/lib/wrapshare.ts'

const t = (y, m, d, h = 12) => new Date(y, m - 1, d, h).getTime() / 1000
const ses = (g, start, secs) => ({ g, start, end: start + secs, secs })
const GAMES = [{ id: 'steam:1', source: 'steam' }, { id: 'steam:hidden', source: 'steam' }, { id: 'app:tool', source: 'app', title: 'Discord' }]
const names = { 'steam:1': 'Seen Game', 'steam:hidden': 'Secret Game', 'app:tool': 'Discord' }
const title = id => names[id] ?? ''
function input(log, extra = {}) {
  return { year: 2027, now: t(2027, 12, 20), log, games: GAMES, secs: {}, yearTotals: () => null, trophies: [], seen: {}, genreOf: () => '', name: 'Player', ...extra }
}
const plays = () => Array.from({ length: 12 }, (_, m) => [ses('steam:1', t(2027, m + 1, 3, 20), 3600), ses('steam:hidden', t(2027, m + 1, 9, 10), 7200), ses('app:tool', t(2027, m + 1, 11), 9000)]).flat()
const trophy = (name, pct) => ({ earned: t(2027, 3, 4), name, icon: '', tier: 'gold', pct })
const extra = {
  secs: { 'steam:1': 99999, 'steam:hidden': 999999 },
  trophies: [{ game: 'steam:hidden', list: [trophy('Secret trophy', 0.1)] }, { game: 'steam:1', list: [trophy('Open trophy', 5)] }, { game: 'app:tool', list: [trophy('Tool trophy', 1)] }],
}

test('a hidden or locked game leaves no time, name or trophy behind', () => {
  const r = toRecord(calcWrapped(without(input(plays(), extra), new Set(['steam:hidden']))), title)
  const text = JSON.stringify(r)
  assert.ok(!text.includes('Secret') && !text.includes('steam:hidden'), text)
  assert.equal(r.secs, 12 * 3600)
  assert.equal(r.top.length, 1)
  assert.equal(r.ach.n, 1)
  assert.equal(r.ach.rare.name, 'Open trophy')
})

test('games only: a program is neither time nor achievement', () => {
  const r = toRecord(calcWrapped(input(plays(), extra)), title)
  assert.equal(r.secs, 36 * 3600)
  assert.ok(!JSON.stringify(r).includes('Discord'))
  assert.equal(r.months.length, 12)
  assert.equal(r.weekdays.length, 7)
  assert.equal(r.parts.length, 4)
  assert.equal(r.months[0], 180)
  assert.equal(r.kind, 'dated')
})

test('launcher totals are labelled, carry no invented months, and exclude what is hidden', () => {
  const r = toRecord(calcWrapped(without(input([], { secs: { 'steam:1': 36000, 'steam:hidden': 90000 } }), new Set(['steam:hidden']))), title)
  assert.equal(r.kind, 'all')
  assert.equal(r.secs, 36000)
  assert.equal(r.months, undefined)
  assert.equal(r.longest, undefined)
})

test('an empty year gives nothing', () => {
  const w = calcWrapped(input([]))
  assert.equal(w && toRecord(w, title), null)
})

test('a record stays small', () => {
  const long = 'x'.repeat(500)
  const r = toRecord(calcWrapped(input(plays(), extra)), () => long)
  assert.equal(r.top[0].name.length, 80)
  assert.ok(JSON.stringify(r).length < 2000, String(JSON.stringify(r).length))
})
