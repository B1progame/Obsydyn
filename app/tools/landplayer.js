// The small program inside the frame of a landscape from GitHub (src/lib/land/player.ts) as one string: `virtual:land-player`.
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { rolldown } from 'rolldown'

const at = path.join(path.dirname(fileURLToPath(import.meta.url)), '../src/lib/land')
export async function player() {
  const b = await rolldown({ input: path.join(at, 'player.ts'), logLevel: 'silent' })
  const { output } = await b.generate({ format: 'iife', minify: true })
  await b.close()
  return output[0].code
}
export default function landPlayer() {
  const id = 'virtual:land-player'
  return {
    name: 'obsydyn-land-player',
    resolveId(i) { return i === id ? '\0' + id : undefined },
    async load(i) {
      if (i !== '\0' + id) return
      for (const f of ['player.ts', 'kit.ts', 'plants.ts', 'pace.ts']) this.addWatchFile?.(path.join(at, f))
      return 'export default ' + JSON.stringify(await player())
    },
  }
}
