// The app is a fixed 1920x1080 stage, scaled to the window. Inside it vh, vw and dvh still measure the
// real window and come out wrong on every other screen size (two thirds at 720p, double at 4K).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const src = fileURLToPath(new URL('../src', import.meta.url))
const files = dir => readdirSync(dir).flatMap(n => {
  const p = join(dir, n)
  return statSync(p).isDirectory() ? files(p) : /\.(svelte|css)$/.test(n) ? [p] : []
})

test('nothing on the scaled stage is measured in vh, vw or dvh', () => {
  const bad = files(src).flatMap(f => {
    const text = readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\/|<!--[\s\S]*?-->/g, '')
    return (text.match(/(?<![\w.-])\d*\.?\d+(dvh|svh|lvh|dvw|vh|vw|vmin|vmax)\b/g) ?? []).map(u => `${f.slice(src.length + 1)}: ${u}`)
  })
  assert.deepEqual(bad, [], 'use px of the 1920x1080 stage (1vh = 10.8px, 1vw = 19.2px)')
})

test('no window-size media query on the scaled stage', () => {
  const bad = files(src).filter(f => !/[\\/]chat[\\/]web[\\/]/.test(f))
    .filter(f => /@media[^{]*\((max|min)-(width|height|aspect-ratio)/.test(readFileSync(f, 'utf8')))
    .map(f => f.slice(src.length + 1))
  assert.deepEqual(bad, [], 'the stage is always 1920x1080: such a query measures the window and fires on small screens')
})
