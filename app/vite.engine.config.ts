// The call engine's page (Linux): the website's own call and transfer code, built into lite/electron/engine/page.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { defineConfig } from 'vite'
import { svelte } from '@sveltejs/vite-plugin-svelte'

const here = import.meta.dirname

/** the page may not fetch (connect-src 'none'): the noise removal module is part of the script, as base64 */
function noiseWasm() {
  return {
    name: 'obsydyn-engine-noise-wasm',
    resolveId: (source: string) => (source === 'virtual:noise-wasm' ? '\0noise-wasm' : undefined),
    load: (id: string) => (id === '\0noise-wasm' ? `export default '${readFileSync(resolve(here, 'public/noise/rnnoise.wasm')).toString('base64')}'` : undefined),
  }
}

/** the call code's two doors into the app get the engine's stand-ins */
function standIns() {
  return {
    name: 'obsydyn-engine-stand-ins',
    enforce: 'pre' as const,
    resolveId(source: string, from?: string) {
      if (!from?.replace(/\\/g, '/').includes('/lib/chat/web/call/')) return
      if (source === '../../../state.svelte') return resolve(here, 'engine/state.ts')
      if (source === './i18n.svelte') return resolve(here, 'engine/i18n.ts')
    },
  }
}

export default defineConfig({
  root: resolve(here, 'engine'),
  base: './',
  plugins: [standIns(), noiseWasm(), svelte()],
  build: { target: 'es2022', outDir: resolve(here, '../lite/electron/engine/page'), emptyOutDir: true, modulePreload: false },
})
