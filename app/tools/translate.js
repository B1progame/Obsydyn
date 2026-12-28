// Language support without touching every page: while building, all visible text in the .svelte files
// is wrapped in tr(), with the English text itself as the key. "Playing for {mins} min" becomes the key
// "Playing for {0} min". Put data-raw on an element whose text must never be translated.
import { parse } from 'svelte/compiler'
import { languages, DIR } from './langcheck.mjs'

// the list of languages is made from the files in src/lang, so adding one needs no code
// where lang.svelte lies, seen from a component (also one in a folder below src/lib)
const langFrom = id => { const inSrc = id.split('/src/').pop().split('/'); if (inSrc[0] !== 'lib') return './lib'; return inSrc.length > 2 ? '../'.repeat(inSrc.length - 2).slice(0, -1) : '.' }
const LIST = 'virtual:languages'

const ATTRS = ['placeholder', 'aria-label']
const letters = s => /[A-Za-zÀ-ÿ]{2}/.test(s)
// names that belong to people, games and files stay as they are
const RAW = /\.title\b|profile\(\)|\.gamertag|\bfileTitle\b|\bt\(|toLocale|\bdeg\(|^\s*(shown|value|typed|left|clock)\s*$|@html|\b(?:p|k|manager|owner\??)\.name\b|profiles\[[^\]]*\]\.name/

/** Calls `edit(start, end, replacement, key)` for every piece of visible text. */
export function visit(code, edit) {
  const ast = parse(code, { modern: true })
  const src = n => code.slice(n.start, n.end)
  const group = run => {
    const text = run.some(n => n.type === 'Text' && letters(n.data))
    if (!text) {
      for (const n of run) if (n.type === 'ExpressionTag' && !RAW.test(src(n.expression)) && n.expression.type !== 'Literal') edit(n.start, n.end, `{__tr(${src(n.expression)})}`, null)
      return
    }
    let key = '', args = []
    for (const n of run) if (n.type === 'Text') key += n.data; else { key += `{${args.length}}`; args.push(RAW.test(src(n.expression)) ? `__raw(${src(n.expression)})` : src(n.expression)) }
    const lead = key.match(/^\s*/)[0], tail = key.match(/\s*$/)[0]
    key = key.trim().replace(/\s+/g, ' ')
    // the space at the ends stays outside, where Svelte treats it as before
    edit(run[0].start, run.at(-1).end, (lead ? ' ' : '') + `{__tf(${[JSON.stringify(key), ...args.map(a => `(${a})`)].join(', ')})}` + (tail ? ' ' : ''), key)
  }
  const walk = (n, raw) => {
    if (!n || typeof n !== 'object') return
    if (n.type === 'Fragment') {
      let run = []
      const flush = () => { if (run.length && !raw) group(run); run = [] }
      for (const c of n.nodes) { if (c.type === 'Text' || c.type === 'ExpressionTag') run.push(c); else { flush(); walk(c, raw) } }
      flush(); return
    }
    if (Array.isArray(n.attributes)) {
      if (n.attributes.some(a => a.name === 'data-raw')) raw = true
      if (n.type === 'RegularElement' && !raw) for (const a of n.attributes) if (a.type === 'Attribute' && ATTRS.includes(a.name) && a.value !== true) {
        const v = [a.value].flat()
        if (v.length === 1 && v[0].type === 'Text') { if (letters(v[0].data)) edit(a.start, a.end, `${a.name}={__tr(${JSON.stringify(v[0].data)})}`, v[0].data) }
        else if (v.length === 1 && !RAW.test(src(v[0].expression))) edit(a.start, a.end, `${a.name}={__tr(${src(v[0].expression)})}`, null)
      }
    }
    for (const k of ['fragment', 'body', 'consequent', 'alternate', 'fallback', 'pending', 'then', 'catch']) if (n[k]?.type === 'Fragment') walk(n[k], raw)
  }
  walk(ast.fragment, false)
  return ast
}

export default function translate() {
  return {
    name: 'obsydyn-translate', enforce: 'pre',
    resolveId(id) { if (id === LIST) return '\0' + LIST },
    load(id) {
      if (id !== '\0' + LIST) return
      // the files, not the folder: the dev server takes a watched path for an import, and a folder cannot be one
      for (const l of languages()) this.addWatchFile(`${DIR}/${l.id}.json`)
      return `export default ${JSON.stringify(languages())}`
    },
    transform(code, id) {
      if (!/\/src\/.*\.svelte$/.test(id)) return
      const edits = []
      const ast = visit(code, (start, end, text) => edits.push({ start, end, text }))
      if (!edits.length) return
      const imp = `import { tr as __tr, tf as __tf, raw as __raw } from '${langFrom(id)}/lang.svelte'\n`
      if (ast.instance) edits.push({ start: ast.instance.content.start, end: ast.instance.content.start, text: '\n' + imp })
      edits.sort((a, b) => b.start - a.start)
      for (const e of edits) code = code.slice(0, e.start) + e.text + code.slice(e.end)
      if (!ast.instance) code = `<script lang="ts">${imp}</script>\n` + code
      return { code, map: null }
    },
  }
}
