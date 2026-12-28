import test from 'node:test'
import assert from 'node:assert/strict'
import { appeared } from '../src/lib/drives.ts'

test('only a drive that was not there before counts', () => {
  assert.equal(appeared(null, ['C:\\']), false)
  assert.equal(appeared(['C:\\'], ['C:\\']), false)
  assert.equal(appeared(['C:\\', 'E:\\'], ['C:\\']), false)
  assert.equal(appeared(['C:\\'], ['C:\\', 'E:\\']), true)
})
