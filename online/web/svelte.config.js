import { vitePreprocess } from "@sveltejs/vite-plugin-svelte";
// class: and use: still work in Svelte 5; the newer attachment syntax is not needed here.
const quiet = new Set(["class_directive_deprecated", "const_tag_deprecated", "action_deprecated", "a11y_autoplay"]);
export default { preprocess: vitePreprocess(), compilerOptions: { warningFilter: (w) => !quiet.has(w.code) } };
