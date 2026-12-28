// The live landscapes: every wallpaper has one, every one has a name, and weak graphics cards step down.
import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { judge, KEEP, lines, pace, recall, view } from '../src/lib/land/pace.ts'

const dir = new URL('../src/lib/land/scenes/', import.meta.url)
const theme = readFileSync(new URL('../src/lib/theme.ts', import.meta.url), 'utf8')
const walls = theme.match(/export const WALLS[^=]*= \[([^\]]*)\]/)[1].match(/'(\w+)'/g).map(s => s.slice(1, -1)).filter(w => !['theme', 'gradient', 'picture', 'gameart', 'plain'].includes(w))

test('every wallpaper scene has its landscape and its name', () => {
  assert.equal(walls.length, 20)
  for (const w of walls) {
    assert.ok(existsSync(new URL(`${w}.ts`, dir)), `${w} has no landscape`)
    assert.match(theme, new RegExp(`\\b${w}: '[A-Z]`), `${w} has no name`)
  }
  assert.deepEqual(readdirSync(dir).map(f => f.replace('.ts', '')).sort(), [...walls].sort())
})
test('a slow card gets a lighter landscape, a very slow one the drawn wallpaper', () => {
  assert.equal(judge(2, 5), 2)
  assert.equal(judge(2, 30), 1)
  assert.equal(judge(1, 30), 0)
  assert.equal(judge(0, 20), 0)
  assert.equal(judge(0, 60), -1)
  assert.equal(judge(2, 500), -1)
  assert.ok(lines(0) < lines(1) && lines(1) < lines(2))
})
test('only a cheap picture is drawn at every tick', () => { assert.equal(pace(2), 1); assert.equal(pace(9), 2) })
test('one slow measurement does not count for ever', () => {
  assert.equal(recall(null, 5, 2), 2)
  assert.equal(recall('0|1000', 2000, 2), 0)
  assert.equal(recall('-1|1000', 1000 + KEEP, 2), 2)
  assert.equal(recall('2|1000', 2000, 1), 1)
  assert.equal(recall('rubbish', 2000, 2), 2)
})
test('a wide screen shows the same width as 16:9, a taller one more height', () => {
  const wide = (f, a) => Math.tan((f * Math.PI) / 360) * a
  assert.ok(Math.abs(wide(view(40, 32 / 9), 32 / 9) - wide(40, 16 / 9)) < 1e-9)
  assert.equal(view(40, 16 / 9), 40)
  assert.equal(view(40, 16 / 10), 40)
})
