// node --test tools/
import test from 'node:test'
import assert from 'node:assert/strict'
import { searchName, searchNames, imageQuery } from '../src/lib/artname.ts'

test('Minecraft versions and profiles search for Minecraft', () => {
  assert.equal(searchName('Fabric 1.21.4', 'minecraft_java'), 'Minecraft')
  assert.equal(searchName('Minecraft: Java Edition 1.20.1', 'minecraft_java'), 'Minecraft')
  assert.equal(searchName('Minecraft Bedrock Edition', 'minecraft_bedrock'), 'Minecraft')
  assert.equal(searchName('My Modpack', 'minecraft_java'), 'Minecraft')
  assert.equal(searchName('Minecraft for Windows 1.21.50', ''), 'Minecraft')
  assert.equal(searchName('Minecraftia Tales', 'steam'), 'Minecraftia Tales')
})

test('version numbers, edition words and marks are dropped, the name stays', () => {
  assert.equal(searchName('Cyberpunk 2077\u2122 Ultimate Edition'), 'Cyberpunk 2077')
  assert.equal(searchName('The Witcher 3: Wild Hunt - Game of the Year Edition'), 'The Witcher 3: Wild Hunt')
  assert.equal(searchName('Hades (x64) v1.38'), 'Hades')
  assert.equal(searchName('Fallout 4 1.10.163'), 'Fallout 4')
  assert.equal(searchName('STAR WARS\u00ae Jedi: Survivor\u2122'), 'STAR WARS Jedi: Survivor')
  assert.equal(searchName('Sample Game [Build 1234]'), 'Sample Game')
})

test('numbers that belong to the name and years stay', () => {
  assert.equal(searchName('Half-Life 2'), 'Half-Life 2')
  assert.equal(searchName('Resident Evil 2 (2019)'), 'Resident Evil 2 (2019)')
  assert.equal(searchName('Doom'), 'Doom')
  assert.equal(searchName('1.5'), '1.5')
  assert.equal(searchName('Portal 2'), 'Portal 2')
})

test('the names to try', () => {
  assert.deepEqual(searchNames('Fabric 1.21.4', 'minecraft_java'), ['Minecraft'])
  assert.deepEqual(searchNames('Hades (x64)', 'native'), ['Hades (x64)', 'Hades'])
  assert.deepEqual(searchNames('Hades', 'native'), ['Hades'])
})

test('Google Images starts with a useful search', () => {
  assert.equal(imageQuery('Fabric 1.21.4', 'minecraft_java', 'tile'), 'Minecraft cover')
  assert.equal(imageQuery('Hades', 'steam', 'hero'), 'Hades wallpaper')
  assert.equal(imageQuery('Hades', 'steam', 'logo'), 'Hades logo')
})
