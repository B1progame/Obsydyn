import { defineConfig } from 'vite'
// @ts-ignore plain JavaScript, shared with tools/texts.js
import translate from './tools/translate.js'
// @ts-ignore plain JavaScript
import landPlayer from './tools/landplayer.js'
import { svelte } from '@sveltejs/vite-plugin-svelte'

// WebKitGTK older than 2.46 only knows the prefixed backdrop-filter, and some rules here are written without it.
// Every unprefixed use gets its -webkit- twin in the built CSS, so the glass looks the same on Bazzite.
function webkitBackdrop() {
  return {
    name: 'obsydyn-webkit-backdrop',
    apply: 'build' as const,
    generateBundle(_: unknown, bundle: Record<string, { type: string; fileName: string; source?: string | Uint8Array }>) {
      for (const f of Object.values(bundle)) {
        if (f.type !== 'asset' || !f.fileName.endsWith('.css') || typeof f.source !== 'string') continue
        f.source = f.source.replace(/(?<=[{;]\s*)backdrop-filter:([^;}]+)/g, '-webkit-backdrop-filter:$1;backdrop-filter:$1')
      }
    },
  }
}

export default defineConfig({
  plugins: [translate(), landPlayer(), svelte(), webkitBackdrop()],
  define: { __APP_BUILD__: JSON.stringify(new Date().toISOString().slice(0, 10)) },
  clearScreen: false,
  server: { port: 5173, strictPort: true },
  build: { target: 'es2022' },
})
