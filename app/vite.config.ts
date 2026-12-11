import { defineConfig } from 'vite'
// @ts-ignore plain JavaScript, shared with tools/texts.js
import translate from './tools/translate.js'
import { svelte } from '@sveltejs/vite-plugin-svelte'

export default defineConfig({
  plugins: [translate(), svelte()],
  clearScreen: false,
  server: { port: 5173, strictPort: true },
  build: { target: 'es2022' },
})
