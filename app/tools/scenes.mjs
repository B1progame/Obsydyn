// node app/tools/scenes.mjs : turns scenes/src/<id>.ts into scenes/live/<id>.js, the files every Obsydyn downloads from
// GitHub. The engine (three.js, kit, plants) stays in the app. Names come from scenes/src/names.json.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { rolldown } from 'rolldown'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '../..')
const src = path.join(root, 'scenes/src'), out = path.join(root, 'scenes/live')
const KIT = 1
const LANGS = ['en', 'de', 'es', 'fr', 'it', 'nl', 'pl', 'pt', 'pt-BR', 'tr']
export async function build(id) {
  const outside = { name: 'engine', resolveId(i) {
    if (i === 'three' || i.startsWith('three/')) return { id: i, external: true }
    const m = /(?:^|\/)(kit|plants)$/.exec(i)
    if (m) return { id: m[1], external: true }
  } }
  const b = await rolldown({ input: path.join(src, id + '.ts'), plugins: [outside], logLevel: 'silent', treeshake: { moduleSideEffects: false } })
  const { output } = await b.generate({ format: 'cjs', minify: true, exports: 'named' })
  await b.close()
  return output[0].code
}
export function check(id, names) {
  const n = names[id], missing = LANGS.filter(l => !n?.[l])
  if (missing.length) throw new Error(`${id}: no name in ${missing.join(', ')} (scenes/src/names.json)`)
  return n
}
if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  fs.mkdirSync(out, { recursive: true })
  const names = JSON.parse(fs.readFileSync(path.join(src, 'names.json'), 'utf8'))
  const ids = process.argv.slice(2).length ? process.argv.slice(2) : fs.readdirSync(src).filter(f => f.endsWith('.ts')).map(f => f.slice(0, -3))
  for (const id of ids) {
    const n = check(id, names), code = await build(id)
    fs.writeFileSync(path.join(out, id + '.js'), `// ${JSON.stringify({ kit: KIT, names: n })}\n${code}`)
    const preview = fs.existsSync(path.join(out, id + '.jpg'))
    console.log(id, Math.round(code.length / 1024) + ' KB', preview ? '' : 'NO PREVIEW (scenes/live/' + id + '.jpg)')
  }
}
