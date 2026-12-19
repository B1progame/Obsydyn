// Lists every text a translation needs. `node tools/texts.js de` prints those German still lacks,
// `node tools/texts.js de unused` the ones it has that the app no longer shows.
import { readFileSync, readdirSync, existsSync } from 'node:fs'
import { parse } from 'svelte/compiler'
import { visit } from './translate.js'

const keys = new Map()
const add = (k, f) => { k = k.trim().replace(/\s+/g, ' '); if (k && !keys.has(k)) keys.set(k, f) }
const files = ['src/App.svelte', ...readdirSync('src/lib').filter(f => /\.(svelte|ts)$/.test(f)).map(f => 'src/lib/' + f)]
// drawings, sounds, and the pretend PC of the browser preview hold no text people read
const SKIP = /(scenes|art|sfx|music|icons|types|i18n|api|scenery|lang\.svelte)\.ts$/
const looks = s => /^[A-Z0-9"{](?:[^\n<>=;]|; )*$/.test(s) && /[a-z]{2}/.test(s) && !/^[A-Z][a-z]+[A-Z]\w*$|^https?:|^M\d|^\{\d\}[^ ]*$|^[A-Z]{2,}[:_]|\.(exe|ts|js|json|jpg|png)$|^\d+(px|deg|ms|s)\b/.test(s)

function strings(node, f) {
  if (!node || typeof node !== 'object') return
  if (Array.isArray(node)) { for (const n of node) strings(n, f); return }
  if (node.type === 'ImportDeclaration' || node.type === 'StyleSheet' || node.type === 'StyleDirective' || node.type === 'TSLiteralType') return
  // tr('of players have it.') / tf('{0} left'): asked for by the code itself, so any start letter counts
  if (node.type === 'CallExpression' && node.callee.type === 'Identifier' && /^(tr|tf|__tr|__tf)$/.test(node.callee.name)) {
    const a = node.arguments[0]
    if (a?.type === 'Literal' && typeof a.value === 'string' && /[a-z]{2}/.test(a.value) && !/^https?:/.test(a.value)) add(a.value, f)
  }
  if (node.type === 'Literal' && typeof node.value === 'string') { if (looks(node.value)) add(node.value, f); return }
  if (node.type === 'TemplateLiteral') {
    const s = node.quasis.map((q, i) => q.value.cooked + (i < node.expressions.length ? `{${i}}` : '')).join('')
    if (looks(s)) add(s, f)
    strings(node.expressions, f); return
  }
  // a text attribute, plain or with parts in it: desc="Player {i}"
  if (node.type === 'Attribute' && Array.isArray(node.value)) {
    if (/^(class|style|id|type|viewBox|d|src|href|data-.*)$/.test(node.name)) return
    let n = 0
    const s = node.value.map(v => v.type === 'Text' ? v.data : `{${n++}}`).join('')
    if (looks(s)) add(s, f)
    strings(node.value.filter(v => v.type !== 'Text'), f); return
  }
  for (const k in node) if (k !== 'parent' && k !== 'metadata' && k !== 'typeAnnotation') strings(node[k], f)
}

for (const f of files) {
  if (SKIP.test(f)) continue
  const code = readFileSync(f, 'utf8')
  const svelte = f.endsWith('.svelte')
  if (svelte) visit(code, (a, b, t, key) => key && add(key, f))
  const ast = parse(svelte ? code : `<script lang="ts">${code.replace(/<\/script/g, '<\\/script')}</script>`, { modern: true })
  strings([ast.instance?.content, ast.module?.content, ast.fragment], f)
}

// texts the Rust side hands to the pages (button database notes and hints, the sentences built in buttons.rs)
{
  const db = JSON.parse(readFileSync('src-tauri/data/buttons.json', 'utf8'))
  for (const g of db.games) for (const k of ['hint', 'note']) if (g[k]) add(g[k], 'src-tauri/data/buttons.json')
  const rs = readFileSync('src-tauri/src/buttons.rs', 'utf8').split('#[cfg(test)]')[0]
  for (const m of rs.matchAll(/"((?:[^"\\\n]|\\.)*)"/g)) { let n = 0; const t = m[1].replace(/\\"/g, '"').replace(/\{\w*\}/g,() => '{' + n++ + '}'); if (/^[A-Z][^"]* [^"]* [^"]*[.?]$/.test(t) && looks(t)) add(t, 'src-tauri/src/buttons.rs') }
}

const [lang, mode] = process.argv.slice(2)
const have = lang && existsSync(`src/lang/${lang}.json`) ? JSON.parse(readFileSync(`src/lang/${lang}.json`, 'utf8')) : {}
if (mode === 'unused') for (const k in have) { if (!keys.has(k)) console.log(k) }
else {
  let last = ''
  for (const [k, f] of keys) if (!(k in have)) { if (f !== last) console.log('# ' + (last = f)); console.log(k) }
}
if (lang) console.error([...keys.keys()].filter(k => !(k in have)).length + ' of ' + keys.size + ' missing')
