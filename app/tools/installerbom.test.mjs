// Tauri writes its own byte order mark in front of the installer template: a second one stops makensis on line 1.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

for (const app of ['app', 'lite']) {
  test(`${app}: installer.nsi starts without a byte order mark`, () => {
    const start = readFileSync(new URL(`../../${app}/src-tauri/installer/installer.nsi`, import.meta.url)).subarray(0, 3)
    assert.notEqual(start.toString('hex'), 'efbbbf')
  })
}
