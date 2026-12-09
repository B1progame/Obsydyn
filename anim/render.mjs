// Renders both startup clips into the app's public folder at 4K (3840x2160).
// H.264 MP4 first (hardware decoded almost everywhere), VP9 WebM as a second source.
import { execSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
mkdirSync('../app/public/anim', { recursive: true })
const only = process.argv[2]
for (const [id, out] of [['StartupCalm', 'startup-calm'], ['StartupFast', 'startup-fast']]) {
  if (only && only !== out) continue
  execSync(`npx remotion render src/index.ts ${id} ../app/public/anim/${out}.mp4 --codec=h264 --crf=16 --scale=2 --pixel-format=yuv420p --x264-preset=slow`, { stdio: 'inherit' })
}
