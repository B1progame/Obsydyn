// Renders both startup clips into the app's public folder.
import { execSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
mkdirSync('../app/public/anim', { recursive: true })
for (const [id, out] of [['StartupCalm', 'startup-calm'], ['StartupFast', 'startup-fast']]) {
  execSync(`npx remotion render src/index.ts ${id} ../app/public/anim/${out}.webm --codec=vp8 --crf=18`, { stdio: 'inherit' })
}
