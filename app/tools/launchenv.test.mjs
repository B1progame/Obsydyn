import test from 'node:test'
import assert from 'node:assert/strict'
import { splitEnv, joinEnv } from '../src/lib/launchenv.ts'

test('the lists of Wine and DXVK keep their semicolons', () => {
  assert.equal(splitEnv('WINEDLLOVERRIDES=dinput8=n,b;dxgi=n,b; DXVK_HUD=fps'), 'WINEDLLOVERRIDES=dinput8=n,b;dxgi=n,b\nDXVK_HUD=fps')
  assert.equal(splitEnv('WINEDLLOVERRIDES="dinput8=n,b;dxgi=n,b";mesa_glthread=true'), 'WINEDLLOVERRIDES=dinput8=n,b;dxgi=n,b;mesa_glthread=true'.replace(';mesa', '\nmesa'))
})
test('plain variables are split as before, and editing again changes nothing', () => {
  assert.equal(splitEnv('DXVK_HUD=fps; PROTON_ENABLE_NVAPI=1;;'), 'DXVK_HUD=fps\nPROTON_ENABLE_NVAPI=1')
  for (const e of ['A=1\nB=2', 'WINEDLLOVERRIDES=a=n;b=b\nmesa_glthread=true', 'X=a;b', '']) assert.equal(splitEnv(joinEnv(e)), e)
})
