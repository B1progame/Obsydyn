import { utimesSync } from "node:fs";
import { defineConfig } from "vitest/config";
import { svelte } from "@sveltejs/vite-plugin-svelte";

/** A build empties dist, and a `wrangler dev` that is already running then answers 404 until one of its
 *  own files changes. So the build touches them. */
const wakeWorker = () => ({
  name: "wake-worker",
  apply: "build" as const,
  closeBundle() {
    const now = new Date();
    for (const file of ["../worker/src/index.ts", "../worker/wrangler.toml"]) {
      try { utimesSync(new URL(file, import.meta.url), now, now); } catch { /* built without the worker next to it */ }
    }
  },
});

export default defineConfig({
  plugins: [svelte(), wakeWorker()],
  define: { __BUILD_DATE__: JSON.stringify(new Date().toISOString().slice(0, 10)) },
  server: { port: 5173, proxy: { "/api": { target: "http://localhost:8787", ws: true, changeOrigin: false } } },
  build: { target: "es2022", sourcemap: false },
  test: { include: ["src/**/*.test.ts"] },
});
