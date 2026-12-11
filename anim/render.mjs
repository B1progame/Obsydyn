// Renders both start videos into the app's public folder, each at 1080p and at 1440p for big screens.
// The gem is ray traced on the graphics card (--gl=angle); frames go through PNG so the soft light stays smooth.
import { execSync } from 'node:child_process'
import { copyFileSync, mkdirSync } from 'node:fs'
mkdirSync('../app/public/anim', { recursive: true }); mkdirSync('public', { recursive: true })
copyFileSync('../app/node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2', 'public/inter.woff2')
const only = process.argv[2]
for (const [id, out] of [['StartupCalm', 'startup-calm'], ['StartupFast', 'startup-fast']]) for (const [scale, size] of [[1, ''], [4 / 3, '-1440']]) {
  if (only && only !== out) continue
  execSync(`npx remotion render src/index.ts ${id} ../app/public/anim/${out}${size}.mp4 --codec=h264 --crf=19 --scale=${scale} --image-format=png --pixel-format=yuv420p --x264-preset=slow --gl=angle --concurrency=2 --muted`, { stdio: 'inherit' })
}
