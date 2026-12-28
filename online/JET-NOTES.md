# Redline (id `jet`) — state of work

Fighter jet race for the website. All new code is in `web/src/lib/jet/`, the view is `web/src/views/Jet.svelte`.

## Files
- `lib/jet/course.ts` course, ground, bridges, rocks, gates (pure)
- `lib/jet/sim.ts` deterministic 60 Hz simulation, AI, weapons (tests: `sim.test.ts`)
- `lib/jet/best.ts` best results and challenge seed (tests: `best.test.ts`, `dare.test.ts`)
- `lib/jet/engine.ts` loop, input (keys, mouse, pad, touch, tilt), pause, settings
- `lib/jet/audio.ts` synthesised sound
- `lib/jet/gfx/` three.js: sky (env), land, water, props, fighter, fx, post, stage
- `src/three.d.ts` shim (the package ships no types)
- `public/games/jet.webp` poster (a screenshot of the game)
- `scripts/jet-check.mjs` browser check

## Changed elsewhere
`package.json` + lock (three 0.188.0), `public/third-party.txt` (licence added), `App.svelte`, `Games.svelte`, `Gate.svelte`,
`app.css` (.games grid: 2 columns, 4 from 700px), `lib/state.svelte.ts`, `lib/game/challenge.ts`, `lib/game/dare.ts`,
`lib/lang.ts` + locales (jet.* and arcade.jet). No worker change.

`node_modules/three` was copied in by hand (from `npm pack`), because node_modules is a link; no `npm install` was run.

## Checks
- `cd web && npx vitest run`, `npx svelte-check --threshold warning`, `npx tsc --noEmit -p tsconfig.node.json`
- `node scripts/jet-check.mjs` (env DIST, PORT, SHOTDIR, SHOTS=0); builds itself if DIST is not set. About 30-60 s.
- Debug handle for checks: `document.querySelector(".jet").jet` (peek, advance, manual, auto, goto, choose).
- A challenge link is `#/play/jet-<seed>`, seed = (course+1)*10000000 + centiseconds.

## Open / could be better
- Not tried on a real phone, a real controller, or Safari/Firefox; frame times only on the development PC while it was busy.
- Sound was never listened to.
- No ray tracing: planar reflection on the high step, baked terrain sun shade, one tight sun shadow map (no cascades).
- Clouds are layers in the sky, not volumes one can fly through.
- Cockpit is the plainest view; terrain and buildings look simple close up.
- `preview-redline/` holds check screenshots and can be deleted.
