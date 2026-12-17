// node --test tools/
import test from 'node:test'
import assert from 'node:assert/strict'
import { PARTS, GROUPS, COMMON_DLLS, validVerb, verbList, dllNames } from '../src/lib/tricksdata.ts'

test('every offered component is a plain, valid winetricks name, once', () => {
  const ids = PARTS.map(p => p.id)
  assert.equal(new Set(ids).size, ids.length)
  for (const p of PARTS) { assert.ok(validVerb(p.id), p.id); assert.ok(GROUPS.includes(p.group), p.group); assert.ok(p.name && p.help) }
  // the ones people ask for are in the list
  for (const id of ['vcrun2022', 'd3dx9', 'd3dcompiler_47', 'dotnet48', 'dotnet35', 'xna40', 'openal', 'physx', 'corefonts', 'quartz', 'wmp11', 'xact']) assert.ok(ids.includes(id), id)
  // a short list, not a catalogue
  assert.ok(ids.length <= 24)
})

test('typed verbs: letters, digits, _ and . only, never an option or a path', () => {
  assert.deepEqual(verbList('vcrun2022 d3dx9, corefonts;vcrun2022'), ['vcrun2022', 'd3dx9', 'corefonts'])
  for (const bad of ['-q', '--self-update', 'a/b', 'a;-x', '$(x)', 'a=b', '.x', '']) assert.equal(verbList(bad), null, bad)
  assert.equal(verbList('ok -q'), null)
  assert.equal(verbList(Array.from({ length: 17 }, (_, i) => 'v' + i).join(' ')), null)
})

test('DLL names: lower case, no .dll, only safe characters', () => {
  assert.deepEqual(dllNames('dinput8, Version.dll winmm;dxgi dinput8 ../evil $x a;b'), ['dinput8', 'version', 'winmm', 'dxgi', 'a', 'b'])
  assert.deepEqual(COMMON_DLLS.map(d => d.id), ['dinput8', 'version', 'winmm', 'dxgi'])
})
