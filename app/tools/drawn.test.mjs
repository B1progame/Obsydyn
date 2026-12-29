import test from 'node:test'
import assert from 'node:assert/strict'

// a canvas that accepts every drawing call
const any = () => new Proxy(function () {}, { get: (_, k) => (k === Symbol.toPrimitive ? () => 0 : any()), set: () => true, apply: () => any() })
globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => any() }) }
const { SCENE_IDS, makeScene } = await import('../src/lib/scenes.ts')

test('the red canyon and the volcano have their own drawn scene, and every scene draws', () => {
  assert.ok(SCENE_IDS.includes('canyon') && SCENE_IDS.includes('volcano'))
  for (const id of SCENE_IDS) {
    const draw = makeScene(id, ['#101020', '#303060', '#8060c0', '#ffc080'])
    assert.doesNotThrow(() => { draw(any(), 0); draw(any(), 12.5) }, id)
  }
})
