// node app/tools/crates.mjs : writes app/public/third-party-rust.txt, the list of Rust libraries built into Obsydyn
// (name, version, licence, repository), from `cargo metadata --offline`. Run it after Cargo.lock changes.
// Where crates for another system were never downloaded, cargo can only answer for this one. The rest then comes from
// Cargo.lock and whatever manifests are on this PC, so that nothing of the other system is left out.
import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../..', import.meta.url))

/** Every crate from outside this workspace that a workspace crate needs when it runs, on any system. Crates used only
 *  for building or testing are not part of the program. */
export function shipped(meta) {
  const nodes = new Map(meta.resolve.nodes.map(n => [n.id, n]))
  const own = new Set(meta.workspace_members)
  const seen = new Set(), todo = [...own]
  while (todo.length) {
    const id = todo.pop()
    if (seen.has(id)) continue
    seen.add(id)
    for (const d of nodes.get(id).deps) if (d.dep_kinds.some(k => k.kind === null)) todo.push(d.pkg)
  }
  return meta.packages.filter(p => seen.has(p.id) && !own.has(p.id))
    .sort((a, b) => a.name.localeCompare(b.name, 'en') || a.version.localeCompare(b.version, 'en', { numeric: true }))
}

/** Lock file entries from a registry or git that `listed` does not have, filled in from `manifest(name, version)`. */
export function others(lock, listed, manifest) {
  const have = new Set(listed.map(p => `${p.name} ${p.version}`))
  return lock.split('[[package]]').slice(1).flatMap(b => {
    const name = /^name = "(.*)"/m.exec(b)?.[1], version = /^version = "(.*)"/m.exec(b)?.[1]
    if (!/^source = /m.test(b) || have.has(`${name} ${version}`)) return []
    const toml = manifest(name, version)
    const field = k => toml && new RegExp(`^${k} = "(.*)"`, 'm').exec(toml)?.[1]
    return [{ name, version, license: field('license') ?? `licence: https://crates.io/crates/${name}/${version}`, repository: field('repository') ?? null }]
  })
}

/** The same shape as third-party.txt: a heading, then blocks the list can step through. */
export function text(crates, more = []) {
  const line = p => `${p.name} ${p.version} (${p.license ?? 'licence file in the repository'})${p.repository ? ' ' + p.repository : ''}`
  const blocks = list => Array.from({ length: Math.ceil(list.length / 10) }, (_, i) => list.slice(i * 10, i * 10 + 10).map(line).join('\n'))
  const rest = more.length ? ['## Further Rust libraries: for the Linux packages (a few only used while building)', ...blocks(more)] : []
  return ['## Rust libraries built into Obsydyn', ...blocks(crates), ...rest].join('\n\n') + '\n'
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const metadata = (...extra) => JSON.parse(execFileSync('cargo', ['metadata', '--format-version', '1', '--offline', '--locked', ...extra], { cwd: root, encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'pipe'] }))
  let crates, more = []
  try { crates = shipped(metadata()) } catch {
    crates = shipped(metadata('--filter-platform', process.platform === 'win32' ? 'x86_64-pc-windows-msvc' : 'x86_64-unknown-linux-gnu'))
    const registry = join(process.env.CARGO_HOME ?? join(homedir(), '.cargo'), 'registry/src')
    const sources = readdirSync(registry)
    more = others(readFileSync(join(root, 'Cargo.lock'), 'utf8').replaceAll('\r', ''), crates, (n, v) => {
      const file = sources.map(d => join(registry, d, `${n}-${v}`, 'Cargo.toml')).find(existsSync)
      return file && readFileSync(file, 'utf8')
    })
  }
  writeFileSync(new URL('../public/third-party-rust.txt', import.meta.url), text(crates, more))
  console.log(`${crates.length} crates, ${more.length} further ones`)
}
