// Checks the language files and counts how much of each is done. German is the reference: it is kept complete
// (`node tools/texts.js de` shows 0 missing). `node tools/langcheck.mjs` checks all files,
// `node tools/langcheck.mjs nl` one file and prints what it still lacks.
import { readFileSync, readdirSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { sound } from '../src/lib/langrules.js'

export const DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'lang')
export const REFERENCE = 'de'

const read = (dir, id) => JSON.parse(readFileSync(join(dir, id + '.json'), 'utf8'))
export const ids = dir => readdirSync(dir).filter(f => /^[a-z]{2,3}(-[A-Z]{2})?\.json$/.test(f)).map(f => f.slice(0, -5)).sort()

/** What one dictionary lacks or has wrong, against the reference. Keys starting with "@@" describe the file. */
export function check(dict, ref) {
  const keys = Object.keys(ref).filter(k => !k.startsWith('@@'))
  const missing = keys.filter(k => !(k in dict))
  const broken = Object.keys(dict).filter(k => !k.startsWith('@@') && !sound(k, dict[k]))
  const bad = new Set(broken)
  const done = keys.filter(k => k in dict && !bad.has(k)).length
  return { missing, broken, total: keys.length, percent: keys.length ? Math.floor((done / keys.length) * 100) : 0 }
}

/** The languages that are there, for the app's list: nothing else has to be changed to add one. */
export function languages(dir = DIR) {
  const ref = read(dir, REFERENCE)
  const out = []
  for (const id of ids(dir)) {
    let d
    try { d = read(dir, id) } catch { continue } // a file that is not valid JSON is not offered
    if (typeof d['@@name'] !== 'string' || !d['@@name'].trim()) continue
    out.push({ id, name: d['@@name'].trim(), percent: id === REFERENCE ? 100 : check(d, ref).percent, machine: d['@@review'] === 'machine' })
  }
  return out
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const only = process.argv[2]
  const ref = read(DIR, REFERENCE)
  let bad = 0
  for (const id of only ? [only] : ids(DIR)) {
    let d
    try { d = read(DIR, id) } catch (e) { console.log(`${id}: not valid JSON (${e.message})`); bad++; continue }
    const r = check(d, ref)
    if (!d['@@name']) { console.log(`${id}: "@@name" is missing, so the language is not offered`); bad++ }
    console.log(`${id}: ${r.percent}% done, ${r.missing.length} missing, ${r.broken.length} broken`)
    for (const k of r.broken) console.log(`  broken: ${JSON.stringify(k)} -> ${JSON.stringify(d[k])}`)
    if (only) for (const k of r.missing) console.log(`  missing: ${JSON.stringify(k)}`)
    bad += r.broken.length
  }
  process.exit(bad ? 1 : 0)
}
