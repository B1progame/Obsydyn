// Reads the settings in a config file as editable entries and writes changes back into the same
// text, so comments, order and formatting stay as the game wrote them.

export type Entry = { id: number; section: string; key: string; value: string; kind: 'bool' | 'number' | 'text' }

const BOOLS = ['true', 'false', 'on', 'off', 'yes', 'no']
const kindOf = (v: string): Entry['kind'] => (BOOLS.includes(v.toLowerCase()) ? 'bool' : v !== '' && !isNaN(Number(v)) ? 'number' : 'text')
const unquote = (v: string) => (/^".*"$|^'.*'$/.test(v) ? v.slice(1, -1) : v)

export type Parsed = { entries: Entry[]; set: (id: number, value: string) => void; text: () => string }

/** key = value / key: value lines (ini, cfg, conf, properties, toml, yaml, options.txt). */
function lines(text: string): Parsed {
  const ls = text.split(/\r?\n/)
  const eol = text.includes('\r\n') ? '\r\n' : '\n'
  const entries: Entry[] = []
  const at: { line: number; pre: string; q: string; post: string }[] = []
  let section = ''
  ls.forEach((l, i) => {
    const sec = l.match(/^\s*\[\[?([^\]]+)\]\]?\s*$/)
    if (sec) { section = sec[1].trim(); return }
    if (/^\s*([#;]|\/\/)/.test(l)) return
    const m = l.match(/^(\s*([^=:#;\s][^=:]*?)\s*[=:]\s*)(.*?)(\s*)$/)
    if (!m || m[2].includes(' ') && !m[1].includes('=')) return
    const raw = m[3]
    if (raw === '' || raw === '{' || raw === '[' || raw.startsWith('{') || raw.startsWith('[')) return
    const q = /^".*"$/.test(raw) ? '"' : /^'.*'$/.test(raw) ? "'" : ''
    const value = unquote(raw)
    at.push({ line: i, pre: m[1], q, post: m[4] })
    entries.push({ id: entries.length, section, key: m[2].trim(), value, kind: kindOf(value) })
  })
  return {
    entries,
    set(id, value) { const a = at[id]; entries[id].value = value; ls[a.line] = a.pre + a.q + value + a.q + a.post },
    text: () => ls.join(eol),
  }
}

/** Every plain value in a JSON file, by its path. */
function json(text: string): Parsed {
  const root = JSON.parse(text)
  const indent = text.match(/\n([ \t]+)"/)?.[1] ?? '  '
  const entries: Entry[] = []
  const paths: (string | number)[][] = []
  const walk = (v: unknown, path: (string | number)[]) => {
    if (v && typeof v === 'object') { for (const [k, x] of Object.entries(v)) walk(x, [...path, Array.isArray(v) ? Number(k) : k]); return }
    if (paths.length >= 400) return
    const value = String(v)
    paths.push(path)
    entries.push({ id: entries.length, section: path.slice(0, -1).join(' / '), key: String(path[path.length - 1] ?? ''), value, kind: typeof v === 'boolean' ? 'bool' : typeof v === 'number' ? 'number' : 'text' })
  }
  walk(root, [])
  return {
    entries,
    set(id, value) {
      const p = paths[id]
      let o = root
      for (const k of p.slice(0, -1)) o = o[k]
      const old = o[p[p.length - 1]]
      o[p[p.length - 1]] = typeof old === 'boolean' ? value === 'true' : typeof old === 'number' && value.trim() !== '' && !isNaN(Number(value)) ? Number(value) : value
      entries[id].value = value
    },
    text: () => JSON.stringify(root, null, indent) + (text.endsWith('\n') ? '\n' : ''),
  }
}

export function parse(name: string, text: string): Parsed | null {
  const ext = name.toLowerCase().split('.').pop() ?? ''
  try {
    if (ext === 'json') return json(text)
    if (['ini', 'cfg', 'conf', 'properties', 'toml', 'yaml', 'yml', 'txt'].includes(ext)) return lines(text)
  } catch {}
  return null
}

/** The other value of an on/off setting, in the file's own words. */
export function flip(v: string) {
  const pairs: Record<string, string> = { true: 'false', false: 'true', on: 'off', off: 'on', yes: 'no', no: 'yes' }
  const n = pairs[v.toLowerCase()] ?? v
  return v === v.toUpperCase() ? n.toUpperCase() : v[0] === v[0].toUpperCase() ? n[0].toUpperCase() + n.slice(1) : n
}

export const isOn = (v: string) => ['true', 'on', 'yes'].includes(v.toLowerCase())
