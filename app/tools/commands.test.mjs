// Every call the UI makes into Rust must name a registered command and pass the arguments it expects.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const walk = (d, re) => readdirSync(d, { withFileTypes: true }).flatMap(e => (e.isDirectory() ? walk(join(d, e.name), re) : re.test(e.name) ? [join(d, e.name)] : []))
const rust = walk(join(root, 'src-tauri', 'src'), /\.rs$/).map(f => readFileSync(f, 'utf8')).join('\n')
const camel = s => s.replace(/_+([a-z0-9])/g, (_, c) => c.toUpperCase())

// name -> arguments the UI has to send (Option<..> may be left out, Tauri's own handles are not sent)
const registered = new Set([...rust.matchAll(/generate_handler!\[([\s\S]*?)\]/g)].flatMap(m => m[1].split(',').map(x => x.trim().split('::').pop())))
const commands = new Map()
for (const m of rust.matchAll(/#\[tauri::command[^\]]*\]\s*(?:#\[[^\]]*\]\s*|\/\/[^\n]*\n\s*)*(?:pub(?:\([a-z]+\))?\s+)?(?:async\s+)?fn\s+(\w+)\s*(?:<[^>(]*>)?\(/g)) {
  let i = m.index + m[0].length, depth = 0, cur = '', args = []
  for (; i < rust.length; i++) {
    const c = rust[i]
    if (c === ')' && !depth) break
    if ('(<['.includes(c)) depth++
    if (')>]'.includes(c) && rust[i - 1] !== '-') depth--
    if (c === ',' && !depth) { args.push(cur); cur = '' } else cur += c
  }
  args.push(cur)
  commands.set(m[1], args.map(a => a.trim()).filter(Boolean).map(a => {
    const [n, ...t] = a.split(':')
    return { name: camel(n.replace(/^mut\s+/, '').trim()), type: t.join(':').trim() }
  }).filter(a => !/^(tauri::)?(State|AppHandle|Window|WebviewWindow)\b|^Shared\b|^(super::|crate::)*Shared\b/.test(a.type)))
}

/** The keys of an object literal that starts at `from`. */
function keys(s, from) {
  let depth = 0, cur = '', out = []
  for (let i = from; i < s.length; i++) {
    const c = s[i]
    if (c === '{' || c === '(' || c === '[') { depth++; if (depth === 1) continue }
    if (c === '}' || c === ')' || c === ']') { depth--; if (!depth) break }
    if (c === ',' && depth === 1) { out.push(cur); cur = '' } else cur += c
  }
  out.push(cur)
  if (out.some(k => k.trim().startsWith('...'))) return null // spread: the names are not written here
  return out.map(k => k.split(':')[0].trim()).filter(k => /^\w+$/.test(k))
}

test('every command the UI calls exists in Rust and gets its arguments', () => {
  const bad = []
  let n = 0
  for (const f of walk(join(root, 'src'), /\.(ts|svelte)$/)) {
    const s = readFileSync(f, 'utf8')
    for (const m of s.matchAll(/\b(?:core|invoke)(?:<(?:[^()]|\([^()]*\))*?>)?\(\s*'([a-z0-9_]+)'(\s*,\s*)?/g)) {
      const [all, name, comma] = m
      if (name.startsWith('plugin')) continue
      n++
      const want = commands.get(name)
      const where = f.slice(root.length + 1) + ' ' + name
      if (!want) { bad.push(where + ': no such command'); continue }
      if (!registered.has(name)) bad.push(where + ': not registered')
      const at = m.index + all.length
      if (comma && s[at] !== '{') continue // arguments built elsewhere
      const sent = comma ? keys(s, at) : []
      if (!sent) continue
      for (const a of want) if (!a.type.startsWith('Option<') && !sent.includes(a.name)) bad.push(`${where}: missing ${a.name}`)
      for (const k of sent) if (!want.some(a => a.name === k)) bad.push(`${where}: Rust has no argument ${k}`)
    }
  }
  assert.ok(n > 300, 'calls found: ' + n)
  assert.deepEqual(bad, [])
})
