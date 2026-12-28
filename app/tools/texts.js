// Lists every text a translation needs. `node tools/texts.js de` prints those German still lacks,
// `node tools/texts.js de unused` the ones it has that the app no longer shows.
import { readFileSync, readdirSync, existsSync } from 'node:fs'
import { parse } from 'svelte/compiler'
import { visit } from './translate.js'

const keys = new Map()
const add = (k, f) => { k = k.trim().replace(/\s+/g, ' '); if (k && !keys.has(k)) keys.set(k, f) }
const files = ['src/App.svelte', ...readdirSync('src/lib', { recursive: true }).map(f => 'src/lib/' + String(f).replaceAll('\\', '/')).filter(f => /\.(svelte|ts)$/.test(f) && !/\.(test|d)\.ts$|\/harness/.test(f))]
// drawings, sounds, and the pretend PC of the browser preview hold no text people read
const SKIP = /(scenes|onlinemock|managemock|art|sfx|music|icons|types|i18n|api|scenery|lang\.svelte|stage3d|keylegends)\.ts$|setup\/copy\.ts$|chat\/web\/(call\/(miclog|rtc)|stickers\/ids)\.ts$/ // these carry their own words or log lines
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

// Sentences the Rust side sends to the pages (errors, states, hints). Log lines, tests, paths and names stay out.
{
  const NOT_TEXT = new RegExp(readFileSync('tools/nottext.txt', 'utf8').split(/\r?\n/).filter(l => l && !l.startsWith('#')).join('|'))
  const walk = d => readdirSync(d, { withFileTypes: true }).flatMap(e => e.isDirectory()
    ? (/^(target|tests|node_modules|gen)$/.test(e.name) ? [] : walk(d + '/' + e.name)) : e.name.endsWith('.rs') ? [d + '/' + e.name] : [])
  const LOG = /(log::|eprintln!|println!|\.expect\(|assert|panic!|debug!|warn!|info!|error!|trace!|note\(|diag|SELECT |INSERT |UPDATE |CREATE |DELETE )/
  const WHOLE = /(?:Err\(|ok_or\(|fail\(|reason:\s*|status:\s*|detail:\s*|sentence:\s*|hint:\s*|label:\s*)"$/
  const own = /(guard|buttons)\.rs$/ // guard.rs has its own table per language, buttons.rs is read above
  for (const f of [...walk('src-tauri/src'), ...walk('../crates')]) {
    if (own.test(f)) continue
    const rs = readFileSync(f, 'utf8').replace(/\r/g, '').split(/#\[cfg\((?:test|all\(test)/)[0].replace(/\\\n\s*/g, '')
    for (const line of rs.split('\n')) {
      if (/^\s*\/\//.test(line) || LOG.test(line)) continue
      for (const m of line.matchAll(/"((?:[^"\\]|\\.)*)"/g)) {
        let n = 0
        const t = m[1].replace(/\\"/g, '"').replace(/\\u\{2019\}/g, '’').replace(/\{[\w.]*(:[^{}]*)?\}/g, () => '{' + n++ + '}').replace(/^[A-Z]+\|/, '').trim()
        const sentence = /^([A-Z]|\{0\} )[^<>=\\]*[a-z]{2,} [^<>=\\]*[a-z.?!)…]$/.test(t) && t.length >= 10
        const error = WHOLE.test(line.slice(0, m.index + 1)) && /[a-z]{2,}/.test(t) && /( |^[A-Z][a-z]+$)/.test(t)
        if ((sentence || error) && !NOT_TEXT.test(t)) add(t, f)
      }
    }
  }
}

const [lang, mode] = process.argv.slice(2)
const have = lang && existsSync(`src/lang/${lang}.json`) ? JSON.parse(readFileSync(`src/lang/${lang}.json`, 'utf8')) : {}
if (mode === 'unused') for (const k in have) { if (!keys.has(k) && !k.startsWith('@@')) console.log(k) }
else {
  let last = ''
  for (const [k, f] of keys) if (!(k in have)) { if (f !== last) console.log('# ' + (last = f)); console.log(k) }
}
if (lang) console.error([...keys.keys()].filter(k => !(k in have)).length + ' of ' + keys.size + ' missing')
