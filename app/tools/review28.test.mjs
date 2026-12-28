import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'

const read = f => readFileSync(new URL(f, import.meta.url), 'utf8').replace(/\r\n/g, '\n')

test('the phone page sends a picture again when the TV says wait', async () => {
  const js = read('../src-tauri/src/pics.html').match(/<script>([\s\S]*)<\/script>/)[1]
  const els = {}
  const answers = [{ ok: false, why: 'wait' }, { ok: true }, { ok: true }]
  let sent = 0
  vm.runInNewContext(js, {
    document: { getElementById: id => (els[id] ??= { files: [] }) }, navigator: { language: 'en' }, location: { search: '?t=x' },
    URLSearchParams, encodeURIComponent, setTimeout: f => f(), fetch: async () => { const a = answers[sent++]; return { json: async () => a } },
  })
  els.f.files = [{ type: 'image/jpeg', size: 10 }, { type: 'image/jpeg', size: 10 }]
  await els.f.onchange()
  assert.equal(sent, 3)
  assert.equal(els.r.textContent, '2 added')
})

test('"Try again" in the setup keeps the chosen folder', () => {
  const nsh = read('../src-tauri/installer/ui.nsh')
  const fn = nsh.slice(nsh.indexOf('Function .onInstFailed'), nsh.indexOf('FunctionEnd', nsh.indexOf('Function .onInstFailed')))
  assert.match(fn, /Exec '"\$EXEPATH" \$0 \/D=\$INSTDIR'/)
})

test('uninstalling with "delete app data" forgets the accounts, an update never does', () => {
  const nsh = read('../src-tauri/installer/hooks.nsh')
  const hook = nsh.slice(nsh.indexOf('!macro NSIS_HOOK_PREUNINSTALL'), nsh.indexOf('!macro NSIS_HOOK_POSTUNINSTALL'))
  assert.match(hook, /\$\{If\} \$UpdateMode <> 1\n\s*\$\{AndIf\} \$DeleteAppDataCheckboxState = 1\n\s*nsExec::Exec '[^\n]*--forget-accounts'/)
  assert.match(read('../src-tauri/src/main.rs'), /"--forget-accounts"/)
})
