# Strong noise removal

RNNoise (WebAssembly) in an AudioWorklet, on the person's own device. Served from `web/public/noise/`, loaded only when switched on.

- Source: npm `@jitsi/rnnoise-wasm` **0.2.1** (`npm pack`, no scripts run), Apache-2.0; RNNoise itself xiph/rnnoise, BSD 3-clause. Texts: `public/noise/LICENSE.txt`.
- `rnnoise.wasm` is the module embedded as base64 in the package's `dist/rnnoise-sync.js` (the one Jitsi Meet runs), decoded, unchanged.
  SHA-256 `4f513a50613de74378331237886138eab52fa2650e8b1a41eb587d932d9b8850`
  (`rnnoise-sync.js`: `05a553f523d59502d133a6d05dbf1878137c9e7bcff06edf5561f7001b62f95f`).
  The package's loose `dist/rnnoise.wasm` is an older, smaller model: not used.
- Exports are minified (`c` memory, `d` constructors, `e` malloc, `f` free, `h` create, `i` destroy, `j` process_frame). After an update read the names from `rnnoise-sync.js` again; `worklet.test.ts` fails if they are wrong.
